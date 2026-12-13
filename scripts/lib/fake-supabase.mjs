/* eslint-env node */
/*
 * A stand-in for Supabase and the link scraper, for measuring the real
 * production bundle (real @memex/core Supabase adapter, real supabase-js)
 * without an account or a network: in-memory tables of made-up rows (decks
 * too, docs/decks.md), the
 * PostgREST and Auth routes the app calls, a delay on every answer, and
 * switches to make writes fail. Used by scripts/check-capture.mjs.
 *
 * It isn't a PostgREST: it knows equality and `in` filters, ordering,
 * offset/limit (with the 1,000-row cap), exact counts, and returning rows.
 */
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const USER = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: {}, user_metadata: { name: 'Demo' }, created_at: '2026-01-01T00:00:00Z' };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const EXPIRES = 4102444800; // 2100
const SESSION = {
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, role: 'authenticated', exp: EXPIRES })}.fake`,
  refresh_token: 'fake', token_type: 'bearer', expires_in: 3600000, expires_at: EXPIRES, user: USER,
};

const uuid = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const iso = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000).toISOString();
const WORDS = 'paper light river garden signal quiet engine harbor copper lantern meadow orbit pixel walnut summit canvas ribbon timber cobalt ember'.split(' ');
const words = (seed, n) => Array.from({ length: n }, (_, i) => WORDS[(seed * 7 + i * 13) % WORDS.length]).join(' ');
const SPACES = ['Reading', 'Design', 'Workshop', 'Recipes', 'Garden', 'Travel', 'Music', 'Research', 'Kitchen', 'Finance notes'];

/*
 * Cards that say what was saved (docs/link-content.md), for
 * scripts/check-link-content.mjs: posts and pages with made-up words, newest
 * first. Invented people; the avatar addresses are made up (the check blocks
 * the host, so nothing is ever asked of it).
 */
const AVATAR = (handle) => `https://pbs.twimg.com/profile_images/1000000000000000001/${handle}_normal.jpg`;
const contentRows = ({ project, imageBase }) => {
  const base = (n, more) => ({
    id: uuid(14, n), user_id: USER.id, project_id: project.id, description: null, favicon_url: null, preview_image_url: null, tag_id: null, order_index: -n,
    is_super_favorite: false, pin_position: null, source: null, source_id: null, lists: [], captured_by: 'app', captured_client: 'fake', url_key: null,
    excerpt: null, content_meta: null, content_status: null, content_fetched_at: null,
    created_at: iso(10 + n), updated_at: iso(10 + n), tag: null, link_tags: [], project: { id: project.id, name: project.name }, ...more,
  });
  const post = (handle, name, source = 'fxtwitter') => ({ kind: 'x-post', source, author: { name, handle, avatar: AVATAR(handle) }, attempts: 1, fetched_by: 'app' });
  const done = { content_status: 'done', content_fetched_at: iso(5) };
  return [
    // Text only
    base(1, { url: 'https://x.com/lee_sample/status/1860000000000000001', source: 'x', title: 'Lee Sample (@lee_sample) on X', excerpt: 'Limewash wants three thin coats, never one thick one. The word zanzibarine is only in these words.', content_meta: post('lee_sample', 'Lee Sample'), ...done }),
    // Saved before link content: the words in the description (with old scraper entities), the author's avatar as the preview image
    base(2, { url: 'https://x.com/old_sample/status/1850000000000000002', source: 'x', title: 'Old Sample (@old_sample) on X', description: 'An older save whose words sat in the description &amp; don&#x27;t show raw entities.', preview_image_url: AVATAR('old_sample') }),
    // With its own photo
    base(3, { url: 'https://x.com/kiln_notes/status/1860000000000000003', source: 'x', title: 'Kiln Notes (@kiln_notes) on X', preview_image_url: `${imageBase}/photo?n=post3`, excerpt: 'Celadon over porcelain slip, cone 6, slow cool.', content_meta: { ...post('kiln_notes', 'Kiln Notes', 'syndication'), media: [{ type: 'photo', url: `${imageBase}/photo?n=post3` }] }, ...done }),
    // Quoting another post
    base(4, { url: 'https://x.com/lee_sample/status/1860000000000000004', source: 'x', title: 'Lee Sample (@lee_sample) on X', excerpt: 'This, and it is also why I stopped adding settings.', content_meta: { ...post('lee_sample', 'Lee Sample', 'extension'), quoted: { text: 'Every option you add is a decision you handed to someone else.', author_name: 'Dana Example', author_handle: 'dana_example', url: 'https://x.com/dana_example/status/1850000000000000009' } }, ...done }),
    // Words that try to be markup
    base(5, { url: 'https://x.com/sam_invented/status/1860000000000000005', source: 'x', title: 'Sam Invented (@sam_invented) on X', excerpt: 'Hostile <script>window.__pwned = 1</script> <img src=x onerror="window.__pwned = 1"> <b>bold</b> words, see https://example.com/a-link.', content_meta: post('sam_invented', 'Sam Invented'), ...done }),
    // A page with its first readable text, and no picture
    base(6, { url: 'https://calm.example.com/principles', title: 'Calm tools, a made-up essay', excerpt: 'Technology should ask for the smallest possible amount of attention. The word quokkaphone is only in these words.', content_meta: { kind: 'page', source: 'page', attempts: 1, fetched_by: 'app' }, ...done }),
  ];
};

