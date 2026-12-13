// Small, self-contained editorial illustrations for the invented bookmarks.
// Explicit viewBoxes let the lab reserve every natural ratio before decoding.
const print = (width: number, height: number, paper: string, art: string) => ({
  ratio: width / height,
  image:
    'data:image/svg+xml,' +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="${paper}"/>${art}</svg>`),
});
const repeat = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join('');

export const shelf = print(
  640,
  480,
  '#f2e8d5',
  `
  <defs>
    <linearGradient id="oak"><stop stop-color="#c2854d"/><stop offset="1" stop-color="#a05626"/></linearGradient>
    <linearGradient id="light" x2="1" y2=".3"><stop stop-color="#fffcdd" stop-opacity=".55"/><stop offset="1" stop-color="#8b5828" stop-opacity=".09"/></linearGradient>
  </defs>
  ${repeat(80, (i) => `<rect x="${(i % 10) * 65}" y="${Math.floor(i / 10) * 65 - 21}" width="62" height="62" rx="3" fill="${['#b9c2a8', '#ccd0b4', '#e1debe', '#d1cfac', '#bac2a5', '#c6ccb3', '#d9d8b8'][(i * 3) % 7]}"/>`)}
  <path fill="#585335" opacity=".22" d="M0 0H640V480H535L130 0M0 310H640V412H70Z"/>
  <path fill="url(#light)" d="M0 0H640V480H0Z"/>
  <path fill="#845028" d="M0 298H640V332H0Z"/><path fill="url(#oak)" d="M0 298H640V320H0Z"/>
  <path fill="#234338" d="M137 104H204V153Q207 175 231 195Q268 232 221 298H117Q71 228 110 192Q138 167 137 153Z"/>
  <path fill="#122c26" d="M160 104H204V153Q207 175 231 195Q268 232 221 298H173Q216 218 177 180Z"/>
  <g stroke="#334831" stroke-width="4" fill="none"><path d="M173 128Q168 76 99 26M174 114Q186 32 281 -3"/></g>
  <g fill="#55672d"><path d="M143 64Q68 78 39 35Q105 24 143 64M181 84Q211 31 284 63Q240 89 181 84M215 33Q171 24 160 -21Q214 -8 215 33"/></g>
  ${repeat(3, (i) => `<path d="M275 ${246 - i * 33}h122q-6 35-32 52h-58q-28-16-32-52" fill="#fff3d7" stroke="#c4a780" stroke-width="3"/>`)}
  <path d="M449 158h90v140h-90z" fill="#e85521"/><path d="M449 158h25v140h-25z" fill="#ff7836"/>
  <path d="M536 177q71 3 1 83M445 183l-24-20 25 67" fill="none" stroke="#cb421b" stroke-width="13"/>
  <path d="M445 156h98v10h-98zM484 136h20v22h-20z" fill="#492e23"/>
  <path fill="#ad6632" d="M0 0H640V15H0Z"/><circle cx="455" cy="458" r="44" fill="#de551e"/><circle cx="520" cy="472" r="41" fill="#ffad24"/>
  <path fill="#fff2de" d="M363 450H599L578 492H390Z"/>`,
);

export const poster = print(
  460,
  580,
  '#f4f1db',
  `
  <path fill="#163bdd" d="M0 0H460V170H0Z"/>
  <g font-family="Helvetica,Arial,sans-serif" font-weight="bold" letter-spacing="-6">
    <text x="19" y="151" font-size="87" fill="#f5f1df">Typografik</text>
    <text x="20" y="566" font-size="50">Zürich 1968</text>
  </g>
  ${repeat(6, (i) => `<circle cx="${64 + i * 67}" cy="${390 - i * 24}" r="85" fill="${['#f24b25', '#15212a', '#f9b919'][i % 3]}" style="mix-blend-mode:multiply"/>`)}`,
);

export const hills = print(
  600,
  400,
  '#ffd0ae',
  `
  <circle cx="377" cy="153" r="85" fill="#ff5136"/>
  <path fill="#ad6162" d="M0 92L220 230 510 126 600 176V400H0"/>
  <path fill="#583956" d="M0 289Q213 151 368 222T600 211V400H0"/>
  <path fill="#21263d" d="M0 163Q277 340 600 255V400H0"/>
  <g fill="#262039"><path d="M207 272V25h5v247"/>
  ${repeat(4, (i) => `<path d="M210 ${64 + i * 40}l${55 + i * 10} 28h-${110 + i * 20}Z"/><rect x="${185 - i * 6}" y="${90 + i * 40}" width="${50 + i * 12}" height="21"/>`)}</g>
  <path fill="#c73e28" d="M0 272Q153 213 250 400H0M412 400Q520 254 600 301V400"/>`,
);

export const cups = print(
  500,
  420,
  '#94cabb',
  `
  <path fill="#42816e" d="M0 210H500V420H0Z"/><path fill="#254f48" d="M0 340L332 221 500 293 201 411Z"/>
  ${repeat(
    3,
    (i) => `<g transform="translate(${42 + 120 * i} ${63 + 36 * i})">
    <path d="M0 35h165l-23 160q-55 37-119 0Z" fill="${['#f7e8ce', '#335651', '#c4e7cf'][i]}"/>
    <ellipse cx="82.5" cy="35" rx="82.5" ry="29" fill="#f6efd5"/><ellipse cx="82.5" cy="35" rx="74" ry="23" fill="#283b38"/>
    <path d="M13 53Q43 65 67 62L77 210 27 196Z" fill="white" opacity=".18"/></g>`,
  )}`,
);

export const arches = print(
  460,
  550,
  '#e5b296',
  `
  <path fill="#b46c53" d="M65 550V195a165 165 0 0 1 330 0v355"/>
  <path fill="#703f38" d="M130 550V222a131 131 0 0 1 262 0v328"/>
  <path fill="#93bec7" d="M205 550V260a92 92 0 0 1 184 0v290"/>
  <path fill="#345448" d="M205 390L389 282V550H205"/>
  <path fill="#f8ce9f" d="M0 550L306 399H460V550"/><path fill="#dc956e" d="M0 550L244 399H339L176 550"/>`,
);

export const brass = print(
  520,
  360,
  '#203450',
  `
  <defs><linearGradient id="b" x2="0" y2="1"><stop stop-color="#bd7937"/><stop offset=".3" stop-color="#ffe3a0"/><stop offset="1" stop-color="#9d5819"/></linearGradient></defs>
  <g transform="rotate(-25 260 180)">${repeat(3, (i) => `<g transform="translate(${50 + i * 44} ${59 + i * 92})"><path stroke="#091928" stroke-width="32" d="M-12 28h330"/><rect width="335" height="31" rx="14" fill="url(#b)"/><circle cx="317" cy="15" r="15" fill="#ffe7af"/></g>`)}</g>`,
);

export const stone = print(
  500,
  410,
  '#e4ddd0',
  `
  ${repeat(160, (i) => `<path transform="translate(${(i * 71) % 500} ${(i * i * 37) % 410}) rotate(${i * 103}) scale(${0.3 + (i % 8) / 9})" d="M0 0l31 -5 7 17 -17 13 -17 -8Z" fill="${['#274880', '#cb6952', '#959480', '#fdfbf9', '#383535', '#eeac72'][i % 6]}"/>`)}
  <path stroke="#a87928" stroke-width="7" d="M18 0L480 410M298 0L0 367"/>`,
);

export const joinery = print(
  600,
  410,
  '#ffb52e',
  `
  <g transform="translate(300 195) rotate(30)">
  ${repeat(8, (i) => `<g transform="translate(-325 ${i * 56 - 212})"><path fill="#833624" d="M0 0h650v26H0Z"/><path fill="#d95e28" d="M0 0h650v9H0Z"/></g>`)}
  <path fill="#442728" d="M265 -400h88v800h-88z"/><path fill="#ef8341" d="M265 -400h54v800h-54z"/>
  ${repeat(8, (i) => `<path fill="#7b3a26" d="M284 ${i * 56 - 210}h15v18h-15z"/>`)}
  </g>`,
);
