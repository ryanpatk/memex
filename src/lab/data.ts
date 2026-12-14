/*
 * The lab's own made-up data: a shared deck for the public page, and X posts
 * for the text-led post card. All of it is invented; none of it is anyone's
 * saved link, account or words.
 */

/** Shaped like a real share token (core `DECK_SHARE_TOKEN_RE`), and answered only by src/lab/boot.ts. */
export const LAB_SHARE_TOKEN = `mxd_${'lab0'.repeat(10)}lab`;

const dot = (letter: string, hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="hsl(${hue} 45% 45%)"/><text x="16" y="21.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#fff">${letter}</text></svg>`)}`;

export const LAB_SHARE_DECK = {
  name: 'Kitchen: tile and plaster shortlist',
  links: [
    { url: 'https://tilejournal.example/zellige-field-guide', title: 'A field guide to zellige: glaze variation, lippage and grout', favicon_url: dot('T', 18) },
    { url: 'https://limeworks.example/tadelakt-vs-lime-plaster', title: 'Tadelakt or lime plaster? What each one does near water', favicon_url: dot('L', 150) },
    { url: 'https://pins.example/pin/88241', title: 'Warm oak open shelving over a zellige backsplash', favicon_url: dot('P', 0) },
    { url: 'https://video.example/watch?v=joinery-101', title: 'How Japanese joinery holds a house together without nails', favicon_url: dot('V', 4) },
    { url: 'https://brassworks.example/catalogue/pulls', title: 'Brushed brass pulls, 96 and 128 mm centres', favicon_url: dot('B', 42) },
    { url: 'https://terrazzo.example/journal/brass-inlay', title: 'Terrazzo floors with brass inlay strips: a small-room case study', favicon_url: dot('T', 200) },
    { url: 'https://plaster.example/notes/sealing-lime', title: 'Sealing lime plaster in a working kitchen', favicon_url: dot('P', 95) },
    { url: 'https://samples.example/order/three-tiles', title: 'Order three tile samples', favicon_url: null },
  ],
};

export interface LabPost {
  id: string;
  /** Display name and handle: invented accounts. */
  name: string;
  handle: string;
  /** “2h”, “Dec 9”. */
  when: string;
  text: string;
  /** An optional photo from the post (never the author's avatar). */
  photo?: string;
  deck: { name: string | null; color: string | null; extra: number };
}

const photo = (a: string, b: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/><g fill="#fff" opacity=".55"><rect x="40" y="40" width="60" height="60"/><rect x="130" y="40" width="60" height="60" opacity=".5"/><rect x="220" y="40" width="60" height="60"/><rect x="40" y="130" width="60" height="60" opacity=".5"/><rect x="130" y="130" width="60" height="60"/><rect x="220" y="130" width="60" height="60" opacity=".5"/></g></svg>`)}`;

export const LAB_POSTS: LabPost[] = [
  {
    id: 'post-1',
    name: 'Soft Hardware',
    handle: '@softhardware',
    when: '3h',
    text: 'Interfaces should feel like objects you can pick up, not paper you squint at.\n\nThe late-2000s console menus got this right: every tile answered your thumb, and nothing on screen was there only to be looked at. A thread, with twelve examples.',
    deck: { name: 'Morning reading', color: null, extra: 0 },
  },
  {
    id: 'post-2',
    name: 'Type Crit',
    handle: '@typecrit',
    when: 'Dec 11',
    text: 'The only three typeface pairings you need for product UI:\n\n1. One grotesque, two weights.\n2. A grotesque and a mono for numbers.\n3. A rounded display for the name on the door, and nothing else.',
    photo: photo('#9fd6a8', '#3f8f5a'),
    deck: { name: 'Type & grids', color: '#00b8f0', extra: 1 },
  },
  {
    id: 'post-3',
    name: 'Ceramics Daily',
    handle: '@ceramicsdaily',
    when: 'Dec 7',
    text: 'Five celadon glaze recipes that actually work at cone 6. Tested on porcelain and on a groggy stoneware, slow cooled. Recipe cards in the replies; the fourth one breaks beautifully over texture.',
    deck: { name: null, color: null, extra: 0 },
  },
];

/* ---------- Round 2 mocks: invented fixture data only ---------- */

export interface LabShareLink {
  id: string;
  url: string;
  site: string;
  path: string;
  title: string;
  favicon: string;
  note?: string;
  visited?: boolean;
}

export const LAB_R2_SHARE_DECK = {
  name: 'Kitchen: tile & plaster shortlist',
  curator: '@studio.north',
  updated: 'Dec 12, 2026',
  color: '#ff5a6f',
  summary: 'Eight references we keep coming back to for lime plaster, zellige grout lines, and unlacquered brass hardware.',
  links: [
    {
      id: 'sh-1',
      url: 'https://tilejournal.example/zellige-field-guide',
      site: 'tilejournal.example',
      path: '/zellige-field-guide',
      title: 'A field guide to zellige: glaze variation, lippage and 1.5 mm grout joints',
      favicon: dot('T', 18),
      note: 'Best section is the wet-zone sealing checklist near the bottom.',
    },
    {
      id: 'sh-2',
      url: 'https://limeworks.example/tadelakt-vs-lime-plaster',
      site: 'limeworks.example',
      path: '/tadelakt-vs-lime-plaster',
      title: 'Tadelakt or lime plaster? What each one does behind a working sink',
      favicon: dot('L', 150),
      note: 'Shown in classic visited-link purple as a visual example of raw HTML link states.',
      visited: true,
    },
    {
      id: 'sh-3',
      url: 'https://pins.example/pin/88241',
      site: 'pins.example',
      path: '/pin/88241',
      title: 'Warm oak open shelving over a handmade clay tile backsplash',
      favicon: dot('P', 352),
    },
    {
      id: 'sh-4',
      url: 'https://video.example/watch?v=joinery-101',
      site: 'video.example',
      path: '/watch?v=joinery-101',
      title: 'How Japanese joinery holds a timber shelf together without visible brackets',
      favicon: dot('V', 6),
      note: 'Skip to 06:40 for the concealed sliding dovetail cleat.',
    },
    {
      id: 'sh-5',
      url: 'https://brassworks.example/catalogue/pulls',
      site: 'brassworks.example',
      path: '/catalogue/pulls',
      title: 'Unlacquered brushed brass pulls — 96 mm and 128 mm centres',
      favicon: dot('B', 42),
      note: '96 mm fits the narrow pantry drawers; 128 mm for the main run.',
    },
    {
      id: 'sh-6',
      url: 'https://terrazzo.example/journal/brass-inlay',
      site: 'terrazzo.example',
      path: '/journal/brass-inlay',
      title: 'Terrazzo floors with 3 mm brass inlay strips: a small-room case study',
      favicon: dot('T', 202),
    },
    {
      id: 'sh-7',
      url: 'https://plaster.example/notes/sealing-lime',
      site: 'plaster.example',
      path: '/notes/sealing-lime',
      title: 'Sealing lime plaster with olive-oil soap vs. beeswax emulsion',
      favicon: dot('P', 96),
      note: 'Avoid acrylic sealers—they flatten the mineral sheen.',
    },
    {
      id: 'sh-8',
      url: 'https://samples.example/order/three-tiles',
      site: 'samples.example',
      path: '/order/three-tiles',
      title: 'Sample box order sheet: clay, bone, and olive glazes',
      favicon: dot('S', 260),
    },
  ] as LabShareLink[],
};

const tileArt = (bg: string, c1: string, c2: string, c3: string, kind: 'grid' | 'arch' | 'blocks' | 'stripes') => {
  const inner =
    kind === 'grid'
      ? `<rect x="28" y="28" width="110" height="110" fill="${c1}"/><rect x="162" y="28" width="110" height="110" fill="${c2}"/><rect x="28" y="162" width="110" height="110" fill="${c3}"/><rect x="162" y="162" width="110" height="110" fill="${c1}" opacity=".7"/>`
      : kind === 'arch'
        ? `<rect x="44" y="40" width="212" height="220" fill="${c1}"/><path d="M90 260 V130 A60 60 0 0 1 210 130 V260 Z" fill="${c2}"/><circle cx="150" cy="118" r="22" fill="${c3}"/>`
        : kind === 'blocks'
          ? `<rect x="0" y="0" width="165" height="190" fill="${c1}"/><rect x="165" y="0" width="135" height="120" fill="${c2}"/><rect x="165" y="120" width="135" height="180" fill="${c3}"/><rect x="0" y="190" width="165" height="110" fill="${bg}"/>`
          : `<rect x="0" y="0" width="300" height="75" fill="${c1}"/><rect x="0" y="75" width="300" height="75" fill="${c2}"/><rect x="0" y="150" width="300" height="75" fill="${c3}"/><rect x="0" y="225" width="300" height="75" fill="${bg}"/>`;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="${bg}"/>${inner}</svg>`)}`;
};

export interface LabBuilderItem {
  id: string;
  title: string;
  site: string;
  favicon: string;
  when: string;
  image: string;
  deckName: string | null;
  deckColor: string | null;
  inActiveDeck: boolean;
}

export const LAB_R2_BUILDER_ITEMS: LabBuilderItem[] = [
  {
    id: 'b-1',
    title: 'Warm oak open shelving over a zellige backsplash',
    site: 'tilejournal.example',
    favicon: dot('T', 18),
    when: '2h',
    image: tileArt('#e9dfd1', '#c7895c', '#8a5538', '#d9b589', 'grid'),
    deckName: 'Kitchen shortlist',
    deckColor: '#ff5a6f',
    inActiveDeck: true,
  },
  {
    id: 'b-2',
    title: 'Tadelakt or lime plaster? What each one does near water',
    site: 'limeworks.example',
    favicon: dot('L', 150),
    when: '3h',
    image: tileArt('#dfe5df', '#89a394', '#3d5a4c', '#c8d6cd', 'arch'),
    deckName: 'Kitchen shortlist',
    deckColor: '#ff5a6f',
    inActiveDeck: true,
  },
  {
    id: 'b-3',
    title: 'Swiss grid proportions in 1960s exhibition catalogues',
    site: 'grids.example',
    favicon: dot('G', 225),
    when: '5h',
    image: tileArt('#f2f2ef', '#2549d6', '#0c0d10', '#ffc928', 'blocks'),
    deckName: 'Type & grids',
    deckColor: '#00b8f0',
    inActiveDeck: false,
  },
  {
    id: 'b-4',
    title: 'Brushed brass pulls, 96 and 128 mm centres',
    site: 'brassworks.example',
    favicon: dot('B', 42),
    when: '6h',
    image: tileArt('#f4ecd8', '#d4a337', '#8c6614', '#e5cf8e', 'stripes'),
    deckName: 'Kitchen shortlist',
    deckColor: '#ff5a6f',
    inActiveDeck: true,
  },
  {
    id: 'b-5',
    title: 'How Japanese joinery holds a timber shelf without nails',
    site: 'video.example',
    favicon: dot('V', 6),
    when: 'Yesterday',
    image: tileArt('#ead7cb', '#cf6448', '#52291f', '#f0a67a', 'arch'),
    deckName: 'Kitchen shortlist',
    deckColor: '#ff5a6f',
    inActiveDeck: true,
  },
  {
    id: 'b-6',
    title: 'Kyoto in autumn: a two-day walking route through Higashiyama',
    site: 'kyoto.example',
    favicon: dot('K', 340),
    when: 'Yesterday',
    image: tileArt('#f5dcd9', '#e04f5f', '#42282d', '#f5a16e', 'blocks'),
    deckName: 'Kyoto, day one',
    deckColor: '#ff9f2e',
    inActiveDeck: false,
  },
  {
    id: 'b-7',
    title: 'Terrazzo floors with 3 mm brass inlay strips',
    site: 'terrazzo.example',
    favicon: dot('T', 202),
    when: '2d',
    image: tileArt('#e4e7ec', '#5077ff', '#1c2438', '#9eb8ff', 'grid'),
    deckName: 'Plaster',
    deckColor: '#ffc928',
    inActiveDeck: false,
  },
  {
    id: 'b-8',
    title: 'Five celadon glaze recipes that actually work at cone 6',
    site: 'ceramics.example',
    favicon: dot('C', 142),
    when: '3d',
    image: tileArt('#e1ece5', '#2fbf71', '#1a4d34', '#9edbb9', 'stripes'),
    deckName: null,
    deckColor: null,
    inActiveDeck: false,
  },
];

export const LAB_R2_DETAIL_ITEM = {
  title: 'Warm oak open shelving over a zellige backsplash',
  when: '2h ago',
  savedAt: 'Dec 13, 2026 · 09:48',
  site: 'tilejournal.example',
  url: 'https://tilejournal.example/zellige-field-guide',
  urlDisplay: 'tilejournal.example/zellige-field-guide',
  favicon: dot('T', 18),
  primaryDeck: { name: 'Tile & plaster research', color: '#ff5a6f' },
  decks: [
    { name: 'Tile & plaster research', color: '#e0334a' },
    { name: 'Kitchen shortlist', color: '#a87e00' },
  ],
  image: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
      <rect width="640" height="480" fill="#e9e1d5"/>
      <g>
        <rect x="40" y="36" width="130" height="128" fill="#d9cab7"/>
        <rect x="174" y="36" width="130" height="128" fill="#e2d5c4"/>
        <rect x="308" y="36" width="130" height="128" fill="#ccb9a1"/>
        <rect x="442" y="36" width="158" height="128" fill="#dfd2c0"/>
        <rect x="40" y="168" width="130" height="128" fill="#cbb69d"/>
        <rect x="174" y="168" width="130" height="128" fill="#d8c7b2"/>
        <rect x="308" y="168" width="130" height="128" fill="#e5d9c9"/>
        <rect x="442" y="168" width="158" height="128" fill="#cfc0ab"/>
      </g>
      <rect x="40" y="274" width="560" height="34" fill="#a67247"/>
      <rect x="40" y="308" width="560" height="10" fill="#7c512f"/>
      <rect x="92" y="206" width="58" height="68" fill="#2f353b"/>
      <rect x="166" y="226" width="42" height="48" fill="#f7f5f0"/>
      <circle cx="486" cy="242" r="32" fill="#d95843"/>
      <rect x="40" y="352" width="560" height="92" fill="#c7b8a3"/>
    </svg>`,
  )}`,
  note: 'Reference for the east kitchen wall: 34 mm white-oak shelf set directly into a tight 1.5 mm grout-line zellige field, keeping brass brackets concealed behind the tile.',
};
