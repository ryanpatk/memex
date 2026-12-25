export type Concept = 'herbarium' | 'living' | 'walk' | 'rings' | 'full';

/** A link's number in the catalogue, as a plate carries it. */
export const plateNo = (no: number) => `HG ${String(no).padStart(4, '0')}`;
const day = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
export const plateDate = (ms: number) => day.format(new Date(ms));
