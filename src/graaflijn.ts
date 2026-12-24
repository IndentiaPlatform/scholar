// De lijnen van een graaf: hoe ze lopen en waar hun naam past.
import type { Plek, Vorm } from './graafopmaak.ts';
import { hash } from './patroon.ts';

export interface VlakLijn { id: string; van: string; naar: string; naam: string; /** Vaste kleur; anders loopt de lijn van de ene naar de andere knoopkleur. */ kleur?: string; dik?: number; streep?: string; pijl?: boolean; /** Laat ook zonder aanwijzen zien welke kant het op gaat. */ stroomt?: boolean }

const rand = (p: Plek, dx: number, dy: number, lucht: number): [number, number] => { const f = Math.min(Math.abs((p.b / 2 + lucht) / (dx || 1e-6)), Math.abs((p.h / 2 + lucht) / (dy || 1e-6)), 1); return [p.x + dx * f, p.y + dy * f]; };
type P = readonly [number, number];
const bocht = (a: P, b: P, c: P, d: P) => (t: number): [number, number] => { const u = 1 - t, f = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [f[0] * a[0] + f[1] * b[0] + f[2] * c[0] + f[3] * d[0], f[0] * a[1] + f[1] * b[1] + f[2] * c[1] + f[3] * d[1]]; };
/** De loop van een lijn. In een boom van zijkant naar zijkant; anders een flauwe boog van midden naar midden. */
export function loop(a: Plek, c: Plek, vorm: Vorm, zaad: string, pijl = false): { d: string; /** Een punt op de lijn, van 0 tot 1. */ op: (t: number) => [number, number]; e: [number, number]; h: number } {
  const dx = c.x - a.x, dy = c.y - a.y;
  if (vorm === 'boom') {
    if (Math.abs(dx) > (a.b + c.b) / 2 + 6) { const s = Math.sign(dx), x1 = a.x + (s * a.b) / 2, x2 = c.x - s * (c.b / 2 + (pijl ? 5 : 0)), w = Math.max(18, Math.abs(x2 - x1) * 0.52); return { d: `M${x1} ${a.y}C${x1 + s * w} ${a.y} ${x2 - s * w} ${c.y} ${x2} ${c.y}`, op: bocht([x1, a.y], [x1 + s * w, a.y], [x2 - s * w, c.y], [x2, c.y]), e: [x2, c.y], h: s > 0 ? 0 : Math.PI }; }
    const s = Math.sign(dy) || 1, y1 = a.y + (s * a.h) / 2, y2 = c.y - (s * c.h) / 2, w = Math.max(12, Math.abs(y2 - y1) * 0.55); return { d: `M${a.x} ${y1}C${a.x} ${y1 + s * w} ${c.x} ${y2 - s * w} ${c.x} ${y2}`, op: bocht([a.x, y1], [a.x, y1 + s * w], [c.x, y2 - s * w], [c.x, y2]), e: [c.x, y2], h: (s * Math.PI) / 2 };
  }
  const l = Math.hypot(dx, dy) || 1, buig = (hash(zaad) % 2 ? 1 : -1) * Math.min(46, l * 0.12), qx = (a.x + c.x) / 2 - (dy / l) * buig * 2, qy = (a.y + c.y) / 2 + (dx / l) * buig * 2, [x2, y2] = pijl ? rand(c, qx - c.x, qy - c.y, 5) : [c.x, c.y];
  return { d: `M${a.x} ${a.y}Q${qx} ${qy} ${x2} ${y2}`, op: t => { const u = 1 - t; return [u * u * a.x + 2 * u * t * qx + t * t * x2, u * u * a.y + 2 * u * t * qy + t * t * y2]; }, e: [x2, y2], h: Math.atan2(y2 - qy, x2 - qx) };
}

/** Zet bij elke lijn de naam op een vrije plek langs die lijn. Is die er niet, dan blijft de naam weg tot de lezer de knoop aanwijst. */
export function plaatsNamen(lijnen: readonly VlakLijn[], plek: ReadonlyMap<string, Plek>, vorm: Vorm): { id: string; naam: string; x: number; y: number }[] {
  const vol = [...plek.values()].map(p => [p.x, p.y, p.b / 2, p.h / 2]), uit: { id: string; naam: string; x: number; y: number }[] = [];
  for (const l of lijnen) {
    const a = plek.get(l.van), c = plek.get(l.naar); if (!a || !c) continue; const b = l.naam.length * 3.4 + 9, { op } = loop(a, c, vorm, l.id, l.pijl);
    for (const t of [0.5, 0.58, 0.42, 0.66, 0.34, 0.74, 0.82]) { const [x, y] = op(t); if (vol.some(v => Math.abs(v[0] - x) < v[2] + b + 2 && Math.abs(v[1] - y) < v[3] + 11)) continue; vol.push([x, y, b, 10]); uit.push({ id: l.id, naam: l.naam, x, y }); break; }
  }
  return uit;
}
