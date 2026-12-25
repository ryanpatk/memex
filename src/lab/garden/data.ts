import { picture, type ArtKind } from './art';
import { DAY, HOUR, seasonOf, seeded, type Plant, type Season } from './life';
import { bedOf, type Flower } from './petals';

/*
 * The made-up garden: 288 links in 19 beds over a little under three years.
 * Every title, site and picture is invented (sites end in `.example`, which
 * can never be registered). Dates count back from now, so there are always
 * fresh plantings and an “on this day”.
 */

export interface Specimen extends Plant {
  /** Its number in the catalogue: 1 is the oldest. */
  no: number;
  title: string;
  host: string;
  url: string;
  excerpt?: string;
  /** What kind of thing it is, set like a botanical variety: “var. essay”. */
  variety: string;
  image?: string;
  ratio: number;
}

type Row = readonly [title: string, host: string, variety: string, excerpt?: string];
const ROWS: Record<string, { art: readonly ArtKind[]; rows: readonly Row[] }> = {
  quiet: {
    art: ['phyllo', 'dial', 'rows'],
    rows: [
      ['A tool should wait until it is asked', 'slowsoftware.example', 'essay', 'The best instruments sit still. They hold their last position, say what they are doing, and never call you back.'],
      ['Interfaces that know when to stop', 'plainpanel.example', 'essay'],
      ['Notes from a year without badges', 'slowsoftware.example', 'journal', 'Nothing broke. I opened the app when I needed it, and closed it when I was finished.'],
      ['The case for one good default', 'plainpanel.example', 'talk'],
      ['Calm is a feature you maintain', 'ordinarytools.example', 'essay'],
    ],
  },
  glaze: {
    art: ['vessel', 'contour', 'phyllo'],
    rows: [
      ['Celadon over porcelain, cone 6, slow cool', 'kilnnotes.example', 'recipe'],
      ['Why iron reds go brown, and how to stop them', 'kilnnotes.example', 'guide', 'Hold at the top for ten minutes, then let the kiln fall on its own. The red comes on the way down.'],
      ['Forty test tiles, one feldspar', 'studioash.example', 'study'],
      ['Throwing a bottle neck without losing the shoulder', 'studioash.example', 'video'],
      ['A field guide to crackle', 'kilnnotes.example', 'guide'],
    ],
  },
  type: {
    art: ['letter', 'letter', 'rows'],
    rows: [
      ['A grotesk drawn for timetables', 'specimenhouse.example', 'specimen'],
      ['Optical sizes, explained with one letter a', 'specimenhouse.example', 'essay'],
      ['Tabular figures and why columns wobble', 'setinmetal.example', 'guide', 'If a one is narrower than an eight, every total you print will lean.'],
      ['Italics that were never slanted', 'setinmetal.example', 'history'],
      ['The ampersand is a small drawing', 'specimenhouse.example', 'essay'],
    ],
  },
  supper: {
    art: ['petals', 'vessel', 'hills'],
    rows: [
      ['Beans, slowly, with the lid ajar', 'lowflame.example', 'recipe'],
      ['Saffron: how little is enough', 'lowflame.example', 'guide', 'Twelve threads for four people. Warm the water first, then wait until it is the colour of a marigold.'],
      ['Sunday bread for people who forget', 'crumbandco.example', 'recipe'],
      ['A soup that is better on Tuesday', 'lowflame.example', 'recipe'],
      ['Pickling the end of summer', 'crumbandco.example', 'guide'],
    ],
  },
  colour: {
    art: ['petals', 'rows', 'weave'],
    rows: [
      ['Colour lives in its neighbours', 'afterimage.example', 'essay', 'Put the same grey on red and on green and ask someone which is lighter. They will be sure, and wrong.'],
      ['Mixing a black that is not black', 'afterimage.example', 'guide'],
      ['Six hues are enough for a map', 'inkandvalue.example', 'study'],
      ['The year everything was mauve', 'inkandvalue.example', 'history'],
      ['A swatch book from a dye works, 1911', 'openarchive.example', 'archive'],
    ],
  },
  botany: {
    art: ['umbel', 'petals', 'phyllo'],
    rows: [
      ['How to press a flower so it keeps its blue', 'fieldguide.example', 'guide', 'Change the paper on the first day, and again on the third. Colour is lost to damp, never to time.'],
      ['Umbellifers of the river path', 'fieldguide.example', 'key'],
      ['The golden angle, counted by hand', 'fieldguide.example', 'study'],
      ['What a herbarium label must say', 'fieldguide.example', 'guide'],
      ['Seeds that wait a hundred years', 'fieldguide.example', 'essay'],
    ],
  },
  maps: {
    art: ['contour', 'plan', 'hills'],
    rows: [
      ['Contours drawn from a rowing boat', 'chartroom.example', 'history'],
      ['A legend should fit in your hand', 'chartroom.example', 'essay'],
      ['Plotting a year of rain on one sheet', 'wideatlas.example', 'study', 'Each ring is a month. The thick ones are the weeks the path flooded.'],
      ['The island that moved between editions', 'wideatlas.example', 'history'],
      ['Hachures before shading', 'chartroom.example', 'archive'],
    ],
  },
  lamps: {
    art: ['lamp', 'lamp', 'hills'],
    rows: [
      ['A paper shade, folded in one evening', 'warmwatt.example', 'plan'],
      ['Why 2700 kelvin feels like home', 'warmwatt.example', 'essay'],
      ['Lighting a room from the corners in', 'goodbulb.example', 'guide', 'Leave the ceiling dark. Three low lamps do more for a face than one bright one overhead.'],
      ['The desk lamp with two springs', 'goodbulb.example', 'history'],
    ],
  },
  local: {
    art: ['plan', 'phyllo', 'rows'],
    rows: [
      ['Your data, on the thing in your hand', 'offlinefirst.example', 'essay', 'The network is a courtesy. The work should be here when it is not.'],
      ['Merging two edits without asking anyone', 'offlinefirst.example', 'paper'],
      ['Sync is a conversation, not a copy', 'smallserver.example', 'talk'],
      ['A garden that works in a tunnel', 'smallserver.example', 'journal'],
    ],
  },
  press: {
    art: ['letter', 'stems', 'weave'],
    rows: [
      ['Two colours, three passes', 'platenpress.example', 'print'],
      ['Setting a wedding in 12 point', 'platenpress.example', 'journal'],
      ['How much impression is too much', 'platenpress.example', 'guide', 'You should feel it with a fingertip and not see it from the back.'],
      ['Wood type with a missing R', 'openarchive.example', 'archive'],
    ],
  },
  signs: {
    art: ['plan', 'dial', 'letter'],
    rows: [
      ['An arrow is a promise', 'thiswayup.example', 'essay'],
      ['Hospital corridors, colour by colour', 'thiswayup.example', 'study', 'People followed the line on the floor long after they had stopped reading the walls.'],
      ['Numbering the platforms', 'thiswayup.example', 'history'],
      ['Reading speed at walking pace', 'plainpanel.example', 'paper'],
    ],
  },
  walks: {
    art: ['hills', 'hills', 'contour'],
    rows: [
      ['Eleven miles with one hill', 'farpath.example', 'route'],
      ['The coast path in a week, no tent', 'farpath.example', 'route'],
      ['Walking a river to where it starts', 'farpath.example', 'journal', 'On the third day it was a stream, and on the fourth a wet place in a field.'],
      ['Boots, resoled twice', 'mendandkeep.example', 'journal'],
    ],
  },
  dials: {
    art: ['dial', 'dial', 'phyllo'],
    rows: [
      ['The volume knob with a dead zone', 'knobfeel.example', 'study'],
      ['A radio you can use in the dark', 'knobfeel.example', 'history', 'Every control is a different shape. After a week your hand knows the room better than you do.'],
      ['Speaker grilles, drilled by eye', 'knobfeel.example', 'archive'],
      ['Detents: how a click is made', 'ordinarytools.example', 'guide'],
    ],
  },
  weave: {
    art: ['weave', 'weave', 'rows'],
    rows: [
      ['A blanket in five yarns', 'warpandweft.example', 'pattern'],
      ['Reading a draft like sheet music', 'warpandweft.example', 'guide'],
      ['Madder, weld and woad', 'warpandweft.example', 'study', 'Three plants, and between them every colour in the tapestry.'],
      ['The selvedge tells you who made it', 'openarchive.example', 'essay'],
    ],
  },
  houses: {
    art: ['plan', 'lamp', 'hills'],
    rows: [
      ['A house with one long window', 'smallplot.example', 'plan'],
      ['Forty square metres, four people', 'smallplot.example', 'study', 'Everything that could be a wall is a cupboard. The table is the only thing that stays put.'],
      ['Stairs you can also sit on', 'smallplot.example', 'plan'],
      ['The porch is a room', 'smallplot.example', 'essay'],
    ],
  },
  sound: {
    art: ['phyllo', 'hills', 'contour'],
    rows: [
      ['Dawn chorus, one microphone, no edits', 'longtake.example', 'recording'],
      ['How to record rain without a roof', 'longtake.example', 'video'],
      ['The hum of a small town', 'longtake.example', 'recording', 'At four in the morning you can hear the transformer behind the bakery, and then the bakery.'],
      ['Wind is the enemy; also the subject', 'longtake.example', 'talk'],
    ],
  },
  repair: {
    art: ['dial', 'plan', 'vessel'],
    rows: [
      ['Mending a kettle that was meant to be thrown away', 'mendandkeep.example', 'guide'],
      ['A visible darn, in red', 'mendandkeep.example', 'guide'],
      ['Screws, and the people who hide them', 'mendandkeep.example', 'essay', 'If it opens, it belongs to you.'],
      ['The spare part that outlived the maker', 'mendandkeep.example', 'journal'],
    ],
  },
  plots: {
    art: ['plan', 'stems', 'umbel'],
    rows: [
      ['Planting a border for August', 'deepborder.example', 'plan'],
      ['Tulips under, dahlias over', 'deepborder.example', 'plan'],
      ['A cutting garden in six rows', 'deepborder.example', 'plan', 'Plant the tall ones to the north. Cut on the diagonal, early, before the bees are up.'],
      ['Leave the seed heads until March', 'deepborder.example', 'essay'],
    ],
  },
  paper: {
    art: ['rows', 'letter', 'stems'],
    rows: [
      ['Iron gall ink, from an oak tree', 'inkandvalue.example', 'recipe'],
      ['Paper has a direction', 'platenpress.example', 'guide', 'Fold it both ways. One of them will crack.'],
      ['A notebook that lies flat', 'ordinarytools.example', 'study'],
      ['Blotting, a lost pleasure', 'inkandvalue.example', 'essay'],
    ],
  },
  '': {
    art: ['stems', 'hills', 'phyllo'],
    rows: [
      ['Something about bees and right angles', 'readlater.example', 'article'],
      ['Untitled scan, page 14', 'openarchive.example', 'archive'],
      ['The one about the lighthouse keeper', 'readlater.example', 'article', 'He kept two logs: one for the ships, one for the weather, and a third nobody asked for.'],
      ['Thread on ferry timetables', 'readlater.example', 'thread'],
      ['How moss chooses a wall', 'fieldguide.example', 'article'],
    ],
  },
};

