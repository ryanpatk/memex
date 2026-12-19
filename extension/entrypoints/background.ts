import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { addToSpace, deleteLink, listSpaces, postCapture } from '@/utils/api';
import { flashBadge, updateBadge } from '@/utils/badge';
import { decodeEntities } from '@/utils/entities';
import { enqueue, flushQueue, FLUSH_ALARM } from '@/utils/queue';
import { forgetMarks, refreshActiveMark, refreshMark, rememberSaved } from '@/utils/savedMark';
import {
  getSettings,
  isConfigured,
  migrateLegacySettings,
  setSiteEnabled,
  SITE_LABEL,
  type Settings,
} from '@/utils/settings';
import type { CapturePayload, CaptureResult, ExtensionMessage, WatchedSite } from '@/utils/types';
import { SYNC_PORT } from '@/utils/appBridge';
import {
  cancelSync,
  handleSyncTabMessage,
  lastSyncs,
  resumableBackfills,
  onSyncProgress,
  runningSync,
  startSync,
  watchSyncTabs,
  type SyncTabMessage,
} from '@/utils/syncWalker';
import { parseAppMessage, SYNC_APP_MATCHES, SYNC_PROTOCOL, type SyncExtensionMessage } from '../../packages/core/src/sync/protocol';

const MENU_PAGE = 'memex-save-page';
const MENU_LINK = 'memex-save-link';
// Auto-save switches on the toolbar icon's right-click menu: flip them without
// opening the popup (which would save the current tab).
const MENU_SITE = 'memex-auto-';
const SITES = Object.keys(SITE_LABEL) as WatchedSite[];

const CLIENT = `memex-extension/${browser.runtime.getManifest().version}`;

/** Every save — popup, context menu, X, Pinterest, YouTube — goes through here. */
async function capture(input: CapturePayload): Promise<CaptureResult> {
  const settings = await getSettings();
  if (!isConfigured(settings)) return { status: 'setup' };

  const payload: CapturePayload = { ...input, capturedBy: 'extension', client: CLIENT };
  const outcome = await postCapture(settings, payload);
  if (outcome.ok) {
    rememberSaved(payload.url, true);
    rememberSaved(outcome.link.url, true);
    void flashBadge(outcome.duplicate ? 'duplicate' : 'saved').then(refreshActiveMark);
    return { status: outcome.duplicate ? 'duplicate' : 'saved', link: outcome.link };
  }
  if (outcome.retry) {
    await enqueue(payload, outcome.message);
    await updateBadge();
    return {
      status: 'queued',
      message: outcome.auth
        ? 'HyperGarden rejected the access token — fix it in settings and this save will go through.'
        : 'HyperGarden is unreachable right now — this save will retry automatically.',
    };
  }
  void flashBadge('error');
  return { status: 'error', message: outcome.message };
}

async function createMenus(): Promise<void> {
  const { sites } = await getSettings();
  await browser.contextMenus.removeAll();
  browser.contextMenus.create({ id: MENU_PAGE, title: 'Save page to HyperGarden', contexts: ['page'] });
  browser.contextMenus.create({ id: MENU_LINK, title: 'Save link to HyperGarden', contexts: ['link'] });
  for (const site of SITES) {
    browser.contextMenus.create({
      id: MENU_SITE + site,
      title: `Auto-save ${SITE_LABEL[site]}`,
      type: 'checkbox',
      checked: sites[site],
      contexts: ['action'],
    });
  }
}

const isHttp = (url?: string): url is string => Boolean(url && /^https?:\/\//.test(url));

/** Is this page one of HyperGarden's own (the origins the sync bridge runs on)? */
const isAppPage = (url?: string) => {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    return SYNC_APP_MATCHES.some((pattern) => {
      const m = pattern.match(/^(https?):\/\/([^/]+)\//);
      return !!m && `${m[1]}:` === protocol && m[2] === hostname;
    });
  } catch {
    return false;
  }
};

/** HyperGarden tabs asking to sync (utils/appBridge.ts), over a port each. */
function serveSyncBridge(): void {
  const ports = new Set<Browser.runtime.Port>();
  onSyncProgress((progress, resumable) => {
    const message: SyncExtensionMessage = { protocol: SYNC_PROTOCOL, direction: 'to-app', type: 'SYNC_PROGRESS', ...progress, ...(resumable ? { resumable } : {}) };
    for (const port of ports) port.postMessage(message);
  });
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== SYNC_PORT || !isAppPage(port.sender?.url)) {
      port.disconnect();
      return;
    }
    ports.add(port);
    port.onDisconnect.addListener(() => ports.delete(port));
    port.onMessage.addListener(async (raw: unknown) => {
      const message = parseAppMessage(raw);
      if (!message) return;
      if (message.type === 'PING') {
        const reply: SyncExtensionMessage = {
          protocol: SYNC_PROTOCOL,
          direction: 'to-app',
          type: 'PONG',
          id: message.id,
          version: browser.runtime.getManifest().version,
          configured: isConfigured(await getSettings()),
          running: runningSync(),
          lastSync: await lastSyncs(),
          resumable: await resumableBackfills(),
        };
        if (ports.has(port)) port.postMessage(reply);
      } else if (message.type === 'START_SYNC') {
        void startSync(message.source, message.mode);
      } else {
        cancelSync(message.source);
      }
    });
  });
}

