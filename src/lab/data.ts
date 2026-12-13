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
