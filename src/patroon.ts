// De getekende patronen onder omslagen en paginakoppen. Zelfde naam, zelfde tekening: niets is willekeurig en er komt geen beeld van het
// instituut of uit een document aan te pas. Een laag is één pad, zodat een lijst met twintig omslagen licht blijft.
import type { Gebied } from '../shared/gebied.ts';

export interface Laag { d: string; vul?: string; lijn?: string; dik?: number; o: number }
export interface Tekening { b: number; h: number; van: string; naar: string; licht: string; hoek: number; lagen: Laag[] }

/** Donker, licht en de kleur van de tekening zelf. Witte tekst op `van` haalt overal 7 of meer. */
export const VERF: Record<Gebied, readonly [string, string, string]> = {
  zee: ['#0a4a72', '#1791b4', '#c3f0ff'], lucht: ['#27399c', '#5a8df0', '#dce7ff'], ruimte: ['#0c1130', '#34408a', '#ffe6a8'], energie: ['#93350a', '#ee8a2c', '#ffeccb'], materiaal: ['#57432f', '#b48a5c', '#fdf0dd'],
  digitaal: ['#3b1c78', '#8a62ee', '#eadfff'], milieu: ['#1c4c33', '#5aa05c', '#e4f8d2'], mens: ['#841f3f', '#de627d', '#ffe1e7'], defensie: ['#393f26', '#868b50', '#f3f1d3'], overig: ['#36424f', '#8494a5', '#eff4f9'],
};
export function hash(t: string): number { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; }
export function toeval(zaad: number): () => number { let a = zaad || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const n = (x: number) => (Math.round(x * 10) / 10).toString(), P = Math.PI * 2;
const rond = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0z`;
/** Een vloeiende lijn door de punten (Catmull-Rom). */
export function vloei(p: readonly (readonly [number, number])[], dicht = false): string {
  const l = p.length, g = (i: number) => (dicht ? p[(i + l) % l] : p[Math.max(0, Math.min(l - 1, i))]);
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < (dicht ? l : l - 1); i++) { const [a, b, c, e] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`; }
  return dicht ? `${d}z` : d;
}

