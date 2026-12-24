/** Opens Go to (⌘K, GoToPalette) from a button: the top bar's search key. */
export const GO_TO_OPEN_EVENT = 'memex:goto-open';

export const openGoTo = () => window.dispatchEvent(new CustomEvent(GO_TO_OPEN_EVENT));
