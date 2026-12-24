// Grafieken bij de assistent. De cijfers komen uit een tabel van de server; hier wordt alleen getekend.
// Kleuren staan in styles.css (--r1 … --r8, vaste volgorde, licht en donker apart). Elke grafiek heeft ook een tabel.
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { Download, Image, Table2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Cel, GrafiekSpec, Tabel } from '../shared/gesprek.ts';
import { basePath, begripHref, stellingHref, werkHref } from './router.ts';

const isJaar = (k: string) => /jaar|decennium/i.test(k);
export const toon = (v: Cel, kolom = ''): string => (v === null ? '' : typeof v === 'number' ? (isJaar(kolom) ? String(v) : v.toLocaleString('nl-NL', { maximumFractionDigits: 2 })) : v);
const kleur = (i: number) => `var(--r${(i % 8) + 1})`;
/** Een reeks houdt in elke grafiek haar kleur: vaste volgorde, niet die van de rijen. */
const volgorde = (l: string[]) => l.sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }));
const kap = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s);

function assen(max: number, min = 0, n = 4): number[] {
  const bereik = max - min || Math.abs(max) || 1, ruw = bereik / n, macht = 10 ** Math.floor(Math.log10(ruw)), stap = [1, 2, 2.5, 5, 10].map(f => f * macht).find(s => s >= ruw)!, uit: number[] = [];
  for (let v = Math.floor(min / stap) * stap; v < max + stap * 0.999; v += stap) uit.push(Math.round(v * 1e6) / 1e6);
  return uit;
}
export function useBreedte<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [b, zet] = useState(0);
  useEffect(() => { const e = ref.current; if (!e) return; const o = new ResizeObserver(() => zet(Math.floor(e.clientWidth))); o.observe(e); return () => o.disconnect(); }, []);
  return [ref, b];
}
interface Tip { x: number; y: number; kop: string; regels: { naam: string; waarde: string; kleur?: string }[] }
interface TekenProps { spec: GrafiekSpec; tabel: Tabel; breedte: number; tip: (t: Tip | null) => void }
interface Punt { x: Cel; y: number; reeks: string; label?: string }

function punten({ spec, tabel }: { spec: GrafiekSpec; tabel: Tabel }): { p: Punt[]; reeksen: string[] } {
  const i = (n?: string) => (n ? tabel.kolommen.findIndex(k => k.naam === n) : -1), x = i(spec.x), y = i(spec.y), r = i(spec.reeks), l = i(spec.label), samen = new Map<string, Punt>(), los: Punt[] = [];
  for (const rij of tabel.rijen) {
    if (typeof rij[y] !== 'number') continue;
    const p: Punt = { x: rij[x], y: rij[y] as number, reeks: r < 0 ? '' : toon(rij[r], spec.reeks), ...(l >= 0 ? { label: toon(rij[l], spec.label) } : {}) };
    if (spec.soort === 'spreiding') { los.push(p); continue; }
    const k = `${p.x}\u0000${p.reeks}`, oud = samen.get(k);
    if (oud) oud.y += p.y; else samen.set(k, p);
  }
  const p = spec.soort === 'spreiding' ? los : [...samen.values()];
  return { p, reeksen: volgorde([...new Set(p.map(q => q.reeks))]) };
}
const Hor = ({ ticks, y, x0, x1 }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number }) => <g className="as">{ticks.map(t => <g key={t}><line x1={x0} x2={x1} y1={y(t)} y2={y(t)} className={t === 0 ? 'nul' : undefined} /><text x={x0 - 8} y={y(t) + 4} textAnchor="end">{toon(t)}</text></g>)}</g>;
/** Bij te weinig ruimte wordt een deel van de namen overgeslagen, nooit schuin gezet. */
const XNamen = ({ namen, x, y, stap }: { namen: string[]; x: (i: number) => number; y: number; stap: number }) => { const lang = Math.max(...namen.map(n => Math.min(n.length, 16))) * 6.6 + 12, elke = Math.max(1, Math.ceil(lang / stap)); return <g className="as">{namen.map((n, i) => i % elke === 0 && <text key={i} x={x(i)} y={y} textAnchor="middle">{kap(n, 16)}</text>)}</g>; };

