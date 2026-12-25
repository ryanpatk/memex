package decks

import (
	"regexp"
	"strconv"
	"strings"
)

// Port of packages/core/src/entities.ts: HTML character references → plain
// text, at most one level of double encoding unwound.

var namedEntities = map[string]string{
	"amp": "&", "AMP": "&", "lt": "<", "LT": "<", "gt": ">", "GT": ">", "quot": `"`, "QUOT": `"`, "apos": "'", "nbsp": "\u00a0",
	"hellip": "…", "mdash": "—", "ndash": "–", "rsquo": "’", "lsquo": "‘", "ldquo": "“", "rdquo": "”",
	"sbquo": "‚", "bdquo": "„", "laquo": "«", "raquo": "»", "lsaquo": "‹", "rsaquo": "›",
	"bull": "•", "middot": "·", "copy": "©", "COPY": "©", "reg": "®", "REG": "®", "trade": "™", "TRADE": "™",
	"deg": "°", "para": "¶", "sect": "§",
	"times": "×", "divide": "÷", "plusmn": "±", "minus": "−", "frac12": "½", "frac14": "¼", "frac34": "¾",
	"euro": "€", "pound": "£", "yen": "¥", "cent": "¢", "curren": "¤", "micro": "µ",
	"iexcl": "¡", "iquest": "¿", "ordf": "ª", "ordm": "º", "sup1": "¹", "sup2": "²", "sup3": "³", "not": "¬", "shy": "\u00ad", "macr": "¯", "acute": "´", "cedil": "¸", "uml": "¨", "brvbar": "¦",
	"sol": "/", "bsol": `\`, "num": "#", "percnt": "%", "commat": "@", "colon": ":", "semi": ";", "equals": "=", "plus": "+", "ast": "*",
	"lpar": "(", "rpar": ")", "lsqb": "[", "rsqb": "]", "lcub": "{", "rcub": "}", "lowbar": "_", "verbar": "|", "grave": "`",
	"ensp": "\u2002", "emsp": "\u2003", "thinsp": "\u2009", "zwnj": "\u200c", "zwj": "\u200d", "lrm": "\u200e", "rlm": "\u200f",
	"larr": "←", "rarr": "→", "uarr": "↑", "darr": "↓", "harr": "↔", "prime": "′", "Prime": "″", "infin": "∞", "ne": "≠", "le": "≤", "ge": "≥", "asymp": "≈", "dagger": "†", "Dagger": "‡", "permil": "‰", "loz": "◊", "hearts": "♥",
	"Agrave": "À", "Aacute": "Á", "Acirc": "Â", "Atilde": "Ã", "Auml": "Ä", "Aring": "Å", "AElig": "Æ", "Ccedil": "Ç",
	"Egrave": "È", "Eacute": "É", "Ecirc": "Ê", "Euml": "Ë", "Igrave": "Ì", "Iacute": "Í", "Icirc": "Î", "Iuml": "Ï",
	"ETH": "Ð", "Ntilde": "Ñ", "Ograve": "Ò", "Oacute": "Ó", "Ocirc": "Ô", "Otilde": "Õ", "Ouml": "Ö", "Oslash": "Ø",
	"Ugrave": "Ù", "Uacute": "Ú", "Ucirc": "Û", "Uuml": "Ü", "Yacute": "Ý", "THORN": "Þ", "szlig": "ß",
	"agrave": "à", "aacute": "á", "acirc": "â", "atilde": "ã", "auml": "ä", "aring": "å", "aelig": "æ", "ccedil": "ç",
	"egrave": "è", "eacute": "é", "ecirc": "ê", "euml": "ë", "igrave": "ì", "iacute": "í", "icirc": "î", "iuml": "ï",
	"eth": "ð", "ntilde": "ñ", "ograve": "ò", "oacute": "ó", "ocirc": "ô", "otilde": "õ", "ouml": "ö", "oslash": "ø",
	"ugrave": "ù", "uacute": "ú", "ucirc": "û", "uuml": "ü", "yacute": "ý", "thorn": "þ", "yuml": "ÿ",
	"OElig": "Œ", "oelig": "œ", "Scaron": "Š", "scaron": "š", "Yuml": "Ÿ", "fnof": "ƒ", "circ": "ˆ", "tilde": "˜",
}

var c1Map = map[int64]rune{
	0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
	0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
	0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
	0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
}

var entityRef = regexp.MustCompile(`&(?:#([0-9]{1,8})|#[xX]([0-9a-fA-F]{1,8})|([A-Za-z][A-Za-z0-9]{1,10}));`)

func entityCodePoint(code int64) string {
	if code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) {
		return "\ufffd"
	}
	if mapped, ok := c1Map[code]; ok {
		return string(mapped)
	}
	return string(rune(code))
}

func decodeEntitiesOnce(value string) string {
	return entityRef.ReplaceAllStringFunc(value, func(whole string) string {
		m := entityRef.FindStringSubmatch(whole)
		switch {
		case m[1] != "":
			n, _ := strconv.ParseInt(m[1], 10, 64)
			return entityCodePoint(n)
		case m[2] != "":
			n, _ := strconv.ParseInt(m[2], 16, 64)
			return entityCodePoint(n)
		default:
			if s, ok := namedEntities[m[3]]; ok {
				return s
			}
			return whole
		}
	})
}

// decodeHTMLEntities is decodeHtmlEntities (copied from internal/capture): plain text only, never HTML.
func decodeHTMLEntities(value string) string {
	if value == "" || !strings.Contains(value, "&") {
		return value
	}
	once := decodeEntitiesOnce(value)
	if once == value || !strings.Contains(once, "&") {
		return once
	}
	return decodeEntitiesOnce(once)
}
