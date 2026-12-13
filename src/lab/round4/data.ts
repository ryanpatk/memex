// Round 4 wears the same invented decks and cards as Round 3, so the two compare like for like.
import { cards, decks, type Card, type Deck } from '../round3/fixtures';
import { arches, hills, poster } from '../round3/art';

export { cards, decks };
export type { Card, Deck };

/*
 * The same screens on data chosen to break them (`?data=worst`): a title with
 * no place to wrap, a one-letter title, scripts other than Latin, emoji, a
 * link with no site, picture or icon, a card in every deck, a deck with a
 * very long name, a one-letter deck and a deck with nothing in it.
 */
const longWord = 'Zellige-backsplash-installation-guide_final_FINAL_v12_approved-by-everyone-twice.pdf';
export const worstCards: Card[] = [
  { id: 'w-1', title: longWord, when: '2h', art: arches, site: 'a-very-long-subdomain.of-an-even-longer-domain-name.example', url: `https://files.example/${longWord}?download=1&ref=${'x'.repeat(48)}` },
  { id: 'w-2', title: 'A', when: '3h', art: hills, site: 'a.example', url: 'https://a.example/' },
  { id: 'w-3', title: '抹茶と陶器の一日、京都にて。गर्म चाय और मिट्टी के प्याले 🍵🏺', when: 'Dec 2, 2025', art: poster, site: '陶器.example', url: 'https://xn--pss25c.example/kyoto' },
  { id: 'w-4', title: 'A link with no picture, no icon and no site name to fall back on', when: '5h', url: 'https://203.0.113.7/' },
  {
    id: 'w-5',
    title:
      'A very long jot that keeps going because nobody stopped to split it up: measure the east wall twice, call the plasterer back about the hallway, and remember that the island should be one material, not two, whatever the showroom says.',
    when: '6:35 AM',
  },
  { id: 'w-6', title: '👍', when: 'Now' },
  ...cards.slice(0, 4),
];
export const worstDecks: Deck[] = [
  { name: 'Kitchen renovation reference shortlist for the east wall, the pantry and the hallway, winter 2026 to spring 2027', color: 'coral', ids: ['w-1', 'w-2', 'w-3', 'w-4', 'b-1'] },
  { name: 'K', color: 'cyan', ids: ['w-1'] },
  { name: 'Nothing here yet', color: 'orange', ids: [] },
  { name: '京都の秋 🍁', color: 'green', ids: ['w-1', 'w-3'] },
  { name: 'Materials', color: 'gold', ids: ['w-1', 'b-1', 'b-3'] },
  { name: 'Woodwork', color: 'violet', ids: ['w-1', 'w-4'] },
  { name: 'Field trips', color: 'blue', ids: ['w-1', 'b-6'] },
  { name: 'Studio wall', color: 'pink', ids: ['w-1', 'w-2', 'b-8'] },
];
