import type { AgentToken, Deck, DeckLink, DeckShare, InboxProposal, Link, Note, Profile, SavedView, SelfMessage, Tag, Task } from '../types';
import type { MemoryData } from './repository';
import { toDayKey } from '../time';

/*
 * Demo data for the memory Repository: a believable, made-up person's
 * Library (a kitchen renovation, a Kyoto trip, a job search) with saves from
 * X, Pinterest and YouTube. Safe for screenshots: nothing here is real.
 * Pictures are generated SVGs, so it works offline. Dates are relative to
 * `now`, so Today / This week always have something in them.
 */

const USER = 'demo-user';
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A soft two-hue gradient with a couple of shapes, as a data URI. */
const picture = (hueA: number, hueB: number, shape: 'sun' | 'arch' | 'hills' | 'grid' | 'leaf', ratio = 1.25) => {
  const w = 800;
  const h = Math.round(w * ratio);
  const a = `oklch(0.86 0.07 ${hueA})`;
  const b = `oklch(0.62 0.11 ${hueB})`;
  const ink = `oklch(0.42 0.08 ${hueB})`;
  const shapes: Record<typeof shape, string> = {
    sun: `<circle cx="${w * 0.62}" cy="${h * 0.38}" r="${w * 0.2}" fill="${a}" opacity=".9"/><rect y="${h * 0.66}" width="${w}" height="${h * 0.34}" fill="${ink}" opacity=".55"/>`,
    arch: `<path d="M${w * 0.25} ${h}V${h * 0.45}a${w * 0.25} ${w * 0.25} 0 0 1 ${w * 0.5} 0V${h}Z" fill="${a}" opacity=".85"/><circle cx="${w * 0.5}" cy="${h * 0.42}" r="${w * 0.06}" fill="${ink}" opacity=".6"/>`,
    hills: `<path d="M0 ${h * 0.7}Q${w * 0.3} ${h * 0.45} ${w * 0.6} ${h * 0.68}T${w} ${h * 0.6}V${h}H0Z" fill="${ink}" opacity=".5"/><path d="M0 ${h * 0.82}Q${w * 0.4} ${h * 0.62} ${w} ${h * 0.8}V${h}H0Z" fill="${a}" opacity=".7"/>`,
    grid: Array.from({ length: 9 }, (_, i) => `<rect x="${w * 0.18 + (i % 3) * w * 0.22}" y="${h * 0.22 + Math.floor(i / 3) * w * 0.22}" width="${w * 0.18}" height="${w * 0.18}" rx="${w * 0.03}" fill="${i % 2 ? a : ink}" opacity=".75"/>`).join(''),
    leaf: `<ellipse cx="${w * 0.5}" cy="${h * 0.5}" rx="${w * 0.22}" ry="${h * 0.32}" transform="rotate(28 ${w * 0.5} ${h * 0.5})" fill="${ink}" opacity=".55"/><path d="M${w * 0.36} ${h * 0.76}L${w * 0.64} ${h * 0.24}" stroke="${a}" stroke-width="10" stroke-linecap="round"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${shapes[shape]}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/** A round favicon with one letter. */
const favicon = (letter: string, hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="oklch(0.55 0.12 ${hue})"/><text x="16" y="21.5" font-family="system-ui,sans-serif" font-size="16" font-weight="700" fill="white" text-anchor="middle">${letter}</text></svg>`,
  )}`;

export const createDemoData = (nowMs: number = Date.now()): MemoryData => {
  const ago = (ms: number) => new Date(nowMs - ms).toISOString();
  const stamp = (ms: number) => ({ created_at: ago(ms), updated_at: ago(ms) });
  /** A local calendar day `days` from now, as a task due date (YYYY-MM-DD). */
  const dayKey = (days: number) => {
    const date = new Date(nowMs);
    date.setDate(date.getDate() + days);
    return toDayKey(date);
  };

  const spaces: Profile[] = [
    { id: 'sp-kitchen', user_id: USER, name: 'Kitchen reno', ...stamp(60 * DAY) },
    { id: 'sp-kyoto', user_id: USER, name: 'Kyoto trip', ...stamp(50 * DAY) },
    { id: 'sp-jobs', user_id: USER, name: 'Job search', ...stamp(40 * DAY) },
    { id: 'sp-reading', user_id: USER, name: 'Reading', ...stamp(30 * DAY) },
  ];

  const tags: Tag[] = [
    { id: 'tg-inspo', user_id: USER, name: 'inspiration', color: '#e79c45', ...stamp(60 * DAY) },
    { id: 'tg-howto', user_id: USER, name: 'how-to', color: '#3d8fd6', ...stamp(60 * DAY) },
  ];

  type Seed = Omit<Link, 'user_id' | 'project_id' | 'order_index' | 'created_at' | 'updated_at'> & { at: number; edited?: number };
  const X = favicon('X', 260);
  const P = favicon('P', 20);
  const Y = favicon('▶', 25);
  const TO_READ_IDS = ['ln-2', 'ln-6', 'ln-10', 'ln-14', 'ln-19'];
  const GLOBAL_PINS = ['ln-6', 'ln-10', 'ln-4', 'ln-11', 'ln-15', 'ln-19', 'ln-21'];
  const seeds: Seed[] = [
    { id: 'ln-1', at: 2 * HOUR, url: 'https://www.pinterest.com/pin/880453', source: 'pinterest:save', title: 'Warm oak open shelving over a zellige backsplash', favicon_url: P, preview_image_url: picture(70, 40, 'grid', 1.4) },
    { id: 'ln-2', at: 3 * HOUR, url: 'https://x.com/softhardware/status/1852', source: 'x:bookmark', title: 'Interfaces should feel like objects you can pick up, not paper you squint at', description: 'A thread on tactile UI, with examples from late-2000s console menus.', favicon_url: X },
    { id: 'ln-3', at: 5 * HOUR, url: 'https://www.youtube.com/watch?v=joinery01', title: 'How Japanese joinery holds a house together without nails', favicon_url: Y, preview_image_url: picture(55, 30, 'arch', 0.5625) },
    { id: 'ln-4', at: 9 * HOUR, url: 'https://kyoto.travel/en/autumn-walks', title: 'Kyoto in autumn: a two-day walking route through Higashiyama', description: 'From Kiyomizu-dera down to Gion, with tea stops.', preview_image_url: picture(30, 15, 'hills', 0.66) },
    { id: 'ln-5', at: 1 * DAY + 2 * HOUR, url: 'https://www.pinterest.com/pin/771022', source: 'pinterest:save', title: 'Terrazzo floor with brass inlay strips', favicon_url: P, preview_image_url: picture(85, 50, 'grid', 1.2) },
    { id: 'ln-6', at: 1 * DAY + 6 * HOUR, url: 'https://calmtech.com/', title: 'Calm Technology: principles for tools that respect attention', description: 'Technology should require the smallest possible amount of attention.' },
    { id: 'ln-7', at: 2 * DAY, url: 'https://x.com/typecrit/status/1849', source: 'x:bookmark', title: 'The only three typeface pairings you need for product UI', favicon_url: X, preview_image_url: picture(260, 290, 'leaf', 0.75) },
    { id: 'ln-8', at: 2 * DAY + 5 * HOUR, url: 'https://www.youtube.com/watch?v=limeplaster', title: 'Plastering a lime wall, start to finish (no music)', favicon_url: Y, preview_image_url: picture(90, 70, 'sun', 0.5625) },
    { id: 'ln-9', at: 3 * DAY, url: 'https://www.pinterest.com/pin/662290', source: 'pinterest:save', title: 'Moss garden at Gio-ji, early morning', favicon_url: P, preview_image_url: picture(140, 160, 'leaf', 1.5) },
    { id: 'ln-10', at: 3 * DAY + 4 * HOUR, url: 'https://www.inkandswitch.com/local-first/', title: 'Local-first software: you own your data, in spite of the cloud', description: 'Seven ideals for software that keeps working when the company is gone.' },
    { id: 'ln-11', at: 4 * DAY, url: 'https://jobs.example.com/design/staff-product-designer', title: 'Staff Product Designer, Tools & Platform', description: 'Remote, full-time. Design system ownership and craft.' },
    { id: 'ln-12', at: 5 * DAY, url: 'https://www.pinterest.com/pin/559108', source: 'pinterest:save', title: 'Paper lanterns over a long dining table', favicon_url: P, preview_image_url: picture(60, 25, 'sun', 1.3) },
    { id: 'ln-13', at: 6 * DAY, url: 'https://x.com/ceramicsdaily/status/1840', source: 'x:bookmark', title: 'Five celadon glaze recipes that actually work at cone 6', favicon_url: X, preview_image_url: picture(170, 190, 'arch', 1) },
    { id: 'ln-14', at: 8 * DAY, url: 'https://www.youtube.com/watch?v=wiimenu', title: 'Why the Wii menu still feels good: a design retrospective', favicon_url: Y, preview_image_url: picture(230, 250, 'grid', 0.5625) },
    { id: 'ln-15', at: 10 * DAY, url: 'https://www.thisoldhouse.com/walls/lime-plaster-vs-drywall', title: 'Lime plaster vs. drywall: cost, feel and repair', preview_image_url: picture(75, 55, 'hills', 0.66) },
    { id: 'ln-16', at: 12 * DAY, url: 'https://www.pinterest.com/pin/448812', source: 'pinterest:save', title: 'Ryokan entry with a stone step and noren curtain', favicon_url: P, preview_image_url: picture(35, 20, 'arch', 1.45) },
    { id: 'ln-17', at: 15 * DAY, url: 'https://x.com/pmcraft/status/1830', source: 'x:bookmark', title: 'How I structure a portfolio case study in five slides', favicon_url: X },
    { id: 'ln-18', at: 20 * DAY, url: 'https://www.youtube.com/watch?v=brewratios', title: 'Pour-over: four brew ratios tasted side by side', favicon_url: Y, preview_image_url: picture(45, 30, 'sun', 0.5625) },
    { id: 'ln-19', at: 26 * DAY, url: 'https://www.japan-guide.com/e/e3900.html', title: 'Arashiyama bamboo grove: when to go to beat the crowds' },
    { id: 'ln-20', at: 34 * DAY, url: 'https://www.pinterest.com/pin/330017', source: 'pinterest:save', title: 'Fluted kitchen island in sage green against a lime plaster wall', favicon_url: P, preview_image_url: picture(150, 130, 'grid', 1.25) },
    { id: 'ln-21', at: 45 * DAY, url: 'https://read.example.org/essays/the-desk', title: 'The desk as an instrument: notes on working memory', description: 'An essay on keeping thinking visible.' },
  ];
  // Posts and pages that say what was saved (Milestone B1, linkContent.ts).
  // Invented people and words; the avatar addresses are made up and load nothing.
  const avatar = (n: number, handle: string) => `https://pbs.twimg.com/profile_images/100000000000000000${n}/${handle}_normal.jpg`;
  const post = (handle: string, name: string, n: number, source: 'fxtwitter' | 'syndication' | 'extension' = 'fxtwitter') => ({
    kind: 'x-post', source, author: { name, handle, avatar: avatar(n, handle) }, attempts: 1, fetched_by: 'app',
  });
  seeds.push(
    // Saved before B1: the post's words went to the description, and X's og:image for a post with no photo is the author's avatar
    { id: 'ln-30', at: 100 * MINUTE, url: 'https://x.com/lee_sample/status/1860000000000000001', source: 'x', title: 'Lee Sample (@lee_sample) on X', description: 'Limewash wants three thin coats, never one thick one. Mist the wall first and keep a wet edge.', favicon_url: X, preview_image_url: avatar(1, 'lee_sample') },
    // Text only
    { id: 'ln-31', at: 80 * MINUTE, url: 'https://x.com/sam_invented/status/1860000000000000002', source: 'x', title: 'Sam Invented (@sam_invented) on X', favicon_url: X, excerpt: 'A good tool disappears while you use it. You only notice the bad ones.', content_meta: { ...post('sam_invented', 'Sam Invented', 2), lang: 'en', created_at: ago(3 * DAY) }, content_status: 'done', content_fetched_at: ago(80 * MINUTE) },
    // With its own photo
    { id: 'ln-32', at: 70 * MINUTE, url: 'https://x.com/kiln_notes/status/1860000000000000003', source: 'x', title: 'Kiln Notes (@kiln_notes) on X', favicon_url: X, preview_image_url: picture(180, 200, 'arch', 0.8), excerpt: 'Celadon over porcelain slip, cone 6, slow cool. The crackle came up overnight.', content_meta: { ...post('kiln_notes', 'Kiln Notes', 3, 'syndication'), media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/InventedKiln01.jpg' }], created_at: ago(2 * DAY) }, content_status: 'done', content_fetched_at: ago(70 * MINUTE) },
    // A long one, from a thread
    {
      id: 'ln-33', at: 60 * MINUTE, url: 'https://x.com/lee_sample/status/1860000000000000004', source: 'x', title: 'Lee Sample (@lee_sample) on X', favicon_url: X,
      excerpt: 'What I learned finishing four rooms in lime this year.\n\n1. The wall decides the schedule, not you. Lime cures by taking carbon from the air, and it does that at its own pace.\n\n2. Mist before every coat. A dry wall pulls the water out of the mix before it can bond, and the coat dusts off a week later.\n\n3. Thin coats. Three you can nearly see through beat one that looks finished on the day.\n\n4. Keep a wet edge and work to a corner or a line. Stopping in the middle of a wall leaves a mark you will look at for ten years.\n\n5. Burnish late, with a clean steel trowel, when a thumbprint no longer shows.\n\n6. It looks wrong for a week. It dries lighter and more even than you fear. Leave it alone.',
      content_meta: { ...post('lee_sample', 'Lee Sample', 1), thread: true, created_at: ago(9 * DAY) }, content_status: 'done', content_fetched_at: ago(60 * MINUTE),
    },
    // Quoting another post
    { id: 'ln-34', at: 50 * MINUTE, url: 'https://x.com/sam_invented/status/1860000000000000005', source: 'x', title: 'Sam Invented (@sam_invented) on X', favicon_url: X, excerpt: 'This, and it is also why I stopped adding settings.', content_meta: { ...post('sam_invented', 'Sam Invented', 2, 'extension'), quoted: { text: 'Every option you add is a decision you handed to someone who came to get something done.', author_name: 'Dana Example', author_handle: 'dana_example', url: 'https://x.com/dana_example/status/1850000000000000009' }, created_at: ago(1 * DAY) }, content_status: 'done', content_fetched_at: ago(50 * MINUTE) },
  );
  /** What some of the pages above say: the start of their readable text. */
  const excerpts: Record<string, string> = {
    'ln-4': 'Start at Kiyomizu-dera before the tour buses, when the wooden stage is still in shade. From there the lanes of Sannenzaka and Ninenzaka run downhill past teahouses that open at nine. Allow a morning; the walk is short but everything asks you to stop.',
    'ln-6': 'Technology should require the smallest possible amount of attention. A calm tool informs and creates calm: it moves to the edge of your attention when it has nothing to say, and comes back only when it does. The scarce resource is not technology. It is attention.',
    'ln-10': 'Cloud apps are easy to share and hard to own. When the service goes away, so does your work. Local-first software keeps the primary copy on your own device and treats the server as a helper: it is fast, it works offline, and it is still yours in ten years.',
    'ln-11': 'You will own the design system used by forty engineers and six designers, and the tools they use to ship with it. We care about craft that survives contact with real data: long names, empty states, slow networks.',
    'ln-19': 'The grove is at its quietest before eight and after five. Midday in November it is shoulder to shoulder. Enter from the north side by Okochi Sanso and walk it downhill.',
  };
  seeds.forEach((seed) => {
    const excerpt = excerpts[seed.id];
    if (!excerpt) return;
    Object.assign(seed, { excerpt, content_meta: { kind: 'page', source: 'page', attempts: 1, fetched_by: 'app' }, content_status: 'done', content_fetched_at: ago(seed.at) });
  });
  const links: Link[] = seeds.map(({ at, edited, ...rest }, index) => ({
    ...rest,
    user_id: USER,
    project_id: 'library',
    order_index: index,
    created_at: ago(at),
    updated_at: ago(edited ?? at),
    // Seven global pins, so the top bar shows five and “+2” (two placed by hand, the rest by name)
    is_super_favorite: GLOBAL_PINS.includes(rest.id),
    pin_position: rest.id === 'ln-10' ? 1 : rest.id === 'ln-6' ? 2 : null,
    // A short reading list (To-Read): four to read, one already read
    lists: rest.lists ?? (TO_READ_IDS.includes(rest.id) ? ['to-read'] : rest.id === 'ln-17' ? ['to-read', 'read'] : []),
  }));

  const notes: Note[] = [
    { id: 'nt-1', user_id: USER, title: 'Kitchen measurements', body: '- Back wall: 3.42 m\n- Window sill height: 1.05 m\n- Island: 2.4 × 0.9 m, 1 m clearance all round\n\nAsk about the soffit before ordering cabinets.', order_index: 0, created_at: ago(9 * DAY), updated_at: ago(4 * HOUR) },
    { id: 'nt-2', user_id: USER, title: 'Portfolio walkthrough script', body: 'Open with the problem, not the screens. Three projects, eight minutes each.\n\n1. memex — the Journal\n2. Design system migration\n3. Onboarding rewrite', order_index: 1, created_at: ago(6 * DAY), updated_at: ago(1 * DAY + 3 * HOUR) },
    { id: 'nt-3', user_id: USER, title: 'Kyoto day 2', body: 'Morning: Fushimi Inari before 7.\nLunch: Nishiki market.\nAfternoon: Gio-ji moss garden, Arashiyama.\nEvening: Pontocho.', order_index: 2, created_at: ago(11 * DAY), updated_at: ago(2 * DAY + 2 * HOUR) },
    { id: 'nt-4', user_id: USER, title: 'Calm Technology — reading notes', body: 'Tech should inform without demanding focus. Make the periphery do the work.\n\n> The right amount of technology is the minimum needed to solve the problem.', order_index: 3, captured_by: 'agent', captured_client: 'Grok Bot: reading', created_at: ago(1 * DAY + 5 * HOUR), updated_at: ago(1 * DAY + 4 * HOUR) },
    { id: 'nt-5', user_id: USER, title: 'Gift ideas', body: 'Celadon cups for Mum. A good pour-over kettle. Linen napkins.', order_index: 4, created_at: ago(18 * DAY), updated_at: ago(18 * DAY) },
  ];

  const tasks: Task[] = [
    { id: 'tk-1', user_id: USER, title: 'Order three tile samples', is_done: false, order_index: 0, ...stamp(3 * HOUR) },
    { id: 'tk-2', user_id: USER, title: 'Send portfolio link to the recruiter', is_done: false, order_index: 1, ...stamp(1 * DAY) },
    { id: 'tk-3', user_id: USER, title: 'Book the ryokan in Higashiyama', is_done: true, order_index: 2, created_at: ago(9 * DAY), updated_at: ago(2 * DAY) },
    { id: 'tk-4', user_id: USER, title: 'Call the electrician about the island outlet', is_done: false, order_index: 3, ...stamp(4 * DAY) },
    { id: 'tk-5', user_id: USER, title: 'Renew passport', is_done: true, order_index: 4, created_at: ago(30 * DAY), updated_at: ago(12 * DAY) },
    { id: 'tk-6', user_id: USER, title: 'Confirm the plasterer’s quote', is_done: false, due_date: dayKey(0), order_index: 5, ...stamp(2 * DAY) },
    { id: 'tk-7', user_id: USER, title: 'Reply to Dana about the design exercise', is_done: false, due_date: dayKey(-1), order_index: 6, ...stamp(3 * DAY) },
    { id: 'tk-8', user_id: USER, title: 'Buy a JR Pass', is_done: false, due_date: dayKey(5), order_index: 7, ...stamp(6 * DAY) },
    { id: 'tk-9', user_id: USER, title: 'Return the library books', is_done: false, order_index: 8, ...stamp(5 * HOUR) },
  ];

  const jots: SelfMessage[] = [
    { id: 'jt-1', user_id: USER, profile_id: null, body: 'The island should be one material, not two.', ...stamp(5 * HOUR) },
    { id: 'jt-2', user_id: USER, profile_id: null, body: 'Ask about lime plaster in the hallway too', ...stamp(2 * HOUR + 4 * 60 * 1000) },
    { id: 'jt-3', user_id: USER, profile_id: 'sp-kitchen', body: 'Plasterer can start the week of the 18th if we decide on the finish by Friday.', ...stamp(1 * DAY + 3 * HOUR) },
    { id: 'jt-4', user_id: USER, profile_id: 'sp-kitchen', body: 'Sage green island + warm oak shelves. Keep the worktop pale.', ...stamp(3 * HOUR + 20 * 60 * 1000) },
    { id: 'jt-5', user_id: USER, profile_id: 'sp-kyoto', body: 'Gio-ji opens at 9. Go first, before the tour buses.', ...stamp(3 * DAY + 2 * HOUR) },
    // Follow-ups written a minute or two later: the Journal stacks these into one thought (17B)
    { id: 'jt-6', user_id: USER, profile_id: null, body: 'Or tadelakt? Ask which one the plasterer would rather do.', ...stamp(2 * HOUR + 150_000) },
    { id: 'jt-7', user_id: USER, profile_id: 'sp-kitchen', body: 'Brushed brass pulls, not black.', ...stamp(3 * HOUR + 18 * 60 * 1000) },
    { id: 'jt-8', user_id: USER, profile_id: 'sp-kyoto', body: 'Then Okochi Sanso garden, ten minutes up the hill.', ...stamp(3 * DAY + 2 * HOUR - 2 * 60 * 1000) },
  ];

  const spaceLinks = [
    ['sp-kitchen', 'ln-1'], ['sp-kitchen', 'ln-5'], ['sp-kitchen', 'ln-8'], ['sp-kitchen', 'ln-15'], ['sp-kitchen', 'ln-20'], ['sp-kitchen', 'ln-12'],
    ['sp-kyoto', 'ln-4'], ['sp-kyoto', 'ln-9'], ['sp-kyoto', 'ln-16'], ['sp-kyoto', 'ln-19'], ['sp-kyoto', 'ln-3'],
    ['sp-jobs', 'ln-11'], ['sp-jobs', 'ln-17'],
    ['sp-reading', 'ln-6'], ['sp-reading', 'ln-10'], ['sp-reading', 'ln-21'], ['sp-reading', 'ln-2'],
  ].map(([profile_id, link_id]) => ({ profile_id, link_id, is_super_favorite: link_id === 'ln-15' || link_id === 'ln-8' || link_id === 'ln-19' }));

  const spaceNotes = [
    ['sp-kitchen', 'nt-1'], ['sp-jobs', 'nt-2'], ['sp-kyoto', 'nt-3'], ['sp-reading', 'nt-4'],
  ].map(([profile_id, note_id]) => ({ profile_id, note_id }));

  const spaceTasks = [
    ['sp-kitchen', 'tk-1'], ['sp-jobs', 'tk-2'], ['sp-kyoto', 'tk-3'], ['sp-kitchen', 'tk-4'],
    ['sp-kitchen', 'tk-6'], ['sp-jobs', 'tk-7'], ['sp-kyoto', 'tk-8'],
  ].map(([profile_id, task_id]) => ({ profile_id, task_id }));

  const views: SavedView[] = [
    {
      id: 'vw-kitchen',
      user_id: USER,
      name: 'Kitchen moodboard',
      definition: { filters: { sources: ['pinterest'], spaces: ['sp-kitchen'] }, layout: 'grid' },
      position: 0,
      ...stamp(7 * DAY),
    },
    {
      id: 'vw-queue',
      user_id: USER,
      name: 'Reading queue',
      definition: {
        filters: { types: ['link'], spaces: ['unfiled'] },
        sort: { field: 'saved', direction: 'desc' },
        layout: 'table',
      },
      position: 1,
      ...stamp(5 * DAY),
    },
  ];

  // An agent at work (MCP, docs/mcp.md): one token and three proposals waiting in the Inbox.
  const agentTokens: AgentToken[] = [
    { id: 'at-1', client_name: 'Grok Bot: reading', scope: 'read_write', created_at: ago(20 * DAY), expires_at: new Date(nowMs + 70 * DAY).toISOString(), revoked_at: null, last_used_at: ago(1 * DAY + 4 * HOUR) },
    { id: 'at-2', client_name: 'Claude Code', scope: 'read', created_at: ago(40 * DAY), expires_at: null, revoked_at: ago(10 * DAY), last_used_at: ago(12 * DAY) },
  ];
  const proposal = (p: Pick<InboxProposal, 'id' | 'kind' | 'item_type' | 'item_id' | 'changes'> & Partial<InboxProposal>, at: number): InboxProposal => ({
    user_id: USER,
    token_id: 'at-1',
    client_name: 'Grok Bot: reading',
    space_id: null,
    reason: null,
    base_updated_at: ago(at + HOUR),
    status: 'pending',
    decided_at: null,
    created_at: ago(at),
    ...p,
  });
  const proposals: InboxProposal[] = [
    proposal({ id: 'pr-1', kind: 'file', item_type: 'link', item_id: 'ln-14', space_id: 'sp-reading', changes: {}, reason: 'A design retrospective, like the rest of Reading' }, 3 * HOUR),
    proposal({ id: 'pr-2', kind: 'append', item_type: 'note', item_id: 'nt-1', changes: { text: '- Soffit: 30 cm drop above the window (from the builder’s email)' }, reason: 'Adds the soffit size you asked about' }, 2 * HOUR),
    proposal({ id: 'pr-3', kind: 'edit', item_type: 'task', item_id: 'tk-4', changes: { title: 'Call the electrician about the island outlet and the pendant circuit', due_date: new Date(nowMs + 3 * DAY).toISOString().slice(0, 10) }, base_updated_at: ago(4 * DAY) }, 1 * HOUR),
  ];

  // Six decks (docs/decks.md). Three hand-picked ones from before rules: two
  // at home in a space, one across spaces. Then one of each kind of the one
  // deck concept, (rule's matches) + (added by hand) − (hidden):
  //   dk-plaster  follows a search and nothing else: “plaster” matches three
  //               links and a task, and whatever is saved later
  //   dk-pins     follows a site (six pins), with one video added by hand
  //               that the rule doesn't match and one pin hidden
  //   dk-watch    frozen: no rule, four links exactly as picked
  const deck = (id: string, name: string, space_id: string | null, position: number, opened: number | null, created: number, more: Pick<Deck, 'query' | 'color'> = {}): Deck => ({
    id, user_id: USER, name, space_id, kind: more.query ? 'smart' : 'manual', query: null, color: null, layout: {}, position, last_opened_at: opened === null ? null : ago(opened), ...stamp(created), ...more,
  });
  const decks: Deck[] = [
    deck('dk-tiles', 'Tile & plaster research', 'sp-kitchen', 1, 2 * HOUR, 20 * DAY),
    deck('dk-kyoto', 'Kyoto, day one', 'sp-kyoto', 2, 3 * DAY, 18 * DAY),
    deck('dk-morning', 'Morning reading', null, 3, 20 * HOUR, 10 * DAY),
    deck('dk-plaster', 'Plaster', null, 4, null, 7 * DAY, { query: { words: ['plaster'] }, color: '#e79c45' }),
    deck('dk-pins', 'Pinterest finds', null, 5, 6 * DAY, 6 * DAY, { query: { sites: ['pinterest.com'] }, color: '#d9534f' }),
    deck('dk-watch', 'Watch later', null, 6, null, 4 * DAY, { color: '#3d8fd6' }),
  ];
  const deckOrder: Record<string, string[]> = {
    'dk-tiles': ['ln-1', 'ln-5', 'ln-15', 'ln-8', 'ln-20'],
    'dk-kyoto': ['ln-4', 'ln-19', 'ln-16', 'ln-9'],
    // Across spaces: Reading, Job search and an unfiled save
    'dk-morning': ['ln-10', 'ln-6', 'ln-2', 'ln-14', 'ln-11', 'ln-21'],
    // Added by hand to a deck that follows a site: a video, not a pin
    'dk-pins': ['ln-3'],
    // Frozen: the four videos, as they stood
    'dk-watch': ['ln-14', 'ln-3', 'ln-18', 'ln-8'],
  };
  // Left out of a deck its rule would show (a hidden row has position 0)
  const deckHidden: Record<string, string[]> = { 'dk-pins': ['ln-12'] };
  const deckLinks: DeckLink[] = [
    ...Object.entries(deckOrder).flatMap(([deck_id, ids]) =>
      ids.map((link_id, i) => ({ id: `dl-${deck_id}-${link_id}`, user_id: USER, deck_id, link_id, position: i + 1, hidden: false, section: null, created_at: ago(9 * DAY - i * HOUR) })),
    ),
    ...Object.entries(deckHidden).flatMap(([deck_id, ids]) =>
      ids.map((link_id) => ({ id: `dl-${deck_id}-${link_id}`, user_id: USER, deck_id, link_id, position: 0, hidden: true, section: null, created_at: ago(5 * DAY) })),
    ),
  ];
  const deckShares: DeckShare[] = [
    { id: 'ds-1', user_id: USER, deck_id: 'dk-morning', label: 'Studio laptop', created_at: ago(5 * DAY), expires_at: ago(-25 * DAY), revoked_at: null, last_viewed_at: ago(DAY) },
    { id: 'ds-2', user_id: USER, deck_id: 'dk-morning', label: null, created_at: ago(40 * DAY), expires_at: ago(33 * DAY), revoked_at: null, last_viewed_at: null },
  ];

  return {
    user: { id: USER, email: 'demo@memex.local', user_metadata: { full_name: 'Demo' } },
    links,
    notes,
    tasks,
    tags,
    spaces,
    jots,
    linkTags: [['tg-inspo', 'ln-1'], ['tg-inspo', 'ln-12'], ['tg-howto', 'ln-8']],
    noteTags: [],
    taskTags: [],
    spaceLinks,
    spaceNotes,
    spaceTasks,
    views,
    agentTokens,
    proposals,
    decks,
    deckLinks,
    deckShares,
  };
};