/** What each season leans towards, so the timeline's colours turn with the year. */
const IN_SEASON: Record<Season, readonly string[]> = {
  Spring: ['colour', 'press', 'weave', 'botany', 'plots'],
  Summer: ['supper', 'lamps', 'houses', 'walks', 'supper'],
  Autumn: ['glaze', 'signs', 'repair', 'glaze', 'supper'],
  Winter: ['quiet', 'type', 'local', 'maps', 'sound', 'dials', 'paper'],
};
const ALL = Object.keys(ROWS).filter(Boolean);

/** The first screen, chosen by hand: eight fresh plantings, then a steep fall into the past. */
const FIRST: readonly [bed: string, age: number][] = [
  ['botany', 1.2 * HOUR], ['glaze', 3 * HOUR], ['type', 6 * HOUR], ['colour', 9 * HOUR], ['supper', 20 * HOUR], ['quiet', 26 * HOUR], ['sound', 33 * HOUR], ['weave', 41 * HOUR],
  ['lamps', 3.2 * DAY], ['maps', 4 * DAY], ['press', 5.5 * DAY], ['plots', 7 * DAY], ['', 9 * DAY], ['local', 11 * DAY], ['dials', 14 * DAY], ['walks', 17 * DAY], ['signs', 21 * DAY], ['houses', 26 * DAY],
  ['colour', 32 * DAY], ['glaze', 38 * DAY], ['type', 45 * DAY], ['', 52 * DAY], ['repair', 60 * DAY], ['botany', 69 * DAY], ['paper', 78 * DAY], ['supper', 88 * DAY], ['weave', 97 * DAY], ['maps', 107 * DAY], ['lamps', 118 * DAY], ['plots', 129 * DAY],
];
const RATIOS = [0.75, 1, 1.25, 0.66, 1.1, 0.8];
export const TOTAL = 288;
const SPAN_DAYS = 1060;