const seed = ({ links, notes, tasks, jots, imageBase, posts }) => {
  const project = { id: uuid(9, 1), user_id: USER.id, name: 'Library', description: '', created_at: iso(900000), updated_at: iso(900000) };
  const profiles = SPACES.map((name, i) => ({ id: uuid(5, i + 1), user_id: USER.id, name, description: null, color: null, position: i + 1, hidden: false, created_at: iso(800000 - i), updated_at: iso(800000 - i) }));
  const linkRows = Array.from({ length: links }, (_, i) => ({
    id: uuid(1, i + 1), user_id: USER.id, project_id: project.id, url: `https://site${i % 60}.example.com/${words(i, 3).replaceAll(' ', '-')}-${i}`,
    title: `${words(i, 5)} ${i}`, description: words(i + 3, 18), favicon_url: null,
    preview_image_url: i % 3 ? `${imageBase}/photo?n=${i}` : null, tag_id: null, order_index: i + 1,
    is_super_favorite: i < 4, pin_position: i < 4 ? i + 1 : null, source: null, source_id: null, lists: [], captured_by: 'app', captured_client: 'fake', url_key: null,
    created_at: iso(60 + i * 47), updated_at: iso(60 + i * 47), tag: null, link_tags: [], project: { id: project.id, name: project.name },
  }));
  if (posts) linkRows.unshift(...contentRows({ project, imageBase }));
  return {
    projects: [project], profiles, links: linkRows,
    notes: Array.from({ length: notes }, (_, i) => ({ id: uuid(2, i + 1), user_id: USER.id, title: words(i + 5, 4), body: `# ${words(i, 4)}\n\n${words(i, 260)}`, created_at: iso(90 + i * 310), updated_at: iso(90 + i * 310), note_tags: [] })),
    tasks: Array.from({ length: tasks }, (_, i) => ({ id: uuid(3, i + 1), user_id: USER.id, title: words(i + 9, 5), detail: null, is_done: i % 5 === 0, due_date: null, order_index: i + 1, created_at: iso(120 + i * 500), updated_at: iso(120 + i * 500), task_tags: [] })),
    self_messages: Array.from({ length: jots }, (_, i) => ({ id: uuid(4, i + 1), user_id: USER.id, profile_id: i % 4 ? null : profiles[i % profiles.length].id, body: words(i + 2, 12), created_at: iso(70 + i * 90), updated_at: iso(70 + i * 90) })),
    profile_links: linkRows.filter((_, i) => i % 4).map((link, i) => ({ id: uuid(6, i + 1), profile_id: profiles[i % profiles.length].id, link_id: link.id, order_index: i, is_super_favorite: false, pin_position: null })),
    profile_notes: [], profile_tasks: [], tags: [], link_tags: [], note_tags: [], task_tags: [], saved_views: [],
    inbox_proposals: [
      { id: uuid(7, 1), user_id: USER.id, kind: 'edit', item_type: 'task', item_id: uuid(3, 2), space_id: null, changes: { title: 'A clearer title from an agent' }, reason: 'Made-up reason', client_name: 'Demo agent', status: 'pending', base_updated_at: null, created_at: iso(30) },
      { id: uuid(7, 2), user_id: USER.id, kind: 'file', item_type: 'link', item_id: uuid(1, 1), space_id: profiles[0].id, changes: {}, reason: 'Made-up reason', client_name: 'Demo agent', status: 'pending', base_updated_at: null, created_at: iso(20) },
    ],
    api_tokens: [], agent_tokens: [],
    // Decks (docs/decks.md): two at home in a space, one across spaces
    decks: [
      { id: uuid(10, 1), user_id: USER.id, name: 'Reading this week', space_id: profiles[0].id, kind: 'manual', query: null, color: null, layout: {}, position: 1, last_opened_at: iso(120), created_at: iso(5000), updated_at: iso(5000) },
      { id: uuid(10, 2), user_id: USER.id, name: 'Design references', space_id: profiles[1].id, kind: 'manual', query: null, color: null, layout: {}, position: 2, last_opened_at: null, created_at: iso(4000), updated_at: iso(4000) },
      { id: uuid(10, 3), user_id: USER.id, name: 'Morning tabs', space_id: null, kind: 'manual', query: null, color: null, layout: {}, position: 3, last_opened_at: iso(1440), created_at: iso(3000), updated_at: iso(3000) },
    ],
    deck_links: [
      ...[1, 2, 3, 5, 6].map((n, i) => ({ id: uuid(11, n), user_id: USER.id, deck_id: uuid(10, 1), link_id: uuid(1, n), position: i + 1, hidden: false, section: null, created_at: iso(5000) })),
      ...[7, 9, 10].map((n, i) => ({ id: uuid(12, n), user_id: USER.id, deck_id: uuid(10, 2), link_id: uuid(1, n), position: i + 1, hidden: false, section: null, created_at: iso(4000) })),
      ...[11, 4, 13, 14].map((n, i) => ({ id: uuid(13, n), user_id: USER.id, deck_id: uuid(10, 3), link_id: uuid(1, n), position: i + 1, hidden: false, section: null, created_at: iso(3000) })),
    ],
    deck_shares: [],
  };
};

