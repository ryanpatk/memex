/** Set by linkSaves.ts: a link reached the server, so its title and picture can be stored. (A seam, so changes.ts needn't import it.) */
export const onLinkSaved: { run: (id: string) => void } = { run: () => {} };