export default defineBackground(() => {
  serveSyncBridge();
  watchSyncTabs();

  browser.runtime.onInstalled.addListener(async () => {
    await migrateLegacySettings();
    await createMenus();
    await updateBadge();
  });

  browser.runtime.onStartup.addListener(() => {
    void flushQueue().then(updateBadge);
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === FLUSH_ALARM) void flushQueue().then(updateBadge).then(refreshActiveMark);
  });

  // “Already in memex” ✓ on the toolbar icon (settings → savedBadge).
  browser.tabs.onActivated.addListener(({ tabId }) => {
    void browser.tabs.get(tabId).then(refreshMark, () => {});
  });
  browser.tabs.onUpdated.addListener((_tabId, change, tab) => {
    if (tab.active && (change.status === 'complete' || change.url)) void refreshMark(tab);
  });

  const captureFromMenu = (payload: CapturePayload) =>
    capture(payload).then((result) => {
      if (result.status === 'setup') void browser.runtime.openOptionsPage();
    });

  // Keep the menu checkmarks in step with the popup and settings page.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.settings || changes.queue)) void refreshActiveMark();
    const sites = (changes.settings?.newValue as Settings | undefined)?.sites;
    if (area !== 'local' || !sites) return;
    for (const site of SITES) {
      void browser.contextMenus.update(MENU_SITE + site, { checked: sites[site] !== false });
    }
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    const site = SITES.find((s) => info.menuItemId === MENU_SITE + s);
    if (site) {
      void setSiteEnabled(site, Boolean(info.checked));
      return;
    }
    if (info.menuItemId === MENU_PAGE && isHttp(info.pageUrl)) {
      void captureFromMenu({
        url: info.pageUrl,
        title: tab?.title ? decodeEntities(tab.title) : undefined,
        favicon: tab?.favIconUrl,
      });
    }
    if (info.menuItemId === MENU_LINK && isHttp(info.linkUrl)) {
      void captureFromMenu({ url: info.linkUrl });
    }
  });

  browser.runtime.onMessage.addListener(
    (message: ExtensionMessage | SyncTabMessage, sender: Browser.runtime.MessageSender, sendResponse: (r: unknown) => void) => {
      if (message.type === 'sync-hello' || message.type === 'sync-page' || message.type === 'sync-blocked') {
        handleSyncTabMessage(message, sender).then(sendResponse, () => sendResponse({ go: false }));
        return true;
      }
      if (message.type === 'capture') {
        const payload = { ...message.payload };
        // Content scripts can't see the tab favicon; fill it in here.
        if (!payload.favicon && sender.tab?.favIconUrl && isHttp(sender.tab.favIconUrl)) {
          payload.favicon = sender.tab.favIconUrl;
        }
        capture(payload).then(sendResponse, (err) =>
          sendResponse({ status: 'error', message: String(err) } satisfies CaptureResult),
        );
        return true;
      }
      if (message.type === 'undo') {
        getSettings()
          .then((s) => deleteLink(s, message.linkId))
          .then((ok) => {
            if (ok) forgetMarks();
            void refreshActiveMark();
            sendResponse(ok);
          }, () => sendResponse(false));
        return true;
      }
      if (message.type === 'spaces') {
        getSettings()
          .then(listSpaces)
          .then(sendResponse, () => sendResponse(null));
        return true;
      }
      if (message.type === 'file') {
        getSettings()
          .then((s) => addToSpace(s, message.linkId, message.spaceId))
          .then(sendResponse, () => sendResponse(false));
        return true;
      }
      if (message.type === 'flush') {
        flushQueue(true)
          .then(updateBadge)
          .then(() => sendResponse(true));
        return true;
      }
      return false;
    },
  );
});