/**
 * Starts the stand-in. `latency`: ms added to every answer. `scrape`: ms the
 * page scraper takes. `failWrites`: true answers every write with 503,
 * 'refused' with 403. `dropResponses`: n > 0 makes the next n writes but
 * loses the answer. `flaky`: 0–1, how often a write fails one way or the
 * other, by a fixed pattern. All can be changed while it runs through
 * `server.options`. `posts`: true adds the cards that say what was saved
 * (posts on X and a page with its words) ahead of the generated links.
 */
export const startFakeSupabase = async ({ port = 0, image, latency = 120, scrape = 1500, links = 1200, notes = 120, tasks = 30, jots = 500, posts = false } = {}) => {
  const options = { latency, scrape, failWrites: false, dropResponses: 0, flaky: 0 };
  let dice = 1;
  /** The same “random” numbers every run. */
  const roll = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
  const log = [];
  let db;
  const http = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const cors = {
      'Access-Control-Allow-Origin': req.headers.origin ?? '*',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,HEAD,OPTIONS',
      'Access-Control-Expose-Headers': 'content-range',
      'Access-Control-Max-Age': '7200',
    };
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, { ...cors, 'Content-Type': 'application/json', ...headers });
      res.end(req.method === 'HEAD' || body === undefined ? undefined : JSON.stringify(body));
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || 'null') : null;

    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    if (url.pathname === '/photo') {
      res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' });
      return res.end(image);
    }
    log.push({ at: Date.now(), method: req.method, path: url.pathname, query: url.search, body });
    if (url.pathname === '/api/scrape') {
      // GET ?url= or POST { url, known? } (scraper/README.md)
      const target = url.searchParams.get('url') ?? body?.url;
      await wait(options.scrape);
      const logo = `http://localhost:${address.port}/photo?fav=1`;
      const post = /^https:\/\/(x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(target);
      // A post: its words, its author (whose avatar is never the picture), nothing counted
      if (post) {
        const text = options.postText ?? `Scraped post ${post[3]}: a made-up post about limewash and patience.`;
        return reply(200, { success: true, data: {
          title: `Scraped Author (@${post[2]}) on X`, description: text, image: '', logo, url: target, scrapedAt: new Date().toISOString(),
          excerpt: text, kind: 'x-post', source: 'fxtwitter',
          author: { name: 'Scraped Author', handle: post[2], avatar: `https://pbs.twimg.com/profile_images/1/${post[2]}_400x400.jpg` },
        } });
      }
      return reply(200, { success: true, data: {
        title: `Scraped: ${new URL(target).pathname.slice(1)}`, description: 'A made-up page.', image: null, logo, url: target, scrapedAt: new Date().toISOString(),
        excerpt: options.pageText ?? 'Scraped words: the first readable lines of a made-up page, long enough to wrap onto a second line of a card.', kind: 'page', source: 'page',
      } });
    }
    await wait(options.latency);
    // memex-api's deck share links (api/src/deckShares.ts, publicDeck.ts), as far as the app sees them
    if (url.pathname === '/deck-shares' && req.method === 'POST') {
      if (!/^Bearer \S+\.\S+\.\S+$/.test(req.headers.authorization ?? '')) return reply(401, { success: false, error: 'Sign in' });
      const token = `mxd_${randomBytes(32).toString('base64url')}`;
      const now = new Date();
      const share = {
        id: randomUUID(), user_id: USER.id, deck_id: body.deckId, label: body.label ?? null, created_at: now.toISOString(),
        expires_at: body.expiresInDays ? new Date(now.getTime() + body.expiresInDays * 86400000).toISOString() : null, revoked_at: null, last_viewed_at: null,
      };
      db.deck_shares.push({ ...share, token_hash: createHash('sha256').update(token).digest('hex') });
      return reply(201, { success: true, data: { token, share } }, { 'Cache-Control': 'no-store' });
    }
    const shared = url.pathname.match(/^\/share\/decks\/(.+)$/);
    if (shared && req.method === 'GET') {
      const gone = () => reply(404, { success: false, error: 'Not found' }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
      const token = decodeURIComponent(shared[1]);
      if (!/^mxd_[A-Za-z0-9_-]{43}$/.test(token)) return gone();
      const hash = createHash('sha256').update(token).digest('hex');
      const share = db.deck_shares.find((row) => row.token_hash === hash && !row.revoked_at && (!row.expires_at || Date.parse(row.expires_at) > Date.now()));
      const deck = share && db.decks.find((row) => row.id === share.deck_id && row.user_id === share.user_id);
      if (!deck) return gone();
      const links = db.deck_links
        // A hidden row is never shared. (A rule's matches aren't worked out here: memex-api does that.)
        .filter((row) => row.deck_id === deck.id && row.user_id === share.user_id && !row.hidden)
        .sort((a, b) => a.position - b.position)
        .map((row) => db.links.find((link) => link.id === row.link_id))
        .filter((link) => link && /^https?:\/\//.test(link.url))
        .map((link) => ({ title: link.title?.trim() || new URL(link.url).hostname, url: link.url, favicon_url: link.favicon_url ?? null }));
      return reply(200, { name: deck.name, links }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    }
    if (url.pathname.startsWith('/auth/v1/user')) return reply(200, USER);
    if (url.pathname.startsWith('/auth/v1/token')) return reply(200, SESSION);
    if (url.pathname.startsWith('/auth/')) return reply(204);

    const table = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    const rows = table && db[table];
    if (!rows) return reply(404, { code: '42P01', message: `relation "${table}" does not exist` });
    const filters = [...url.searchParams].filter(([key]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key));
    const match = (row) => filters.every(([key, value]) => {
      if (value.startsWith('eq.')) return String(row[key]) === value.slice(3);
      if (value.startsWith('in.(')) return value.slice(4, -1).split(',').includes(String(row[key]));
      if (value === 'is.null') return row[key] == null;
      return true;
    });
    const single = (req.headers.accept ?? '').includes('pgrst.object');
    const prefer = req.headers.prefer ?? '';
    const send = (list, status = 200, headers = {}) => {
      if (single) return list.length === 1 ? reply(status, list[0], headers) : reply(406, { code: 'PGRST116', message: 'not exactly one row', details: `${list.length} rows` });
      return reply(status, list, headers);
    };

    if (req.method === 'GET' || req.method === 'HEAD') {
      let list = rows.filter(match);
      const total = list.length;
      const orders = url.searchParams.getAll('order').flatMap((o) => o.split(',')).reverse();
      for (const order of orders) {
        const [col, dir] = order.split('.');
        list = [...list].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      const from = Number(url.searchParams.get('offset') ?? 0);
      const limit = Math.min(1000, Number(url.searchParams.get('limit') ?? 1000));
      list = list.slice(from, from + limit);
      return send(list, 200, prefer.includes('count=exact') ? { 'content-range': `${list.length ? `${from}-${from + list.length - 1}` : '*'}/${total}` } : {});
    }
    if (options.failWrites) return reply(options.failWrites === 'refused' ? 403 : 503, { code: options.failWrites === 'refused' ? '42501' : 'XX000', message: 'made-up failure' });
    const unlucky = options.flaky > 0 && roll() < options.flaky;
    const loseAnswer = options.dropResponses > 0 || (unlucky && roll() < 0.5);
    if (unlucky && !loseAnswer) return reply(503, { code: 'XX000', message: 'made-up failure' });
    if (loseAnswer) {
      if (options.dropResponses > 0) options.dropResponses -= 1;
      res.writeHead = () => res;
      res.end = () => req.socket.destroy();
    }
    /** What a row points at has to be there (the database's foreign keys). */
    const pointsAt = { profile_id: 'profiles', link_id: 'links', note_id: 'notes', task_id: 'tasks', deck_id: 'decks', space_id: 'profiles' };
    const dangling = (value) => Object.entries(pointsAt).find(([column, target]) => value[column] && !db[target].some((row) => row.id === value[column]));
    /** decks.color is #rrggbb or NULL (migration 20261213120000_deck_rules.sql). */
    const badColor = (value) => table === 'decks' && value && value.color != null && !/^#[0-9a-f]{6}$/.test(String(value.color));
    if ((req.method === 'POST' || req.method === 'PATCH') && (Array.isArray(body) ? body : [body]).some(badColor)) {
      return reply(400, { code: '23514', message: 'new row for relation "decks" violates check constraint "decks_color_check"' });
    }
    if (req.method === 'POST') {
      const added = [];
      for (const value of Array.isArray(body) ? body : [body]) {
        const clash = rows.some(
          (row) =>
            (value.id && row.id === value.id) ||
            (table.startsWith('profile_') && ['profile_id', 'link_id', 'note_id', 'task_id'].every((column) => row[column] === value[column])) ||
            (table === 'deck_links' && row.deck_id === value.deck_id && row.link_id === value.link_id),
        );
        if (clash && prefer.includes('resolution=ignore-duplicates')) continue;
        if (dangling(value)) return reply(409, { code: '23503', message: `made-up: ${table} points at something that isn't there (${dangling(value)[0]})` });
        if (clash) return reply(409, { code: '23505', message: `duplicate key value violates unique constraint "${table}_pkey"` });
        const now = new Date().toISOString();
        added.push({ id: randomUUID(), created_at: now, updated_at: now, ...(table === 'decks' ? { kind: 'manual', query: null, color: null, layout: {}, position: null, last_opened_at: null, space_id: null } : {}), ...(table === 'deck_links' ? { position: 0, hidden: false, section: null } : {}), ...(table === 'links' ? { is_super_favorite: false, pin_position: null, lists: [], link_tags: [], tag: null } : {}), ...(table === 'profile_links' ? { is_super_favorite: false, pin_position: null } : {}), ...(table === 'profiles' ? { color: null, position: null, hidden: false } : {}), ...(table === 'tasks' ? { is_done: false, due_date: null, detail: null } : {}), ...value });
      }
      db[table].push(...added);
      return prefer.includes('return=representation') ? send(added, 201) : reply(201);
    }
    if (req.method === 'PATCH') {
      const changed = rows.filter(match);
      changed.forEach((row) => Object.assign(row, body, 'updated_at' in row ? { updated_at: new Date().toISOString() } : {}));
      return prefer.includes('return=representation') ? send(changed) : reply(204);
    }
    if (req.method === 'DELETE') {
      const gone = new Set(rows.filter(match).map((row) => row.id));
      db[table] = rows.filter((row) => !match(row));
      // ON DELETE CASCADE (and SET NULL for a deck's home)
      for (const [column, target] of Object.entries(pointsAt)) {
        if (target !== table || column === 'space_id') continue;
        for (const other of ['profile_links', 'profile_notes', 'profile_tasks', 'deck_links', 'deck_shares', ...(table === 'profiles' ? ['self_messages'] : [])]) {
          db[other] = db[other].filter((row) => !gone.has(row[column]));
        }
      }
      if (table === 'profiles') db.decks.forEach((deck) => { if (gone.has(deck.space_id)) deck.space_id = null; });
      return reply(204);
    }
    return reply(405, { message: 'no' });
  });
  await new Promise((resolve) => http.listen(port, resolve));
  const address = http.address();
  db = seed({ links, notes, tasks, jots, posts, imageBase: `http://localhost:${address.port}` });
  return {
    url: `http://localhost:${address.port}`,
    port: address.port,
    options,
    log,
    session: SESSION,
    /** The stored-session key supabase-js uses for this URL. */
    sessionKey: 'sb-localhost-auth-token',
    rows: (table) => db[table],
    close: () => new Promise((resolve) => { http.closeAllConnections(); http.close(resolve); }),
  };
};
