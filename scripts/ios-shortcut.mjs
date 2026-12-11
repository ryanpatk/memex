#!/usr/bin/env node
/**
 * Builds the iOS “Save to memex” Shortcut (docs/ios-shortcut.md) and signs it
 * so an iPhone can import it: public/shortcuts/Save to memex.shortcut, which
 * Settings → Access tokens → iOS Shortcut links to.
 *
 *   node scripts/ios-shortcut.mjs                 # build + sign (macOS, signed in to iCloud)
 *   node scripts/ios-shortcut.mjs --unsigned out.plist   # just the workflow, to read
 *   node scripts/ios-shortcut.mjs --api http://192.168.1.5:8787 --out /tmp/x.shortcut  # a test copy
 *
 * The Shortcut, in the share sheet for links, web pages and text (with no
 * input, it takes the clipboard):
 *   1. Text: the access token. Empty here: importing asks for it (the import
 *      question), so no token is ever in this file or the repo
 *   2. Get Contents of URL: POST <api>/api/share, Authorization: Bearer <token>,
 *      JSON { text: Shortcut Input, client: "iOS Shortcut" }
 *   3. Get Dictionary Value: `message` (memex-api always sends one)
 *   4. Show Notification: that message (“Saved to memex: …”, “Already in memex: …”)
 *
 * Signing uses `shortcuts sign --mode anyone`, which needs this Mac's iCloud
 * account; the signed file carries Apple's certificate chain for the signer,
 * whose leaf names only an opaque Apple id. The script refuses to write a
 * file holding any of this Mac's names for its owner (iCloud and git email,
 * full name, login); read it before committing anyway:
 * `strings -n 6 "public/shortcuts/Save to memex.shortcut" | head -40`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const API = (flag('--api') ?? 'https://memex-api.joyfulsystems.workers.dev').replace(/\/$/, '');
const OUT = resolve(flag('--out') ?? join(ROOT, 'public/shortcuts/Save to memex.shortcut'));
const UNSIGNED = flag('--unsigned');

/* ---------- The workflow ---------- */

const OBJ = '￼'; // where a variable sits in a Shortcuts text field
const TEXT_ACTION_ID = '6D3B0D4E-2C55-4F8A-9C3E-0A6F1E2B7C01';
const RESPONSE_ACTION_ID = '9A1C7E52-5B0F-4D7B-8E43-2F6D9B0C4A12';
const MESSAGE_ACTION_ID = 'C4E2A9B7-1D3F-4E6A-B5C8-7F0D2E9A3B23';

/** A text field: plain, or with variables at each `OBJ`. */
const text = (string, attachments = []) => {
  if (!attachments.length) return string;
  const byRange = {};
  let at = 0;
  for (const attachment of attachments) {
    at = string.indexOf(OBJ, at);
    byRange[`{${at}, 1}`] = attachment;
    at += 1;
  }
  return { Value: { string, attachmentsByRange: byRange }, WFSerializationType: 'WFTextTokenString' };
};
const output = (uuid, name) => ({ OutputUUID: uuid, OutputName: name, Type: 'ActionOutput' });
const shortcutInput = { Type: 'ExtensionInput' };
const dictionary = (entries) => ({
  Value: {
    WFDictionaryFieldValueItems: entries.map(([key, value]) => ({
      WFItemType: 0,
      WFKey: text(key),
      WFValue: typeof value === 'string' ? text(value) : value,
    })),
  },
  WFSerializationType: 'WFDictionaryFieldValue',
});

