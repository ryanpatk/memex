/**
 * POST /api/share: what the iOS “Save to memex” Shortcut sends from the
 * share sheet (docs/ios-shortcut.md). Whatever was shared (a page's URL,
 * some text, or both) is read the way the iPhone app's share sheet reads it
 * (core `parseSharedContent`): one URL with at most a short line around it
 * is a link, saved through the same capture service as the extension, so an
 * already-saved link comes back as that link and says so; anything else is
 * text, saved as a jot in the Journal. Every answer has a one-line `message`
 * the Shortcut shows as it is.
 */
import { parseCaptureInput, parseSharedContent, type CaptureService } from '../../packages/core/src/capture';
import type { UserDb } from './db';

/** `captured_client` when the request names none. */
export const SHARE_CLIENT = 'iOS Shortcut';

export interface ShareAnswer {
  status: number;
  body: { success: boolean; message: string; error?: string; data?: unknown };
}

const fail = (message: string, status = 400): ShareAnswer => ({
  status,
  body: { success: false, error: message, message: `Not saved: ${message}` },
});

/** “example.com” for a link with no title yet (the scraper fills it in behind). */
const labelOf = (link: { title?: string | null; url: string }) => {
  const title = link.title?.trim();
  if (title) return title.length > 80 ? `${title.slice(0, 79)}…` : title;
  try {
    return new URL(link.url).hostname.replace(/^www\./, '');
  } catch {
    return link.url;
  }
};

export async function handleShare(raw: unknown, capture: CaptureService, user: UserDb): Promise<ShareAnswer> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const shared = parseSharedContent({ text: str(b.text) ?? str(b.input), url: str(b.url), title: str(b.title) });
  if (shared.kind === 'empty') return fail('there was nothing to save. Share a link or some text.');

  // The client's name if it gave a plain one (capture's rule), else the Shortcut's
  const named = str(b.client)?.trim() ?? '';
  const client = /^[\w .:@/+()-]{1,80}$/.test(named) ? named : SHARE_CLIENT;

  if (shared.kind === 'link') {
    const parsed = parseCaptureInput(
      { url: shared.url, title: shared.title ?? undefined, note: shared.note ?? undefined, capturedBy: 'share', client },
      { defaultCapturedBy: 'share', allowedCapturedBy: ['share'] },
    );
    if (!parsed.ok) return fail(parsed.error);
    const { link, duplicate } = await capture.capture(parsed.value);
    const brief = { id: link.id, url: link.url, title: link.title };
    return duplicate
      ? { status: 200, body: { success: true, message: `Already in memex: ${labelOf(link)}`, data: { kind: 'link', duplicate: true, link: brief } } }
      : { status: 201, body: { success: true, message: `Saved to memex: ${labelOf(link)}`, data: { kind: 'link', duplicate: false, link: brief } } };
  }

  const [jot] = await user.insert<{ id: string; created_at: string }>('self_messages', {
    body: shared.text,
    profile_id: null,
    captured_by: 'share',
    captured_client: client,
  });
  return { status: 201, body: { success: true, message: 'Saved to your Journal', data: { kind: 'jot', id: jot.id } } };
}