type Maker = (b: number, h: number, r: () => number, licht: string) => Laag[];
const MAAK: Record<Gebied, Maker> = {
  // Vier beelden, want het grootste vakgebied: golven, een schroef, een kielzog en golven van boven.
  zee: (b, h, r, k) => {
    const soort = Math.floor(r() * 4), f = r() * P;
    if (soort === 1) { const cx = b * (0.32 + r() * 0.36), cy = h * (0.4 + r() * 0.2), R = Math.min(b, h) * (0.4 + r() * 0.12), m = 4 + Math.floor(r() * 3); let d = '', c = ''; for (let i = 0; i < m; i++) { const t = f + (i / m) * P, q = (s: number, u: number) => [cx + Math.cos(t + s) * R * u, cy + Math.sin(t + s) * R * u] as [number, number]; d += vloei([q(0, 0.16), q(-0.24, 0.5), q(-0.1, 0.92), q(0.36, 1), q(0.66, 0.74), q(0.62, 0.36), q(0.7, 0.16)], true); } for (let i = 1; i < 9; i++) c += rond(cx, cy, R * (0.95 + i * 0.24)); return [{ d: c, lijn: k, dik: 1, o: 0.3 }, { d, vul: k, o: 0.42 }, { d: rond(cx, cy, R * 0.2), vul: k, o: 0.95 }]; }
    if (soort === 2) { const cx = b * (0.3 + r() * 0.4), cy = h * 0.2, w = 0.34, m = Math.ceil((h * 1.3) / 11); let d = ''; for (let i = 1; i < m; i++) { const l = i * 11, s = l * w + 5; d += `M${n(cx - s * 1.5)} ${n(cy + l * 1.2)}Q${n(cx - s * 0.6)} ${n(cy + l * 0.94)} ${n(cx)} ${n(cy + l)}Q${n(cx + s * 0.6)} ${n(cy + l * 0.94)} ${n(cx + s * 1.5)} ${n(cy + l * 1.2)}`; } return [{ d, lijn: k, dik: 1.5, o: 0.5 }, { d: `M${n(cx)} ${n(cy - 24)}C${n(cx + 9)} ${n(cy - 12)} ${n(cx + 8)} ${n(cy + 6)} ${n(cx + 6)} ${n(cy + 14)}H${n(cx - 6)}C${n(cx - 8)} ${n(cy + 6)} ${n(cx - 9)} ${n(cy - 12)} ${n(cx)} ${n(cy - 24)}z`, vul: k, o: 0.96 }]; }
    if (soort === 3) { let d = ''; for (let y = -12; y < h + 14; y += 8.5) { const p: [number, number][] = []; for (let x = -10; x <= b + 14; x += 12) p.push([x, y + Math.sin(x * 0.045 + f + y * 0.05) * 6 + Math.sin(x * 0.02 - y * 0.03) * 7]); d += vloei(p); } return [{ d, lijn: k, dik: 2.2, o: 0.42 }, { d: rond(b * (0.25 + r() * 0.5), h * (0.3 + r() * 0.4), 12 + r() * 8), vul: k, o: 0.92 }]; }
    const top = h * (0.3 + r() * 0.24), m = 7, golf = 70 + r() * 60;
    return [{ d: rond(b * (0.2 + r() * 0.6), h * (0.14 + r() * 0.1), 9 + r() * 11), vul: k, o: 0.9 }, ...Array.from({ length: m }, (_, i) => { const y = top + (i * (h - top)) / m, a = 3 + i * 1.5, p: [number, number][] = []; for (let x = -10; x <= b + 14; x += 12) p.push([x, y + Math.sin((x / (golf + i * 14)) * P + f + i * 1.15) * a]); return { d: `${vloei(p)}L${n(b + 14)} ${h + 4}L-10 ${h + 4}z`, vul: i % 2 ? '#ffffff' : k, o: 0.1 + i * 0.022 }; })];
  },
  // Lucht om een vleugelprofiel, of routes tussen luchthavens.
  lucht: (b, h, r, k) => {
    if (r() < 0.42) { const m = Math.round((b * h) / 1900) + 4, p: [number, number][] = Array.from({ length: m }, () => [b * (0.06 + r() * 0.88), h * (0.1 + r() * 0.82)]); let d = '', c = '', g = ''; for (let i = 0; i < m; i++) for (const q of [1, 3]) { const u = p[i], v = p[(i * q + q) % m], l = Math.hypot(v[0] - u[0], v[1] - u[1]); if (l > 12) d += `M${n(u[0])} ${n(u[1])}Q${n((u[0] + v[0]) / 2)} ${n((u[1] + v[1]) / 2 - l * 0.34)} ${n(v[0])} ${n(v[1])}`; } p.forEach(([x, y], i) => { c += rond(x, y, i % 4 === 0 ? 3.6 : 1.9); if (i % 4 === 0) g += rond(x, y, 8); }); return [{ d, lijn: k, dik: 1.1, o: 0.5 }, { d: g, vul: k, o: 0.24 }, { d: c, vul: k, o: 0.96 }]; }
    const cx = b * (b > h * 1.5 ? 0.72 : 0.5), cy = h * (0.42 + r() * 0.16), l = Math.min(b, h * 0.75) * 0.32, helling = 0.08 + r() * 0.3, lijnen = Math.round(h / 9.5); let d = '';
    for (let i = 0; i < lijnen; i++) { const y0 = (i + 0.5) * (h / lijnen), v = y0 - cy, p: [number, number][] = []; for (let x = -8; x <= b + 12; x += 10) { const t = (x - cx) / l, bult = Math.exp(-t * t * 0.75), duw = (v < 0 ? -1 : 0.62) * 17 * bult * Math.exp(-Math.abs(v) / 26); p.push([x, y0 + duw + Math.tanh((x - cx) / (l * 1.6)) * l * helling * Math.exp(-Math.abs(v) / 60)]); } d += vloei(p); }
    const vleugel: [number, number][] = [[-1, 0], [-0.86, -0.17], [-0.45, -0.25], [0.1, -0.18], [0.62, -0.06], [1, 0.02], [0.5, 0.03], [-0.1, 0.07], [-0.7, 0.08]], c = Math.cos(helling), s = Math.sin(helling);
    return [{ d, lijn: k, dik: 1.1, o: 0.5 }, { d: vloei(vleugel.map(([x, y]) => [cx + (x * c - y * s) * l, cy + (x * s + y * c) * l] as [number, number]), true), vul: k, o: 0.95 }];
  },
  // Banen om een planeet, met sterren.
  ruimte: (b, h, r, k) => { const cx = b * (0.24 + r() * 0.5), cy = h * (0.52 + r() * 0.24), R = Math.min(b, h) * (0.17 + r() * 0.08), sch = -0.35 - r() * 0.5; let ster = '', baan = '', maan = '';
    for (let i = 0; i < (b * h) / 420; i++) ster += rond(r() * b, r() * h, 0.4 + r() * 0.75);
    for (let i = 0; i < 4; i++) { const a = R * (1.6 + i * 0.72), e = a * 0.36, p: [number, number][] = Array.from({ length: 16 }, (_, j) => { const t = (j / 16) * P, x = Math.cos(t) * a, y = Math.sin(t) * e; return [cx + x * Math.cos(sch) - y * Math.sin(sch), cy + x * Math.sin(sch) + y * Math.cos(sch)]; }); baan += vloei(p, true); const q = p[Math.floor(r() * 16)]; maan += rond(q[0], q[1], 1.5 + r() * 1.9); }
    return [{ d: ster, vul: '#ffffff', o: 0.6 }, { d: baan, lijn: k, dik: 0.9, o: 0.5 }, { d: rond(cx, cy, R), vul: k, o: 0.95 }, { d: maan, vul: k, o: 1 }]; },
  // Stralen uit één punt.
  energie: (b, h, r, k) => { const cx = b * (0.2 + r() * 0.6), cy = h * (0.34 + r() * 0.3), m = 22 + Math.floor(r() * 5) * 2, f = r(), R = b + h; let a = '', c = '';
    for (let i = 0; i < m; i++) { const t = ((i + f) / m) * P, u = ((i + f + 0.46) / m) * P; a += `M${n(cx)} ${n(cy)}L${n(cx + Math.cos(t) * R)} ${n(cy + Math.sin(t) * R)}L${n(cx + Math.cos(u) * R)} ${n(cy + Math.sin(u) * R)}z`; }
    for (let i = 1; i < 5; i++) c += rond(cx, cy, 13 + i * i * 4.4);
    return [{ d: a, vul: k, o: 0.17 }, { d: c, lijn: k, dik: 1, o: 0.34 }, { d: rond(cx, cy, 13), vul: k, o: 0.96 }]; },
  // Een honingraat, zoals de kern van een licht paneel.
  materiaal: (b, h, r, k) => { const s = 11 + r() * 5, dx = s * Math.sqrt(3), dy = s * 1.5, draai = r() * 4, fx = r() * P, fy = r() * P; let lijn = '', vol = '', half = ''; const zes = (x: number, y: number, q: number) => `M${Array.from({ length: 6 }, (_, i) => { const t = (i / 6) * P + P / 12; return `${n(x + Math.cos(t) * q)} ${n(y + Math.sin(t) * q)}`; }).join('L')}z`;
    for (let j = -1; j * dy < h + s * 2; j++) for (let i = -1; i * dx < b + dx; i++) { const x = i * dx + (j % 2 ? dx / 2 : 0) + draai, y = j * dy, v = Math.sin(x * 0.034 + fx) + Math.cos(y * 0.04 + fy); if (v > 1.05) vol += zes(x, y, s * 0.86); else if (v > 0.2) half += zes(x, y, s * 0.86); else lijn += zes(x, y, s * 0.86); }
    return [{ d: lijn, lijn: k, dik: 1.1, o: 0.38 }, { d: half, vul: k, o: 0.3 }, { d: vol, vul: k, o: 0.86 }]; },
  // Een raster van stippen waar een golf doorheen loopt.
  digitaal: (b, h, r, k) => { const s = 8.6, fx = r() * P, fy = r() * P, u = 0.045 + r() * 0.03; let a = '', c = ''; for (let x = s / 2; x < b; x += s) for (let y = s / 2; y < h; y += s) { const v = (Math.sin(x * u + fx) + Math.cos(y * u * 1.2 + fy) + Math.sin((x + y) * u * 0.7)) / 3, g = 0.5 + (v + 1) * 1.7; if (g > 3) c += rond(x, y, g); else a += rond(x, y, g); } return [{ d: a, vul: k, o: 0.46 }, { d: c, vul: k, o: 0.92 }]; },
  // Hoogtelijnen.
  milieu: (b, h, r, k) => { const cx = b * (0.25 + r() * 0.5), cy = h * (0.35 + r() * 0.35), f = [r() * P, r() * P, r() * P], m = Math.round((b + h) / 17); let d = '', kern = ''; for (let i = 1; i <= m; i++) { const p: [number, number][] = Array.from({ length: 18 }, (_, j) => { const t = (j / 18) * P, R = i * 10.5 * (1 + 0.2 * Math.sin(2 * t + f[0]) + 0.12 * Math.sin(3 * t + f[1]) + 0.05 * Math.sin(5 * t + f[2] + i * 0.2)); return [cx + Math.cos(t) * R, cy + Math.sin(t) * R * 0.86]; }); if (i < 3) kern += vloei(p, true); d += vloei(p, true); } return [{ d: kern, vul: k, o: 0.36 }, { d, lijn: k, dik: 1.15, o: 0.58 }]; },
  // Kringen die elkaar overlappen.
  mens: (b, h, r, k) => { const breed = b > h * 1.5, m = breed ? 9 : 3 + Math.floor(r() * 2), l: Laag[] = [], R = Math.min(b, h); for (let i = 0; i < m; i++) { const t = (i / m) * P + r(), x = breed ? b * (0.36 + i * 0.072) : b / 2 + Math.cos(t) * R * 0.25, y = h * 0.48 + Math.sin(t) * R * 0.27, s = R * (0.25 + r() * 0.13); l.push({ d: rond(x, y, s), vul: i % 2 ? '#ffffff' : k, o: 0.3 }, { d: rond(x, y, s * 0.34), vul: k, o: 0.82 }); } return l; },
  // Een aftastende bundel.
  defensie: (b, h, r, k) => { const cx = b * (0.2 + r() * 0.6), cy = h * (0.5 + r() * 0.3), t = -r() * P, R = Math.max(b, h); let c = '', e = ''; for (let i = 1; i < R / 14; i++) c += rond(cx, cy, i * 15); for (let i = 0; i < 6; i++) { const a = t + r() * 0.8, q = 18 + r() * R * 0.5; e += rond(cx + Math.cos(a) * q, cy + Math.sin(a) * q, 1.6 + r() * 1.8); }
    return [{ d: c, lijn: k, dik: 0.9, o: 0.4 }, { d: `M${n(cx)} ${n(cy)}L${n(cx + Math.cos(t) * R)} ${n(cy + Math.sin(t) * R)}A${n(R)} ${n(R)} 0 0 1 ${n(cx + Math.cos(t + 0.8) * R)} ${n(cy + Math.sin(t + 0.8) * R)}z`, vul: k, o: 0.26 }, { d: e, vul: k, o: 0.96 }]; },
  // Balken van ongelijke lengte.
  overig: (b, h, r, k) => { const s = 9.5; let a = '', c = ''; for (let y = h * 0.14; y < h * 0.96; y += s) { const l = b * (0.24 + r() * 0.66), d = `M${n(b * 0.08)} ${n(y)}h${n(l)}`; if (r() < 0.24) c += d; else a += d; } return [{ d: a, lijn: k, dik: 3.6, o: 0.36 }, { d: c, lijn: k, dik: 3.6, o: 0.92 }]; },
};
const meng = (a: string, b: string, d: number) => `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - d) + parseInt(b.slice(i, i + 2), 16) * d).toString(16).padStart(2, '0')).join('')}`;
export function teken(gebied: Gebied, naam: string, b = 120, h = 160, verf: readonly [string, string, string] = VERF[gebied]): Tekening {
  const r = toeval(hash(naam)), [van, naar, licht] = verf, hoek = 100 + r() * 70, toon = r();
  return { b, h, van: meng(van, '#0a0f1c', toon * 0.38), naar: meng(naar, toon < 0.5 ? van : licht, Math.abs(toon - 0.5) * 0.62), licht, hoek, lagen: MAAK[gebied](b, h, r, licht) };
}
