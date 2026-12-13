import { LAB_R2_BUILDER_ITEMS, LAB_R2_DETAIL_ITEM } from '../data';
import { arches, brass, cups, hills, joinery, poster, shelf, stone } from './art';

export const decks = [
  { name: 'Kitchen shortlist', color: 'coral', ids: ['b-1', 'b-2', 'b-4', 'b-5'] },
  { name: 'Type & grids', color: 'cyan', ids: ['b-3'] },
  { name: 'Kyoto in autumn', color: 'orange', ids: ['b-6'] },
  { name: 'Clay & glaze', color: 'green', ids: ['b-8', 'b-1'] },
  { name: 'Materials', color: 'gold', ids: ['b-7', 'b-4', 'b-2'] },
  { name: 'Woodwork', color: 'violet', ids: ['b-5', 'b-1'] },
  { name: 'Field trips', color: 'blue', ids: ['b-6', 'b-3'] },
  { name: 'Studio wall', color: 'pink', ids: ['b-2', 'b-7', 'b-8'] },
];
export type Deck = (typeof decks)[number];
export type Card = {
  id: string;
  title: string;
  when: string;
  art?: typeof shelf;
  site?: string;
  favicon?: string;
  url?: string;
  note?: string;
};
const previews = [shelf, arches, poster, brass, joinery, hills, stone, cups];
const links: Card[] = LAB_R2_BUILDER_ITEMS.map(({ id, site, title, when, favicon }, i) => ({
  id,
  title,
  site,
  when,
  favicon,
  art: previews[i],
  url:
    i === 0
      ? LAB_R2_DETAIL_ITEM.url
      : `https://${site}/${['', 'lime-plaster', 'zurich-1968', 'pulls', 'timber', 'walking-route', 'inlay', 'celadon'][i]}`,
  note: i === 0 ? 'For the east wall. Set the oak shelf into the tile so the brackets disappear. Try a 1.5 mm grout line.' : undefined,
}));
export const cards: Card[] = [
  links[0],
  links[2],
  links[5],
  links[7],
  { id: 'note1', title: 'Ask about lime plaster in the hallway too.', when: '9:47 AM' },
  { id: 'note2', title: 'Brushed brass pulls, not black.', when: '8:33 AM' },
  links[1],
  links[3],
  links[4],
  links[6],
  { id: 'note3', title: 'The island should be one material, not two.', when: '6:51 AM' },
  { id: 'note4', title: 'Order three tile samples before Friday.', when: '6:35 AM' },
];
