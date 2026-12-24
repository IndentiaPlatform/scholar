// De graaf als afbeelding: hetzelfde beeld opnieuw getekend als SVG, en daarna als PNG bewaard. Zonder iets van het net te halen.
import type { Knoop, Samenhang } from '../shared/samenhang.ts';
import type { Opmaak, Plek, Vorm } from './graafopmaak.ts';
import { loop, type VlakLijn } from './graaflijn.ts';
import type { VlakKnoop } from './graafvlak.tsx';
import { teken, VERF } from './patroon.ts';

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Breekt een tekst in regels van hooguit `per` tekens. */
export function regels(t: string, per: number, max: number): string[] { const uit: string[] = ['']; for (const w of t.split(/\s+/)) { if (uit.at(-1) && uit.at(-1)!.length + 1 + w.length > per) uit.push(w); else uit[uit.length - 1] += `${uit.at(-1) ? ' ' : ''}${w}`; } return uit.length > max ? [...uit.slice(0, max - 1), `${uit[max - 1].slice(0, per - 1)}…`] : uit; }

export async function bewaarBeeld(el: HTMLElement, d: Samenhang, o: Opmaak, vorm: Vorm, lijnen: VlakLijn[], knopen: VlakKnoop[], weg: ReadonlySet<string>): Promise<void> {
  const s = getComputedStyle(el), v = (n: string) => s.getPropertyValue(n).trim(), vast = (k: string) => k.replace(/var\((--[\w-]+)\)/g, (_, n: string) => v(n)), plek = new Map([...o.plek].filter(([id]) => !weg.has(id))), kleur = new Map(knopen.map(k => [k.id, vast(k.kleur)]));
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity; for (const p of plek.values()) { x1 = Math.min(x1, p.x - p.b / 2); x2 = Math.max(x2, p.x + p.b / 2); y1 = Math.min(y1, p.y - p.h / 2); y2 = Math.max(y2, p.y + p.h / 2); }
  const R = 36, B = x2 - x1 + R * 2, H = y2 - y1 + R * 2, vlak = v('--cine-surface'), lijn = v('--cine-line-strong'), fg = v('--cine-fg'), zacht = v('--cine-fg-3'); let n = 0;
  const t = (l: string[], x: number, y: number, maat: number, extra = '') => l.map((r, i) => `<text x="${x}" y="${y + i * maat * 1.28}" font-size="${maat}" ${extra}>${esc(r)}</text>`).join('');
  const omslag = (k: Knoop, x: number, y: number, b: number) => { const q = teken(k.gebied ?? 'overig', k.id.slice(5)), id = `o${n++}`; return `<svg x="${x}" y="${y}" width="${b}" height="${(b * 4) / 3}" viewBox="0 0 120 160"><defs><linearGradient id="${id}" gradientTransform="rotate(${q.hoek - 90} .5 .5)"><stop stop-color="${q.naar}"/><stop offset="1" stop-color="${q.van}"/></linearGradient></defs><rect width="120" height="160" rx="8" fill="url(#${id})"/>${q.lagen.map(l => `<path d="${l.d}" fill="${l.vul ?? 'none'}" stroke="${l.lijn ?? 'none'}" stroke-width="${l.dik ?? 0}" opacity="${l.o}"/>`).join('')}</svg>`; };
  const vakje = (p: Plek, r: number, vul: string, rand: string, dik = 1.2) => `<rect x="${p.x - p.b / 2}" y="${p.y - p.h / 2}" width="${p.b}" height="${p.h}" rx="${r}" fill="${vul}" stroke="${rand}" stroke-width="${dik}"/>`;
  const knoop = (k: Knoop): string => {
    const p = plek.get(k.id); if (!p) return ''; const l = p.x - p.b / 2, b = p.y - p.h / 2;
    if (k.soort === 'publicatie') return p.b > 150 ? `${vakje(p, 14, vlak, v('--cine-accent'), 2)}${omslag(k, p.x - 50, b + 14, 100)}${t(regels(k.naam, 25, 3), p.x, b + 168, 13, `text-anchor="middle" font-weight="600" fill="${fg}"`)}` : `${omslag(k, p.x - 22, b, 44)}${t([k.label ?? ''], p.x, b + 75, 12, `text-anchor="middle" font-weight="600" fill="${fg}"`)}`;
    const c = kleur.get(k.id)!;
    if (k.soort === 'stelling') return `${vakje(p, 10, vlak, c, 1.6)}${t([k.status ?? ''], l + 12, b + 20, 12, `font-weight="700" fill="${c}"`)}${t(regels(k.naam, 31, 3), l + 12, b + 40, 12.5, `fill="${fg}"`)}`;
    if (k.soort === 'uitspraak') return `${vakje(p, 10, vlak, c)}${t(regels(k.naam, 30, 2), l + 12, b + 26, 12, `fill="${fg}"`)}`;
    if (k.soort === 'onderwerp') return `${vakje(p, p.h / 2, VERF[k.gebied ?? 'overig'][0], VERF[k.gebied ?? 'overig'][1])}${t([k.naam], p.x, p.y + 4.5, 13, 'text-anchor="middle" font-weight="600" fill="#fff"')}`;
    return `${vakje(p, k.soort === 'hoofdstuk' ? 9 : p.h / 2, vlak, k.soort === 'hoofdstuk' ? lijn : c)}${t(regels(k.naam, Math.floor(p.b / 6.6), 1), p.x, p.y + 4.5, 12.5, `text-anchor="middle" fill="${fg}"`)}`;
  };
  const draad = lijnen.map((l, i) => { const a = plek.get(l.van), c = plek.get(l.naar); if (!a || !c) return ''; const q = loop(a, c, vorm, l.id, l.pijl), k = l.kleur ? vast(l.kleur) : `url(#d${i})`; return `${l.kleur ? '' : `<linearGradient id="d${i}" gradientUnits="userSpaceOnUse" x1="${a.x}" y1="${a.y}" x2="${c.x}" y2="${c.y}"><stop stop-color="${kleur.get(l.van)}"/><stop offset="1" stop-color="${kleur.get(l.naar)}"/></linearGradient>`}<path d="${q.d}" fill="none" stroke="${k}" stroke-width="${l.dik ?? 1.5}" ${l.streep ? `stroke-dasharray="${l.streep}"` : ''} opacity="${l.kleur ? 0.9 : 0.45}"/>${l.pijl ? `<path d="M0 0L-9 -4.6L-7 0L-9 4.6z" transform="translate(${q.e[0]} ${q.e[1]}) rotate(${(q.h * 180) / Math.PI})" fill="${k}"/>` : ''}`; }).join('');
  const as = o.as && o.strook ? o.as.map(j => t([String(j.jaar)], j.x, o.strook!.y2 + 31, 13, `text-anchor="middle" fill="${zacht}"`)).join('') : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${B}" height="${H}" viewBox="${x1 - R} ${y1 - R} ${B} ${H}" font-family="Inter, Helvetica, Arial, sans-serif"><rect x="${x1 - R}" y="${y1 - R}" width="${B}" height="${H}" fill="${v('--cine-bg')}"/>${draad}${as}${d.knopen.map(knoop).join('')}</svg>`;
  const beeld = new Image(); beeld.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await beeld.decode();
  const schaal = Math.min(2, 8000 / Math.max(B, H)), c = document.createElement('canvas'); c.width = B * schaal; c.height = H * schaal; c.getContext('2d')!.drawImage(beeld, 0, 0, c.width, c.height);
  const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'scholar-graaf.png'; a.click();
}