export const flowerOf = (one: { bed: string | null }): Flower | null => bedOf(one.bed)?.flower ?? null;

export const createGarden = (now: number): Specimen[] => {
  const random = seeded(20);
  const used = new Map<string, number>();
  const out: Specimen[] = [];
  let age = FIRST[FIRST.length - 1][1];
  const step = (SPAN_DAYS * DAY - age) / (TOTAL - FIRST.length);
  let before = '';
  for (let i = 0; i < TOTAL; i += 1) {
    let bed: string;
    if (i < FIRST.length) [bed, age] = FIRST[i];
    else {
      age += step * (0.25 + 1.5 * random());
      const lean = IN_SEASON[seasonOf(now - age).season];
      bed = random() < 0.06 ? '' : random() < 0.68 ? lean[Math.floor(random() * lean.length)] : ALL[Math.floor(random() * ALL.length)];
      if (bed === before && random() < 0.7) bed = ALL[Math.floor(random() * ALL.length)];
    }
    before = bed;
    // A few fall exactly on this day, one and two years back
    const planted = i === 120 ? now - 365 * DAY : i === 200 ? now - 730 * DAY : now - age;
    const { art, rows } = ROWS[bed];
    const turn = used.get(bed) ?? 0;
    used.set(bed, turn + 1);
    const [title, host, variety, excerpt] = rows[turn % rows.length];
    const round = Math.floor(turn / rows.length);
    const pictured = i < FIRST.length ? i % 5 !== 2 && i % 7 !== 5 : random() < 0.62;
    const flower = flowerOf({ bed }) ?? (['marigold', 'rose', 'cornflower'] as const)[i % 3];
    // Four in ten old links have been looked at again since
    const tended = i >= FIRST.length && random() < 0.4 ? planted + (now - planted) * random() : planted;
    out.push({
      id: `g${i}`,
      no: 0,
      title: round ? `${title}, ${['part two', 'revisited', 'a reply', 'the long version', 'errata'][(round - 1) % 5]}` : title,
      host,
      url: `https://${host}/${i + 1}`,
      excerpt: pictured ? undefined : (excerpt ?? undefined),
      variety,
      bed: bed || null,
      planted,
      tended,
      dead: i >= 12 && (i === 22 || i % 23 === 12),
      image: pictured ? picture(art[turn % art.length], flower, RATIOS[i % RATIOS.length], i + 1) : undefined,
      ratio: RATIOS[i % RATIOS.length],
    });
  }
  out.sort((a, b) => b.planted - a.planted);
  out.forEach((one, i) => {
    one.no = TOTAL - i;
  });
  return out;
};

/** A link just planted: what someone typed, or what a living bed's rule found. */
export const newcomer = ({ bed, n, at, title }: { bed: string | null; n: number; at: number; title?: string }): Specimen => {
  const { art, rows } = ROWS[bed ?? ''];
  const row = rows[n % rows.length];
  const flower = flowerOf({ bed });
  return {
    id: `n${n}-${at}`,
    no: n,
    title: title ?? row[0],
    host: title ? 'justplanted.example' : row[1],
    url: `https://${title ? 'justplanted.example' : row[1]}/${n}`,
    variety: title ? 'link' : row[2],
    bed,
    planted: at,
    tended: at,
    dead: false,
    image: title || !flower ? undefined : picture(art[n % art.length], flower, 1, n * 3 + 1),
    ratio: 1,
  };
};
