import { seeded } from './life';
import type { Flower } from './petals';

/*
 * Link previews for the made-up garden: small geometric prints, drawn here as
 * SVG so nothing is fetched and nothing is anyone's picture. They stand in for
 * the photographs and posters real links bring, so they range past flowers:
 * type, plans, dials, cloth, maps.
 */

export type ArtKind = 'phyllo' | 'petals' | 'umbel' | 'rows' | 'stems' | 'letter' | 'plan' | 'weave' | 'hills' | 'dial' | 'contour' | 'vessel' | 'lamp';

/** [pale ground, tint, full, deep] for each flower. */
const INKS: Record<Flower, readonly [string, string, string, string]> = {
  cornflower: ['#e6ecfb', '#a9bff5', '#3f6be8', '#1c2f73'],
  iris: ['#efe8fa', '#cbb1f0', '#8b4fd9', '#3b2069'],
  poppy: ['#fdeae4', '#f8b3a1', '#ea4e30', '#6e2114'],
  marigold: ['#fdf2dc', '#f8d186', '#eda41f', '#6b430a'],
  rose: ['#fce8ef', '#f4b2cb', '#e0508c', '#6d1f42'],
  sage: ['#e8f0e6', '#b4cfb2', '#5f9468', '#24412c'],
};
const PARTNER: Record<Flower, Flower> = { cornflower: 'marigold', iris: 'rose', poppy: 'cornflower', marigold: 'poppy', rose: 'sage', sage: 'iris' };

const W = 640;
const n = (v: number) => Math.round(v * 10) / 10;
const many = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('');

