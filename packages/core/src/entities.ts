/**
 * HTML character references → plain text.
 *
 * Handles decimal numeric (`&#39;`), hex numeric (`&#x27;`, `&#X27;`), common
 * HTML5 named references (`&amp;`, `&quot;`, `&hellip;`, `&ndash;`, …), and at
 * most one level of double encoding (`&amp;#x27;` → `'`, `&amp;amp;` → `&`).
 * Invalid code points become U+FFFD (``). Output is plain text only and must
 * never be inserted into `innerHTML` / `dangerouslySetInnerHTML`.
 */
const NAMED: Record<string, string> = {
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'", nbsp: '\u00a0',
  hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  sbquo: '‚', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  bull: '•', middot: '·', copy: '©', COPY: '©', reg: '®', REG: '®', trade: '™', TRADE: '™',
  deg: '°', para: '¶', sect: '§',
  times: '×', divide: '÷', plusmn: '±', minus: '−', frac12: '½', frac14: '¼', frac34: '¾',
  euro: '€', pound: '£', yen: '¥', cent: '¢', curren: '¤', micro: 'µ',
  iexcl: '¡', iquest: '¿', ordf: 'ª', ordm: 'º', sup1: '¹', sup2: '²', sup3: '³', not: '¬', shy: '\u00ad', macr: '¯', acute: '´', cedil: '¸', uml: '¨', brvbar: '¦',
  sol: '/', bsol: '\\', num: '#', percnt: '%', commat: '@', colon: ':', semi: ';', equals: '=', plus: '+', ast: '*',
  lpar: '(', rpar: ')', lsqb: '[', rsqb: ']', lcub: '{', rcub: '}', lowbar: '_', verbar: '|', grave: '`',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔', prime: '′', Prime: '″', infin: '∞', ne: '≠', le: '≤', ge: '≥', asymp: '≈', dagger: '†', Dagger: '‡', permil: '‰', loz: '◊', hearts: '♥',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å', AElig: 'Æ', Ccedil: 'Ç',
  Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë', Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï',
  ETH: 'Ð', Ntilde: 'Ñ', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö', Oslash: 'Ø',
  Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü', Yacute: 'Ý', THORN: 'Þ', szlig: 'ß',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ', ccedil: 'ç',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  eth: 'ð', ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', thorn: 'þ', yuml: 'ÿ',
  OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', circ: 'ˆ', tilde: '˜',
};

/** HTML5 Windows-1252 mapping for C1 numeric references (e.g. `&#150;` → en dash). */
const C1: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
  0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
  0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

const REPLACEMENT = '\ufffd';

const fromCodePoint = (code: number): string => {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return REPLACEMENT;
  if (code >= 0xd800 && code <= 0xdfff) return REPLACEMENT;
  const mapped = C1[code] ?? code;
  return String.fromCodePoint(mapped);
};

const REFERENCE = /&(?:#([0-9]{1,8})|#[xX]([0-9a-fA-F]{1,8})|([A-Za-z][A-Za-z0-9]{1,10}));/g;

const decodeOnce = (value: string): string =>
  value.replace(REFERENCE, (whole, decimal?: string, hex?: string, name?: string) => {
    if (decimal !== undefined) return fromCodePoint(Number.parseInt(decimal, 10));
    if (hex !== undefined) return fromCodePoint(Number.parseInt(hex, 16));
    return name !== undefined && Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : whole;
  });

/**
 * Decode HTML character references into plain text, unwinding at most one
 * level of double encoding (e.g. `&amp;#x27;` → `'`, `&amp;quot;` → `"`).
 */
export function decodeHtmlEntities(value: string): string {
  if (!value || value.indexOf('&') === -1) return value;
  const once = decodeOnce(value);
  if (once === value || once.indexOf('&') === -1) return once;
  return decodeOnce(once);
}