const workflow = {
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: '900',
  WFWorkflowClientVersion: '2607.0.2',
  WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: 59446 },
  // The share sheet; with nothing shared (run from the Shortcuts app), the clipboard
  WFWorkflowTypes: ['ActionExtension'],
  WFWorkflowInputContentItemClasses: ['WFURLContentItem', 'WFSafariWebPageContentItem', 'WFStringContentItem', 'WFRichTextContentItem'],
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowNoInputBehavior: { Name: 'WFWorkflowNoInputBehaviorGetClipboard', Parameters: {} },
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasOutputFallback: false,
  WFQuickActionSurfaces: [],
  WFWorkflowImportQuestions: [
    {
      ActionIndex: 0,
      Category: 'Parameter',
      ParameterKey: 'WFTextActionText',
      DefaultValue: '',
      Text: 'Paste your memex access token (memex → Settings → Access tokens → iOS Shortcut). It stays in this Shortcut on your phone.',
    },
  ],
  WFWorkflowActions: [
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.gettext',
      WFWorkflowActionParameters: { UUID: TEXT_ACTION_ID, CustomOutputName: 'memex token', WFTextActionText: '' },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.downloadurl',
      WFWorkflowActionParameters: {
        UUID: RESPONSE_ACTION_ID,
        WFURL: `${API}/api/share`,
        WFHTTPMethod: 'POST',
        ShowHeaders: true,
        WFHTTPHeaders: dictionary([['Authorization', text(`Bearer ${OBJ}`, [output(TEXT_ACTION_ID, 'memex token')])]]),
        WFHTTPBodyType: 'JSON',
        WFJSONValues: dictionary([
          ['text', text(OBJ, [shortcutInput])],
          ['client', 'iOS Shortcut'],
        ]),
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.getvalueforkey',
      WFWorkflowActionParameters: {
        UUID: MESSAGE_ACTION_ID,
        WFGetDictionaryValueType: 'Value',
        WFDictionaryKey: 'message',
        WFInput: { Value: output(RESPONSE_ACTION_ID, 'Contents of URL'), WFSerializationType: 'WFTextTokenAttachment' },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.notification',
      WFWorkflowActionParameters: {
        WFNotificationActionTitle: 'memex',
        WFNotificationActionBody: text(OBJ, [output(MESSAGE_ACTION_ID, 'Dictionary Value')]),
        WFNotificationActionSound: false,
      },
    },
  ],
};

/* ---------- XML plist ---------- */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plist = (v, pad = '') => {
  const next = pad + '\t';
  if (typeof v === 'string') return `${pad}<string>${esc(v)}</string>`;
  if (typeof v === 'boolean') return `${pad}<${v}/>`;
  if (typeof v === 'number') return `${pad}<integer>${v}</integer>`;
  if (Array.isArray(v)) return v.length ? `${pad}<array>\n${v.map((x) => plist(x, next)).join('\n')}\n${pad}</array>` : `${pad}<array/>`;
  const keys = Object.keys(v);
  if (!keys.length) return `${pad}<dict/>`;
  return `${pad}<dict>\n${keys.map((k) => `${next}<key>${esc(k)}</key>\n${plist(v[k], next)}`).join('\n')}\n${pad}</dict>`;
};
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${plist(workflow)}\n</plist>\n`;

if (UNSIGNED) {
  writeFileSync(UNSIGNED, xml);
  console.log(`Wrote the unsigned workflow to ${UNSIGNED}`);
  process.exit(0);
}

const work = mkdtempSync(join(tmpdir(), 'memex-shortcut-'));
try {
  const plain = join(work, 'Save to memex.shortcut');
  writeFileSync(join(work, 'workflow.plist'), xml);
  execFileSync('plutil', ['-convert', 'binary1', '-o', plain, join(work, 'workflow.plist')]);
  const signed = join(work, 'signed.shortcut');
  execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', plain, '--output', signed], { stdio: ['ignore', 'ignore', 'inherit'] });
  const bytes = readFileSync(signed);

  // Who signed must not ride along in a public file: the leaf certificate
  // should name only an opaque Apple id. Refuse if any of this Mac's names
  // for its owner turn up (iCloud and git email, full name, login).
  const run = (cmd, argv) => {
    try {
      return execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return '';
    }
  };
  const ids = [
    ...[...run('defaults', ['read', 'MobileMeAccounts']).matchAll(/AccountID = "?([^";\n]+)"?;/g)].map((m) => m[1]),
    run('git', ['config', 'user.email']),
    run('id', ['-F']),
    process.env.USER ?? '',
  ]
    .map((v) => v.trim())
    .filter((v) => v.length > 3)
    .flatMap((v) => [v, v.split('@')[0], ...v.split(/\s+/)])
    .filter((v) => v.length > 3);
  const latin = bytes.toString('latin1').toLowerCase();
  if (ids.some((v) => latin.includes(v.toLowerCase()))) throw new Error('The signed file names its signer; not writing it.');

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, bytes);
  console.log(`Signed Shortcut (${bytes.length} bytes) → ${OUT}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