export const picture = (kind: ArtKind, flower: Flower, ratio: number, seed: number): string => {
  const H = Math.round(W * ratio);
  const r = seeded(seed * 131 + 7);
  const [pale, tint, full, deep] = INKS[flower];
  const [pale2, tint2, full2, deep2] = INKS[PARTNER[flower]];
  // About one in four on a deep ground, so a wall of them keeps its depth
  const night = r() < 0.26;
  const ground = night ? deep : pale;
  const soft = night ? full : tint;
  const strong = night ? tint : full;
  const line = night ? pale : deep;
  const cx = W / 2;
  const cy = H / 2;
  /** The square every print keeps its subject in: a compact card crops to it. */
  const size = Math.min(W, H);
  const draw: Record<ArtKind, () => string> = {
    // A seed head: the golden angle, which is also a loudspeaker grille
    phyllo: () =>
      many(230, (i) => {
        const a = i * 2.39996;
        const d = Math.sqrt(i) * size * 0.0295;
        const at = i / 230;
        return `<circle cx="${n(cx + d * Math.cos(a))}" cy="${n(cy + d * Math.sin(a))}" r="${n(size * (0.0045 + 0.0085 * at))}" fill="${at < 0.3 ? (night ? tint2 : full2) : at < 0.72 ? strong : soft}"/>`;
      }),
    // A corolla: two whorls laid over each other like cut film
    petals: () => {
      const count = 5 + Math.floor(r() * 6);
      const long = size * 0.23;
      const wide = Math.min(size * 0.13, (size * 1.05) / count / 1.25);
      const whorl = (fill: string, turn: number, scale: number, opacity: number) =>
        many(count, (i) => `<ellipse cx="${cx}" cy="${n(cy - long * scale)}" rx="${n(wide * scale)}" ry="${n(long * scale * 0.94)}" fill="${fill}" opacity="${opacity}" transform="rotate(${n(turn + (360 / count) * i)} ${cx} ${cy})"/>`);
      return `${whorl(soft, 180 / count, 1, 0.9)}${whorl(strong, 0, 0.86, 0.78)}<circle cx="${cx}" cy="${cy}" r="${n(size * 0.05)}" fill="${night ? tint2 : full2}"/>`;
    },
    // An umbel: ribs from one point to a dome of dots
    umbel: () => {
      const count = 17;
      const foot = H * 0.98;
      const top = H * 0.62;
      const heads = Array.from({ length: count }, (_, i) => {
        const a = Math.PI * (1.02 - (1.04 * i) / (count - 1));
        const d = size * (0.33 + (i % 2) * 0.075);
        return [cx + d * Math.cos(a) * 1.05, top - d * Math.sin(a)] as const;
      });
      return `<path d="M${cx} ${foot}V${n(top)}" stroke="${line}" stroke-width="3"/>${heads.map(([x, y]) => `<path d="M${cx} ${n(top)}L${n(x)} ${n(y)}" stroke="${line}" stroke-width="1.6" opacity=".6"/>`).join('')}${heads.map(([x, y], i) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(size * (i % 2 ? 0.034 : 0.025))}" fill="${i % 3 ? strong : night ? tint2 : full2}"/>`).join('')}`;
    },
    // A nursery bed from above
    rows: () => {
      const cols = 9;
      const step = W / (cols + 1);
      const lines = Math.floor(H / step);
      const top = (H - (lines - 1) * step) / 2;
      const hues = [strong, soft, night ? tint2 : full2, strong, soft];
      return many(lines, (y) => many(cols, (x) => `<circle cx="${n(step * (x + 1))}" cy="${n(top + y * step)}" r="${n(step * (0.2 + 0.2 * r()))}" fill="${hues[(y + (r() < 0.12 ? 2 : 0)) % hues.length]}"/>`));
    },
    // Poppies as half discs on rules
    stems: () =>
      many(7, (i) => {
        const x = (W / 8) * (i + 1);
        const y = H * (0.2 + 0.42 * r());
        const s = W * (0.045 + 0.025 * r());
        const fill = [strong, night ? tint2 : full2, soft][i % 3];
        return `<path d="M${n(x)} ${H}V${n(y)}" stroke="${line}" stroke-width="2.5" opacity=".7"/><path d="M${n(x - s)} ${n(y)}a${n(s)} ${n(s)} 0 0 0 ${n(2 * s)} 0Z" fill="${fill}"/><circle cx="${n(x)}" cy="${n(y - s * 0.42)}" r="${n(s * 0.2)}" fill="${line}"/>`;
      }),
    letter: () => {
      const glyph = 'agRe&Q'[Math.floor(r() * 6)];
      const base = cy + size * 0.2;
      return `<path d="M0 ${n(base)}H${W}M0 ${n(base - size * 0.36)}H${W}" stroke="${line}" stroke-width="2" opacity=".3"/><text x="${cx}" y="${n(base)}" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-size="${n(size * 0.72)}" fill="${strong}">${glyph === '&' ? '&amp;' : glyph}</text>`;
    },
    // A garden plan: plots, a path, a tree or two
    plan: () => {
      const u = size / 12;
      const left = cx - size / 2;
      const top = cy - size / 2;
      const plot = (x: number, y: number, w: number, h: number, fill: string) =>
        `<rect x="${n(left + x * u)}" y="${n(top + y * u)}" width="${n(w * u)}" height="${n(h * u)}" fill="${fill}"/>${many(w * 2 - 1, (i) => `<path d="M${n(left + (x + (i + 1) / 2) * u)} ${n(top + y * u)}v${n(h * u)}" stroke="${ground}" stroke-width="2"/>`)}`;
      const flip = r() < 0.5;
      const at = (x: number, w: number) => (flip ? 12 - x - w : x);
      return `${plot(at(1.5, 4), 1.5, 4, 5, strong)}${plot(at(6.5, 4), 1.5, 4, 2, soft)}${plot(at(6.5, 2), 4.5, 2, 6, night ? tint2 : full2)}${plot(at(1.5, 4), 7.5, 4, 3, soft)}<circle cx="${n(left + (flip ? 2.5 : 9.5) * u)}" cy="${n(top + 5.6 * u)}" r="${n(u)}" fill="none" stroke="${line}" stroke-width="2.5"/><circle cx="${n(left + (flip ? 2.5 : 9.5) * u)}" cy="${n(top + 5.6 * u)}" r="${n(u * 0.22)}" fill="${line}"/>`;
    },
    weave: () => {
      const s = W / 10;
      const lines = Math.ceil(H / s);
      const warp = [strong, strong, soft, night ? tint2 : full2, soft];
      return many(lines, (y) => many(10, (x) => `<rect x="${n(x * s + 3)}" y="${n(y * s + 3)}" width="${n(s - 6)}" height="${n(s - 6)}" rx="3" fill="${(x + y) % 2 ? warp[x % 5] : warp[(y + 2) % 5]}" opacity="${(x + y) % 2 ? 1 : 0.55}"/>`));
    },
    hills: () => `<circle cx="${n(W * (0.3 + r() * 0.4))}" cy="${n(H * 0.34)}" r="${n(size * 0.15)}" fill="${night ? tint2 : full2}"/><path d="M0 ${n(H * 0.62)}Q${n(W * 0.28)} ${n(H * 0.4)} ${n(W * 0.58)} ${n(H * 0.6)}T${W} ${n(H * 0.54)}V${H}H0Z" fill="${soft}"/><path d="M0 ${n(H * 0.8)}Q${n(W * 0.42)} ${n(H * 0.56)} ${W} ${n(H * 0.76)}V${H}H0Z" fill="${strong}"/><path d="M0 ${n(H * 0.92)}Q${n(W * 0.6)} ${n(H * 0.78)} ${W} ${n(H * 0.95)}V${H}H0Z" fill="${night ? deep2 : deep}"/>`,
    dial: () => {
      const R = size * 0.29;
      const at = -130 + r() * 200;
      return `${many(41, (i) => `<path d="M${cx} ${n(cy - R * 1.22)}v${n(i % 5 ? R * 0.09 : R * 0.18)}" stroke="${line}" stroke-width="${i % 5 ? 2 : 3.5}" opacity="${i % 5 ? 0.5 : 1}" transform="rotate(${-135 + i * 6.75} ${cx} ${cy})"/>`)}<circle cx="${cx}" cy="${cy}" r="${n(R)}" fill="${strong}"/><circle cx="${cx}" cy="${cy}" r="${n(R * 0.8)}" fill="none" stroke="${ground}" stroke-width="2" opacity=".5"/><path d="M${cx} ${n(cy - R * 0.92)}v${n(R * 0.42)}" stroke="${ground}" stroke-width="7" stroke-linecap="round" transform="rotate(${n(at)} ${cx} ${cy})"/>`;
    },
    contour: () => {
      const px = W * (0.35 + r() * 0.3);
      const py = H * (0.38 + r() * 0.24);
      return many(11, (i) => {
        const d = size * 0.075 * (11 - i);
        return `<ellipse cx="${n(px + i * 5)}" cy="${n(py - i * 3)}" rx="${n(d * 1.18)}" ry="${n(d * 0.86)}" fill="${i === 10 ? strong : 'none'}" stroke="${i % 4 === 2 ? strong : soft}" stroke-width="${i % 4 === 2 ? 4 : 2.2}" transform="rotate(-24 ${n(px)} ${n(py)})"/>`;
      });
    },
    vessel: () => {
      const b = cy + size * 0.33;
      const w = size * (0.15 + 0.06 * r());
      const neck = size * 0.045;
      const t = cy - size * 0.08;
      const h = b - t;
      const side = (s: 1 | -1) => [`${n(cx + s * neck)} ${n(t + h * 0.3)} ${n(cx + s * w)} ${n(t + h * 0.26)} ${n(cx + s * w)} ${n(t + h * 0.62)}`, `${n(cx + s * w)} ${n(t + h * 0.86)} ${n(cx + s * w * 0.7)} ${n(b)} ${n(cx + s * w * 0.5)} ${n(b)}`];
      const [down, foot] = side(-1);
      const back = `C${n(cx + w * 0.7)} ${n(b)} ${n(cx + w)} ${n(t + h * 0.86)} ${n(cx + w)} ${n(t + h * 0.62)}C${n(cx + w)} ${n(t + h * 0.26)} ${n(cx + neck)} ${n(t + h * 0.3)} ${n(cx + neck)} ${n(t)}Z`;
      const stem = (dx: number, dy: number, s: number, fill: string) =>
        `<path d="M${cx} ${n(t)}Q${n(cx + dx * 0.2)} ${n(t - dy * 0.6)} ${n(cx + dx)} ${n(t - dy)}" fill="none" stroke="${line}" stroke-width="3"/><circle cx="${n(cx + dx)}" cy="${n(t - dy)}" r="${n(s)}" fill="${fill}"/>`;
      return `<rect y="${n(b)}" width="${W}" height="${n(H - b)}" fill="${soft}"/>${stem(-size * 0.13, size * 0.2, size * 0.036, night ? pale2 : tint2)}${stem(size * 0.02, size * 0.29, size * 0.055, night ? tint2 : full2)}${stem(size * 0.15, size * 0.17, size * 0.043, night ? tint2 : full2)}<path d="M${n(cx - neck)} ${n(t)}C${down}C${foot}H${n(cx + w * 0.5)}${back}" fill="${strong}"/>`;
    },
    lamp: () => {
      const w = size * 0.23;
      const y = H * 0.36;
      return `<path d="M${n(cx - w)} ${n(y)}L0 ${H}H${W}L${n(cx + w)} ${n(y)}Z" fill="${night ? strong : tint2}" opacity="${night ? 0.28 : 0.45}"/><path d="M${cx} 0V${n(y - w)}" stroke="${line}" stroke-width="3"/><path d="M${n(cx - w)} ${n(y)}a${n(w)} ${n(w)} 0 0 1 ${n(2 * w)} 0Z" fill="${strong}"/><circle cx="${cx}" cy="${n(y + 4)}" r="${n(w * 0.26)}" fill="${night ? tint2 : full2}"/>`;
    },
  };
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${ground}"/>${draw[kind]()}</svg>`)}`;
};
