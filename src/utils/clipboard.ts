/** Whether a button can read the clipboard (a phone asks “Paste” once, over the button). */
export const canReadClipboard = (): boolean => typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

/** The clipboard's text; null when there's none, or the phone's “Paste” was waved away. Call it straight from a press. */
export const readClipboard = async (): Promise<string | null> => {
  try {
    return (await navigator.clipboard.readText()).trim() || null;
  } catch {
    return null;
  }
};