function Staven({ spec, tabel, breedte, tip }: TekenProps) {
  const { p, reeksen } = punten({ spec, tabel }), xs = [...new Set(p.map(q => q.x))], gestapeld = spec.soort === 'gestapeld', per = new Map(p.map(q => [`${q.x}\u0000${q.reeks}`, q.y]));
  const som = (x: Cel) => reeksen.reduce((n, r) => n + (per.get(`${x}\u0000${r}`) ?? 0), 0), max = Math.max(0, ...(gestapeld ? xs.map(som) : p.map(q => q.y))), min = Math.min(0, ...p.map(q => q.y));
  const h = 300, L = 48, R = 8, T = 14, B = 28, t = assen(max, min), y = (v: number) => T + (h - T - B) * (1 - (v - t[0]) / (t.at(-1)! - t[0] || 1)), stap = (breedte - L - R) / xs.length, n = gestapeld ? 1 : reeksen.length;
  const vak = Math.min(24 * n + 2 * (n - 1), stap * 0.78), b = Math.max(1, (vak - 2 * (n - 1)) / n), midden = (i: number) => L + stap * (i + 0.5);
  const staaf = (x: number, y0: number, y1: number, top: boolean) => { const hoog = Math.max(0, y0 - y1), r = top ? Math.min(4, b / 2, hoog) : 0; return `M${x} ${y0}V${y1 + r}q0 ${-r} ${r} ${-r}h${b - 2 * r}q${r} 0 ${r} ${r}V${y0}Z`; };
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`}>
      <Hor ticks={t} y={y} x0={L} x1={breedte - R} />
      {xs.map((x, i) => { let op = 0; return (
        <g key={i} className="raak" onPointerMove={() => tip({ x: midden(i), y: y(gestapeld ? som(x) : Math.max(...reeksen.map(r => per.get(`${x}\u0000${r}`) ?? 0))), kop: toon(x, spec.x), regels: reeksen.map((r, j) => ({ naam: r || spec.y, waarde: toon(per.get(`${x}\u0000${r}`) ?? 0), kleur: reeksen.length > 1 ? kleur(j) : undefined })).filter(q => !gestapeld || q.waarde !== '0') })}>
          <rect x={L + stap * i} y={T} width={stap} height={h - T - B} className="vangvlak" />
          {reeksen.map((r, j) => {
            const v = per.get(`${x}\u0000${r}`) ?? 0;
            if (!v) return null;
            if (!gestapeld) { const x0 = midden(i) - vak / 2 + j * (b + 2); return <path key={r} d={v >= 0 ? staaf(x0, y(0), y(v), true) : staaf(x0, y(v), y(0), false)} fill={kleur(j)} />; }
            const onder = y(op), boven = y(op + v), laatste = reeksen.slice(j + 1).every(q => !per.get(`${x}\u0000${q}`)); op += v;
            return <path key={r} d={staaf(midden(i) - b / 2, onder - (op > v ? 2 : 0), Math.min(boven, onder - 1), laatste)} fill={kleur(j)} />;
          })}
        </g>); })}
      <XNamen namen={xs.map(x => toon(x, spec.x))} x={midden} y={h - 8} stap={stap} />
    </svg>
  );
}
function Liggend({ spec, tabel, breedte, tip }: TekenProps) {
  const { p, reeksen } = punten({ spec, tabel }), xs = [...new Set(p.map(q => q.x))], per = new Map(p.map(q => [`${q.x}\u0000${q.reeks}`, q.y])), max = Math.max(1e-9, ...p.map(q => q.y));
  const n = reeksen.length, rij = n > 1 ? n * 12 + 12 : 26, namen = xs.map(x => toon(x, spec.x)), L = Math.min(breedte * 0.42, Math.max(...namen.map(s => s.length)) * 6.9 + 12), R = 56, h = xs.length * rij + 6, w = (v: number) => Math.max(0, v / max) * (breedte - L - R);
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`}>
      {xs.map((x, i) => <g key={i} className="raak" onPointerMove={() => tip({ x: L + w(per.get(`${x}\u0000${reeksen[0]}`) ?? 0), y: i * rij + 8, kop: namen[i], regels: reeksen.map((r, j) => ({ naam: r || spec.y, waarde: toon(per.get(`${x}\u0000${r}`) ?? 0), kleur: n > 1 ? kleur(j) : undefined })) })}>
        <rect x={0} y={i * rij} width={breedte} height={rij} className="vangvlak" />
        <text x={L - 10} y={i * rij + rij / 2 + 4} textAnchor="end" className="naam">{kap(namen[i], Math.floor((L - 12) / 6.7))}</text>
        {reeksen.map((r, j) => { const v = per.get(`${x}\u0000${r}`) ?? 0, b = n > 1 ? 10 : 16, y0 = i * rij + (n > 1 ? 6 + j * 12 : (rij - b) / 2), l = w(v), q = Math.min(4, l); return v > 0 && <g key={r}><path d={`M${L} ${y0}h${l - q}q${q} 0 ${q} ${q}v${b - 2 * q}q0 ${q} ${-q} ${q}h${-(l - q)}Z`} fill={kleur(j)} />{n === 1 && <text x={L + l + 7} y={y0 + 12} className="getal">{toon(v)}</text>}</g>; })}
      </g>)}
      <line x1={L} x2={L} y1={0} y2={h - 6} className="nul" />
    </svg>
  );
}
function Lijn({ spec, tabel, breedte, tip }: TekenProps) {
  const { p, reeksen } = punten({ spec, tabel }), tijd = p.every(q => typeof q.x === 'number'), xs = [...new Set(p.map(q => q.x))].sort((a, b) => (tijd ? (a as number) - (b as number) : 0)), [hier, zet] = useState<number | null>(null);
  const per = new Map(p.map(q => [`${q.x}\u0000${q.reeks}`, q.y])), h = 300, eind = reeksen.length > 1 && reeksen.length <= 4 && breedte > 520, L = 48, R = eind ? Math.min(150, Math.max(...reeksen.map(r => r.length)) * 7 + 22) : 14, T = 14, B = 28;
  const ys = p.map(q => q.y), laag = Math.min(...ys), hoog = Math.max(...ys), t = assen(hoog, laag >= 0 ? 0 : laag), y = (v: number) => T + (h - T - B) * (1 - (v - t[0]) / (t.at(-1)! - t[0] || 1));
  const a = tijd ? (xs[0] as number) : 0, z = tijd ? (xs.at(-1) as number) : xs.length - 1, pos = (i: number) => (tijd ? (xs[i] as number) : i), x = (v: number) => L + (breedte - L - R) * (z === a ? 0.5 : (v - a) / (z - a));
  const merk = tijd ? assen(z, a, Math.min(8, Math.max(2, Math.floor((breedte - L - R) / 80)))).filter(v => v >= a && v <= z && Number.isInteger(v)) : [];
  // Alleen een lijn die tot het eind loopt, krijgt daar haar naam. Namen schuiven uit elkaar; de legenda blijft de vaste sleutel.
  const eindes = reeksen.flatMap(r => { const v = per.get(`${xs.at(-1)}\u0000${r}`); return v === undefined ? [] : [{ r, y: y(v) }]; }).sort((q, s) => q.y - s.y);
  for (let i = 1; i < eindes.length; i++) if (eindes[i].y - eindes[i - 1].y < 15) eindes[i].y = eindes[i - 1].y + 15;
  const kies = (e: React.PointerEvent<SVGRectElement>) => {
    const m = e.clientX - e.currentTarget.ownerSVGElement!.getBoundingClientRect().left; let i = 0;
    xs.forEach((_, k) => { if (Math.abs(x(pos(k)) - m) < Math.abs(x(pos(i)) - m)) i = k; });
    zet(i);
    const r = reeksen.map((n, j) => ({ naam: n || spec.y, v: per.get(`${xs[i]}\u0000${n}`), kleur: reeksen.length > 1 ? kleur(j) : undefined })).filter(q => q.v !== undefined).sort((q, s) => s.v! - q.v!);
    tip({ x: x(pos(i)), y: Math.min(...r.map(q => y(q.v!))), kop: toon(xs[i], spec.x), regels: r.map(q => ({ naam: q.naam, waarde: toon(q.v!), kleur: q.kleur })) });
  };
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`}>
      <Hor ticks={t} y={y} x0={L} x1={breedte - R} />
      {tijd ? <g className="as">{merk.map(v => <text key={v} x={x(v)} y={h - 8} textAnchor="middle">{toon(v, spec.x)}</text>)}</g> : <XNamen namen={xs.map(q => toon(q, spec.x))} x={i => x(i)} y={h - 8} stap={(breedte - L - R) / Math.max(1, xs.length - 1)} />}
      {hier !== null && <line className="kruis" x1={x(pos(hier))} x2={x(pos(hier))} y1={T} y2={h - B} />}
      {reeksen.map((r, j) => { const q = xs.flatMap((v, i) => { const w = per.get(`${v}\u0000${r}`); return w === undefined ? [] : [[x(pos(i)), y(w), i] as const]; }); return <g key={r}><path d={`M${q.map(([u, v]) => `${u.toFixed(1)} ${v.toFixed(1)}`).join('L')}`} fill="none" stroke={kleur(j)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />{q.map(([u, v, i]) => (q.length === 1 || i === hier) && <circle key={i} cx={u} cy={v} r={4.5} fill={kleur(j)} className="punt" />)}</g>; })}
      {eind && eindes.map(e => <text key={e.r} x={breedte - R + 8} y={e.y + 4} className="naam">{kap(e.r, 19)}</text>)}
      <rect x={L} y={T} width={Math.max(0, breedte - L - R)} height={h - T - B} className="vangvlak" onPointerMove={kies} onPointerLeave={() => zet(null)} />
    </svg>
  );
}
function Spreiding({ spec, tabel, breedte, tip }: TekenProps) {
  const { p, reeksen } = punten({ spec, tabel }), q = p.filter((v): v is Punt & { x: number } => typeof v.x === 'number'), h = 340, L = 52, R = 14, T = 14, B = 42, xx = q.map(v => v.x), yy = q.map(v => v.y);
  const tx = assen(Math.max(...xx), Math.min(...xx), 6), ty = assen(Math.max(...yy), Math.min(0, ...yy)), x = (v: number) => L + (breedte - L - R) * (v - tx[0]) / (tx.at(-1)! - tx[0] || 1), y = (v: number) => T + (h - T - B) * (1 - (v - ty[0]) / (ty.at(-1)! - ty[0] || 1));
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`}>
      <Hor ticks={ty} y={y} x0={L} x1={breedte - R} />
      <g className="as">{tx.filter((_, i) => breedte > 480 || i % 2 === 0).map(v => <text key={v} x={x(v)} y={h - 24} textAnchor="middle">{toon(v, spec.x)}</text>)}<text x={(L + breedte - R) / 2} y={h - 6} textAnchor="middle">{spec.x}</text></g>
      {q.map((v, i) => <g key={i} className="raak" onPointerMove={() => tip({ x: x(v.x), y: y(v.y), kop: v.label ?? toon(v.x, spec.x), regels: [{ naam: spec.x, waarde: toon(v.x, spec.x) }, { naam: spec.y, waarde: toon(v.y, spec.y) }, ...(v.reeks ? [{ naam: spec.reeks!, waarde: v.reeks, kleur: kleur(reeksen.indexOf(v.reeks)) }] : [])] })}><circle cx={x(v.x)} cy={y(v.y)} r={12} className="vangvlak" /><circle cx={x(v.x)} cy={y(v.y)} r={5} fill={kleur(reeksen.indexOf(v.reeks))} className="punt" /></g>)}
    </svg>
  );
}
function Warmte({ spec, tabel, breedte, tip }: TekenProps) {
  const i = (n?: string) => tabel.kolommen.findIndex(k => k.naam === n), a = i(spec.x), b = i(spec.y), c = i(spec.waarde), per = new Map(tabel.rijen.filter(r => typeof r[c] === 'number').map(r => [`${r[a]}\u0000${r[b]}`, r[c] as number]));
  const xs = [...new Set(tabel.rijen.map(r => r[a]))].sort((p, q) => (typeof p === 'number' && typeof q === 'number' ? p - q : 0)), ys = [...new Set(tabel.rijen.map(r => r[b]))].sort((p, q) => (typeof p === 'number' && typeof q === 'number' ? p - q : 0)), max = Math.max(...per.values(), 1e-9);
  const L = Math.min(breedte * 0.36, Math.max(...ys.map(v => toon(v, spec.y).length)) * 6.9 + 12), cel = (breedte - L) / xs.length, hoog = 26, T = 24, h = T + ys.length * hoog, cijfers = cel >= 34;
  const lang = Math.max(...xs.map(v => Math.min(toon(v, spec.x).length, 14))) * 6.6 + 10, elke = Math.max(1, Math.ceil(lang / cel));
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`}>
      <g className="as">{xs.map((v, k) => k % elke === 0 && <text key={k} x={L + cel * (k + 0.5)} y={14} textAnchor="middle">{kap(toon(v, spec.x), 14)}</text>)}</g>
      {ys.map((v, r) => <g key={r}><text x={L - 10} y={T + hoog * r + 17} textAnchor="end" className="naam">{kap(toon(v, spec.y), Math.floor((L - 12) / 6.7))}</text>
        {xs.map((u, k) => { const w = per.get(`${u}\u0000${v}`) ?? 0, d = w / max; return <g key={k} className="raak" onPointerMove={() => tip({ x: L + cel * (k + 0.5), y: T + hoog * r, kop: `${toon(v, spec.y)}, ${toon(u, spec.x)}`, regels: [{ naam: spec.waarde!, waarde: toon(w) }] })}><rect x={L + cel * k + 1} y={T + hoog * r + 1} width={Math.max(1, cel - 2)} height={hoog - 2} rx={3} style={{ fill: w ? `color-mix(in oklab, var(--seq-a), var(--seq-z) ${Math.round(d * 100)}%)` : 'var(--seq-0)' }} />{cijfers && w > 0 && <text x={L + cel * (k + 0.5)} y={T + hoog * r + 17} textAnchor="middle" className={d > 0.5 ? 'op-donker' : 'op-licht'}>{toon(w)}</text>}</g>; })}</g>)}
    </svg>
  );
}
interface Knoop extends SimulationNodeDatum { id: string; gewicht: number }
function Netwerk({ spec, tabel, breedte, tip }: TekenProps) {
  const [hier, zet] = useState<string | null>(null), smal = breedte < 520, h = smal ? 460 : Math.min(640, breedte * 0.62);
  const { knopen, lijnen, buren, max } = useMemo(() => {
    const i = (n?: string) => tabel.kolommen.findIndex(k => k.naam === n), a = i(spec.x), b = i(spec.y), c = i(spec.waarde), g = new Map<string, number>(), buren = new Map<string, Set<string>>(), lijnen: (SimulationLinkDatum<Knoop> & { n: number; van: string; naar: string })[] = [];
    for (const r of tabel.rijen) { const v = String(r[a]), w = String(r[b]), n = Number(r[c]) || 0; if (v === w) continue; lijnen.push({ source: v, target: w, van: v, naar: w, n }); for (const [p, q] of [[v, w], [w, v]]) { g.set(p, (g.get(p) ?? 0) + n); (buren.get(p) ?? buren.set(p, new Set()).get(p)!).add(q); } }
    const knopen: Knoop[] = [...g].map(([id, gewicht]) => ({ id, gewicht })), max = Math.max(...lijnen.map(l => l.n), 1);
    forceSimulation(knopen).force('l', forceLink<Knoop, (typeof lijnen)[number]>(lijnen).id(k => k.id).distance(l => 120 - 60 * Math.sqrt(l.n / max)).strength(l => 0.12 + 0.5 * (l.n / max))).force('n', forceManyBody().strength(-260)).force('m', forceCenter(0, 0)).force('x', forceX(0).strength(smal ? 0.16 : 0.05)).force('y', forceY(0).strength(smal ? 0.05 : 0.09)).force('b', forceCollide(20)).stop().tick(320);
    return { knopen, lijnen, buren, max };
  }, [spec, tabel, smal]);
  const g = Math.max(...knopen.map(k => k.gewicht), 1), straal = (k: Knoop) => (smal ? 3 : 5) + (smal ? 7 : 11) * Math.sqrt(k.gewicht / g), xx = knopen.map(k => k.x!), yy = knopen.map(k => k.y!), x0 = Math.min(...xx), y0 = Math.min(...yy), s = Math.min((breedte - (smal ? 60 : 120)) / (Math.max(...xx) - x0 || 1), (h - 60) / (Math.max(...yy) - y0 || 1)), mx = (Math.max(...xx) + x0) / 2, my = (Math.max(...yy) + y0) / 2;
  const X = (k: Knoop) => breedte / 2 + (k.x! - mx) * s, Y = (k: Knoop) => h / 2 + (k.y! - my) * s, bij = new Map(knopen.map(k => [k.id, k]));
  // Namen krijgen plaats op volgorde van gewicht; wat zou overlappen, verschijnt pas bij aanwijzen.
  const vol: [number, number, number, number][] = knopen.map(k => { const r = straal(k) - 1; return [X(k) - r, Y(k) - r, X(k) + r, Y(k) + r]; }), namen = new Set<string>();
  for (const k of [...knopen].sort((p, q) => q.gewicht - p.gewicht)) { const b = Math.min(k.id.length, 24) * 6.6, v: [number, number, number, number] = [X(k) - b / 2, Y(k) + straal(k), X(k) + b / 2, Y(k) + straal(k) + 15]; if (v[0] < 0 || v[2] > breedte || v[3] > h || vol.some(o => v[0] < o[2] && v[2] > o[0] && v[1] < o[3] && v[3] > o[1])) continue; vol.push(v); namen.add(k.id); }
  const licht = (id: string) => hier === null || id === hier || !!buren.get(hier)?.has(id);
  return (
    <svg width={breedte} height={h} viewBox={`0 0 ${breedte} ${h}`} onPointerLeave={() => zet(null)}>
      {lijnen.map((l, i) => { const a = bij.get(l.van)!, b = bij.get(l.naar)!, aan = hier !== null && (l.van === hier || l.naar === hier); return <line key={i} x1={X(a)} y1={Y(a)} x2={X(b)} y2={Y(b)} className="tak" strokeWidth={1 + 5 * (l.n / max)} style={{ opacity: hier === null ? 0.45 : aan ? 0.9 : 0.07 }} />; })}
      {knopen.map(k => <g key={k.id} className="raak" style={{ opacity: licht(k.id) ? 1 : 0.18 }} onPointerMove={() => { zet(k.id); const top = lijnen.filter(l => l.van === k.id || l.naar === k.id).sort((p, q) => q.n - p.n); tip({ x: X(k), y: Y(k) - straal(k), kop: k.id, regels: [...top.slice(0, 5).map(l => ({ naam: l.van === k.id ? l.naar : l.van, waarde: toon(l.n) })), ...(top.length > 5 ? [{ naam: `en ${top.length - 5} andere`, waarde: '' }] : [])] }); }}><circle cx={X(k)} cy={Y(k)} r={straal(k) + 6} className="vangvlak" /><circle cx={X(k)} cy={Y(k)} r={straal(k)} fill="var(--r1)" className="punt" /></g>)}
      <g pointerEvents="none">{knopen.filter(k => (hier === null ? namen.has(k.id) : licht(k.id))).map(k => <text key={k.id} x={X(k)} y={Y(k) + straal(k) + 12} textAnchor="middle" className="naam omlijnd">{kap(k.id, 24)}</text>)}</g>
    </svg>
  );
}

const VERWIJS: Record<string, (id: string) => string> = { werk: werkHref, stelling: stellingHref, begrip: begripHref };
export function GegevensTabel({ tabel, begin = 12 }: { tabel: Tabel; begin?: number }) {
  const [alles, zet] = useState(false), rijen = alles ? tabel.rijen : tabel.rijen.slice(0, begin);
  const cel = (c: Cel, kolom: string): ReactNode => { const m = typeof c === 'string' ? /^(werk|stelling|begrip):(\S+)$/.exec(c) : null; return m ? <a href={VERWIJS[m[1]](m[2])}>{m[1] === 'werk' ? 'publicatie' : m[1]}</a> : typeof c === 'string' && c.startsWith('uitspraak:') ? <code>{c.slice(10)}</code> : toon(c, kolom); };
  return (
    <div className="gegevens">
      <div className="tabel-rol"><table><thead><tr>{tabel.kolommen.map(k => <th key={k.naam} className={k.type === 'getal' ? 'rechts' : undefined}>{k.naam}</th>)}</tr></thead><tbody>{rijen.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={tabel.kolommen[j].type === 'getal' ? 'rechts' : undefined}>{cel(c, tabel.kolommen[j].naam)}</td>)}</tr>)}</tbody></table></div>
      {tabel.rijen.length > begin && <button type="button" className="tekstknop" onClick={() => zet(a => !a)}>{alles ? 'Toon minder' : `Toon alle ${tabel.rijen.length} rijen`}</button>}
    </div>
  );
}

/** Bewaart de grafiek als PNG, met de kleuren die nu op het scherm staan, en met titel en bron erbij. */
function alsPng(svg: SVGSVGElement, titel: string, bron: string): void {
  const w = svg.width.baseVal.value, h = svg.height.baseVal.value, kopie = svg.cloneNode(true) as SVGSVGElement, a = [...svg.querySelectorAll('*')], b = [...kopie.querySelectorAll('*')], stijl = getComputedStyle(svg), vlak = getComputedStyle(svg.closest('.scholar') ?? document.body).backgroundColor;
  a.forEach((e, i) => { const s = getComputedStyle(e), d = (b[i] as SVGElement).style; for (const n of ['fill', 'stroke', 'stroke-width', 'opacity', 'font-size', 'font-weight', 'text-anchor', 'paint-order'] as const) d.setProperty(n, s.getPropertyValue(n)); d.setProperty('font-family', 'system-ui, sans-serif'); });
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), t = (s: string, y: number, maat: number, zwaar: number) => `<text x="16" y="${y}" font-family="system-ui, sans-serif" font-size="${maat}" font-weight="${zwaar}" fill="${stijl.color}">${s.replace(/[<&>]/g, c => `&#${c.charCodeAt(0)};`)}</text>`;
  g.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); g.setAttribute('width', String(w + 32)); g.setAttribute('height', String(h + 84));
  g.innerHTML = `<rect width="100%" height="100%" fill="${vlak}"/>${t(kap(titel, Math.floor(w / 8)), 30, 16, 600)}${t(kap(bron, Math.floor(w / 6)), h + 72, 11.5, 400)}`;
  kopie.setAttribute('x', '16'); kopie.setAttribute('y', '46'); g.append(kopie);
  const img = new window.Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = (w + 32) * 2; c.height = (h + 84) * 2; const x = c.getContext('2d')!; x.scale(2, 2); x.drawImage(img, 0, 0); const l = document.createElement('a'); l.download = `scholar-${titel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.png`; l.href = c.toDataURL('image/png'); l.click(); };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(g))}`;
}

const TEKEN = { staaf: Staven, gestapeld: Staven, 'liggende-staaf': Liggend, lijn: Lijn, spreiding: Spreiding, warmtekaart: Warmte, netwerk: Netwerk } as const;
export function Grafiek({ spec, tabel, titel, csv }: { spec: GrafiekSpec; tabel: Tabel; titel: string; csv: string }) {
  const [ref, breedte] = useBreedte<HTMLDivElement>(), [tip, zetTip] = useState<Tip | null>(null), [open, zet] = useState(false), id = useId();
  const reeksen = useMemo(() => (spec.reeks ? punten({ spec, tabel }).reeksen : []), [spec, tabel]);
  if (spec.soort === 'tabel') return <><GegevensTabel tabel={tabel} begin={20} /><p className="grafiek-voet"><span>{tabel.bron}</span><a className="tekstknop" href={csv} download><Download size={14} aria-hidden="true" />CSV</a></p></>;
  const Teken = TEKEN[spec.soort], y = spec.soort === 'warmtekaart' ? `${spec.waarde}: donkerder is meer` : spec.soort === 'netwerk' ? `Dikte van de lijn: ${spec.waarde}. Wijs een punt aan voor zijn verbanden.` : `${spec.y}${spec.eenheid && !spec.y.includes(spec.eenheid) ? ` (${spec.eenheid})` : ''}`;
  return (
    <>
      <div className="grafiek-kop"><span>{y}</span>{reeksen.length > 1 && <ul>{reeksen.map((r, i) => <li key={r}><i style={{ background: kleur(i) }} />{r}</li>)}</ul>}</div>
      <div className="grafiek" ref={ref} role="img" aria-label={`${titel}. De cijfers staan in de tabel eronder.`} aria-describedby={open ? id : undefined} onPointerLeave={() => zetTip(null)}>
        {breedte > 0 && tabel.rijen.length > 0 && <Teken spec={spec} tabel={tabel} breedte={breedte} tip={zetTip} />}
        {tip && <div className="grafiek-tip" style={{ left: Math.min(Math.max(tip.x, 90), breedte - 90), top: tip.y, transform: `translate(-50%, ${tip.y < 90 ? '14px' : 'calc(-100% - 12px)'})` }}><strong>{tip.kop}</strong>{tip.regels.map((r, i) => <span key={i}>{r.kleur && <i style={{ background: r.kleur }} />}<span>{r.naam}</span><b>{r.waarde}</b></span>)}</div>}
      </div>
      <p className="grafiek-voet"><span>{tabel.bron}{tabel.afgekapt ? ', afgekapt op de grootste waarden' : ''}</span><button type="button" className="tekstknop" aria-expanded={open} aria-controls={id} onClick={() => zet(o => !o)}><Table2 size={14} aria-hidden="true" />{open ? 'Tabel verbergen' : 'Tabel'}</button><a className="tekstknop" href={csv} download><Download size={14} aria-hidden="true" />CSV</a><button type="button" className="tekstknop" onClick={() => { const s = ref.current?.querySelector('svg'); if (s) alsPng(s, titel, `Indentia Scholar. ${tabel.bron}`); }}><Image size={14} aria-hidden="true" />PNG</button></p>
      {open && <div id={id}><GegevensTabel tabel={tabel} /></div>}
    </>
  );
}
export const csvHref = (gesprek: string, g: string) => `${basePath}/api/v1/gesprekken/${gesprek}/gegevens/${g}?vorm=csv`;
