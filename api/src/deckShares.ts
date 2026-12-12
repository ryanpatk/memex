/**
 * POST /deck-shares: make a private read-only share link for one of the
 * signed-in user's decks (docs/decks.md → Share links). Anyone with the link
 * sees the deck's name and its links' titles, URLs and icons through
 * GET /share/decks/<token> (publicDeck.ts), and nothing else.
 *
 * Same shape as POST /agent-tokens (agentTokens.ts): the token is generated
 * here from 32 random bytes, only its SHA-256 is stored, the plaintext goes
 * back once in this response (`Cache-Control: no-store`) and is never logged.
 * Listing and revoking (setting revoked_at) stay in the app through RLS
 * (deck_shares policies), so a share can be killed even if this Worker is down.
 *
 * Auth: `Authorization: Bearer <Supabase access token>`, checked by Supabase
 * Auth (`sessionUser`). Extension (`mx_…`), agent (`mxa_…`) and share
 * (`mxd_…`) tokens aren't JWT-shaped, so they're refused before any lookup.
 */
import { isUuid } from '../../packages/core/src/capture';
import { DECK_SHARE_LIMITS } from '../../packages/core/src/decks';
import { sessionUser } from './agentTokens';
import { createDb, userScope, type Db, type DbEnv } from './db';
import { BodyTooLargeError, overLimit, readBodyLimited, type RateLimiter } from './limits';
import { sha256Hex } from './mcp/auth';

const MAX_BODY = 4096;
/** The expiries the app offers (days); null never expires. */
const EXPIRIES = [7, 30, 90] as const;
const DEFAULT_EXPIRY_DAYS = 30;
const KEYS = new Set(['deckId', 'label', 'expiresInDays']);

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS },
  });
}
const fail = (error: string, status: number) => reply({ success: false, error }, status);

/** `mxd_` + 32 random bytes, base64url without padding (43 characters): the shape DECK_SHARE_TOKEN_RE expects. */
export function generateDeckShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `mxd_${b64}`;
}

export interface CreateDeckShareInput {
  deckId: string;
  label: string | null;
  expiresInDays: number | null;
}

/**
 * The request body: `{ deckId, label?, expiresInDays? }`. A missing
 * expiresInDays means 30 days; an explicit null never expires. Unknown keys
 * and wrong types are refused rather than ignored.
 */
export function parseCreateDeckShare(body: unknown): { ok: true; value: CreateDeckShareInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const unknown = Object.keys(b).filter((key) => !KEYS.has(key));
  if (unknown.length) return { ok: false, error: `Unexpected field: ${unknown[0].slice(0, 40)}` };

  if (!isUuid(b.deckId)) return { ok: false, error: 'deckId must be a deck’s id (a UUID)' };

  let label: string | null = null;
  if (b.label !== undefined && b.label !== null) {
    if (typeof b.label !== 'string') return { ok: false, error: 'label must be text or null' };
    const tidy = b.label.replace(/\s+/g, ' ').trim();
    // Code points, as Postgres's char_length counts them
    if ([...tidy].length > DECK_SHARE_LIMITS.labelMax) {
      return { ok: false, error: `label must be at most ${DECK_SHARE_LIMITS.labelMax} characters` };
    }
    label = tidy || null;
  }

  let expiresInDays: number | null = DEFAULT_EXPIRY_DAYS;
  if ('expiresInDays' in b) {
    const d = b.expiresInDays;
    if (d === null) expiresInDays = null;
    else if (typeof d === 'number' && (EXPIRIES as readonly number[]).includes(d)) expiresInDays = d;
    else return { ok: false, error: `expiresInDays must be ${EXPIRIES.join(', ')} or null (never expires)` };
  }
  return { ok: true, value: { deckId: b.deckId, label, expiresInDays } };
}

export interface DeckSharesEnv extends DbEnv {
  RATE_LIMITER?: RateLimiter;
}

interface ShareRow {
  id: string;
  deck_id: string;
  label: string | null;
  created_at: string;
  expires_at: string | null;
}

export async function handleDeckShares(
  request: Request,
  env: DeckSharesEnv,
  deps: { db?: Db; fetcher?: typeof fetch; now?: () => Date } = {},
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return fail('Method not allowed', 405);

  let userId: string | null;
  try {
    userId = await sessionUser(env, request.headers.get('Authorization'), deps.fetcher);
  } catch {
    return fail('Auth backend unavailable', 502);
  }
  if (!userId) return fail('Sign in to memex to share a deck', 401);

  if (await overLimit(env.RATE_LIMITER, `deck-shares:${userId}`)) return fail('Too many requests, slow down', 429);

  let text: string;
  try {
    text = await readBodyLimited(request, MAX_BODY);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return fail('Body too large', 413);
    throw err;
  }
  let body: unknown;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return fail('Invalid JSON body', 400);
  }
  const parsed = parseCreateDeckShare(body);
  if (!parsed.ok) return fail(parsed.error, 400);
  const { deckId, label, expiresInDays } = parsed.value;

  const db = deps.db ?? createDb(env, deps.fetcher);
  const user = userScope(db, userId);
  const now = deps.now?.() ?? new Date();
  try {
    // Under user_id=eq.<caller>, another user's deck is simply not found.
    const decks = await user.select<{ id: string }>('decks', { select: 'id', id: `eq.${deckId}`, limit: '1' });
    if (!decks.length) return fail('Deck not found', 404);

    // Every live share of the user's (at most perUser + 1 rows), counted per deck from the same list.
    const live = await user.select<{ deck_id: string }>('deck_shares', {
      select: 'deck_id',
      revoked_at: 'is.null',
      or: `(expires_at.is.null,expires_at.gt.${now.toISOString()})`,
      limit: String(DECK_SHARE_LIMITS.perUser + 1),
    });
    if (live.length >= DECK_SHARE_LIMITS.perUser) {
      return fail(`You already have ${DECK_SHARE_LIMITS.perUser} live share links; revoke some first`, 409);
    }
    if (live.filter((row) => row.deck_id === deckId).length >= DECK_SHARE_LIMITS.perDeck) {
      return fail(`This deck already has ${DECK_SHARE_LIMITS.perDeck} live share links; revoke one first`, 409);
    }

    const token = generateDeckShareToken();
    const expires_at = expiresInDays === null ? null : new Date(now.getTime() + expiresInDays * 86_400_000).toISOString();
    const rows = await user.insert<ShareRow>('deck_shares', { deck_id: deckId, token_hash: await sha256Hex(token), label, expires_at });
    const row = rows[0];
    if (!row) throw new Error('insert returned no row');
    return reply(
      {
        success: true,
        data: {
          token,
          share: {
            id: row.id,
            deck_id: row.deck_id,
            label: row.label,
            created_at: row.created_at,
            expires_at: row.expires_at,
            revoked_at: null,
            last_viewed_at: null,
          },
        },
      },
      201,
    );
  } catch (err) {
    // DbError messages name the table and status only, never a token or hash.
    console.error('deck share create failed', err instanceof Error ? err.message : 'unknown error');
    return fail('memex couldn’t make the share link', 502);
  }
}
