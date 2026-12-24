// Alle gelezen rapporten samen in beeld: wie vroeg erom, wie gaf het uit, en welk merk staat er op het titelblad.
import { useMemo, useState } from 'react';
import { opdrachtgevers, rubriek } from '../shared/uitgever.ts';
import type { Instituut, Veld, WerkKort } from '../shared/types.ts';
import { getal } from './delen.tsx';
import { useBreedte } from './grafiek.tsx';
import { Merk } from './metadata-beeld.tsx';
import { cn, Kop, Vlak } from './ui.tsx';

export interface TotaalRij { id: string; werk: WerkKort; per: Map<string, Veld> }
/** `opdrachtgever:Rijkswaterstaat` of `rubricering:Openbaar`: waarop de tabel is ingeperkt. */
export type Inperking = string;
export const past = (r: TotaalRij, k: Inperking): boolean => { const i = k.indexOf(':'), v = r.per.get(k.slice(0, i))?.waarde, w = k.slice(i + 1); return !v ? !w : k.startsWith('opdrachtgever:') ? opdrachtgevers(v).includes(w) : rubriek(v) === w; };

const RIJ = 24, GAT = 5, MEEST = 20;
const rapporten = (n: number) => `${getal(n)} ${n === 1 ? 'rapport' : 'rapporten'}`;
interface Kant { naam: string; /** banden, bepaalt de dikte */ n: number; /** verschillende rapporten */ uniek?: number; instituut?: Instituut; y: number; h: number }
/** Van opdrachtgever (links) naar uitgever (rechts); een band is zo dik als het aantal rapporten. */
export function Opdrachtstroom({ rijen, nu, kies }: { rijen: TotaalRij[]; nu: Inperking; kies: (k: Inperking) => void }) {
  const [ref, breed] = useBreedte<HTMLDivElement>(), [over, zet] = useState<string | null>(null);
  const { links, rechts, banden, hoog, zonder, DIK } = useMemo(() => {
    const paar = new Map<string, { van: string; naar: string; n: number }>(), l = new Map<string, number>(), r = new Map<string, { n: number; uniek: number; instituut?: Instituut }>();
    let zonder = 0;
    for (const x of rijen) {
      const v = x.per.get('opdrachtgever')?.waarde; if (!v) { zonder++; continue; }
      const u = x.werk.uitgever, naar = u.instituut ?? u.naam ?? 'niet vermeld', o = r.get(naar) ?? { n: 0, uniek: 0, instituut: u.instituut };
      o.uniek++; r.set(naar, o);
      for (const van of opdrachtgevers(v)) { const k = `${van}\n${naar}`, p = paar.get(k) ?? { van, naar, n: 0 }; p.n++; paar.set(k, p); l.set(van, (l.get(van) ?? 0) + 1); o.n++; }
    }
    // De lange staart van opdrachtgevers met een of twee publicaties past niet in beeld en zegt weinig: samen één band.
    const top = [...l].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MEEST), staart = new Set([...l.keys()].filter(n => !top.some(([m]) => m === n))), rest = `${getal(staart.size)} andere opdrachtgevers`;
    if (staart.size) { let n = 0; for (const [k, p] of [...paar]) if (staart.has(p.van)) { n += p.n; paar.delete(k); const m = `${rest}\n${p.naar}`, o = paar.get(m) ?? { van: rest, naar: p.naar, n: 0 }; o.n += p.n; paar.set(m, o); } top.push([rest, n]); }
    const totaal = top.reduce((n, [, x]) => n + x, 0), DIK = Math.min(8, Math.max(0.6, 620 / totaal));
    let y = 0;
    const links: Kant[] = top.map(([naam, n]) => { const h = Math.max(RIJ, n * DIK), k = { naam, n, y, h }; y += h + GAT; return k; }), hoog = y - GAT;
    // Rechts staat elke uitgever zo veel mogelijk tegenover zijn opdrachtgevers; dan kruisen de banden het minst.
    const midden = new Map(links.map(k => [k.naam, k.y + k.h / 2])), zwaarte = (naar: string) => { let s = 0, n = 0; for (const p of paar.values()) if (p.naar === naar) { s += midden.get(p.van)! * p.n; n += p.n; } return s / n; };
    const volgorde = [...r].map(([naam, o]) => ({ naam, ...o, h: Math.max(40, o.n * DIK), z: zwaarte(naam) })).sort((a, b) => a.z - b.z), ruim = (hoog - volgorde.reduce((n, o) => n + o.h, 0)) / Math.max(1, volgorde.length);
    let q = ruim / 2; const rechts: Kant[] = volgorde.map(o => { const k = { naam: o.naam, n: o.n, uniek: o.uniek, instituut: o.instituut, y: q, h: o.h }; q += o.h + ruim; return k; });
    const a = new Map(links.map(k => [k.naam, k.y + (k.h - k.n * DIK) / 2])), b = new Map(rechts.map(k => [k.naam, k.y + (k.h - k.n * DIK) / 2]));
    const banden = links.flatMap(k => rechts.flatMap(m => { const p = paar.get(`${k.naam}\n${m.naam}`); if (!p) return []; const y1 = a.get(p.van)!, y2 = b.get(p.naar)!; a.set(p.van, y1 + p.n * DIK); b.set(p.naar, y2 + p.n * DIK); return [{ ...p, y1, y2 }]; }));
    return { links, rechts, banden, hoog, zonder, DIK };
  }, [rijen]);
  const gekozen = nu.startsWith('opdrachtgever:') ? nu.slice(14) : '', aan = over ?? (gekozen || null), smal = breed > 0 && breed < 620, W = Math.max(90, breed - 250 - 190);
  const doe = (naam: string) => kies(gekozen === naam ? '' : `opdrachtgever:${naam}`);
  const bij = (naam: string) => ({ 'aria-pressed': gekozen === naam, onClick: () => doe(naam), onMouseEnter: () => zet(naam), onMouseLeave: () => zet(null), onFocus: () => zet(naam), onBlur: () => zet(null) });
  const d = (p: { n: number; y1: number; y2: number }) => { const t = p.n * DIK, m = W / 2; return `M0,${p.y1}C${m},${p.y1} ${m},${p.y2} ${W},${p.y2}V${p.y2 + t}C${m},${p.y2 + t} ${m},${p.y1 + t} 0,${p.y1 + t}Z`; };
  return (
    <Vlak><Kop onder="Van opdrachtgever naar uitgever, zoals het in de rapporten staat. Kies een naam om alleen die rapporten in de tabel te zien.">Wie laat onderzoek doen, en wie voert het uit</Kop>
      <div ref={ref}>{breed > 0 && (smal
        ? <ul className="flex flex-col">{links.map(k => <li key={k.naam}><button type="button" {...bij(k.naam)} className={cn('-mx-2 grid w-[calc(100%+16px)] cursor-pointer grid-cols-[minmax(0,1fr)_fit-content(56%)] items-center gap-3 rounded-[8px] px-2 py-1.5 text-left text-[13.5px] text-cine-fg hover:bg-cine-surface-2', gekozen === k.naam && 'bg-cine-surface-3')}><span>{k.naam}</span><span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">{banden.filter(p => p.van === k.naam).map(p => { const i = rechts.find(m => m.naam === p.naar)!.instituut; return <span key={p.naar} className="flex items-center gap-1 text-[12.5px] text-cine-fg-3 tabular-nums">{i ? <Merk naam={i} /> : p.naar}{p.n}</span>; })}</span></button></li>)}</ul>
        : <div className="grid" style={{ gridTemplateColumns: `250px ${W}px 190px`, height: hoog }}>
            <ul className="relative">{links.map(k => <li key={k.naam} className="absolute inset-x-0" style={{ top: k.y, height: k.h }}><button type="button" {...bij(k.naam)} className={cn('flex h-full w-full cursor-pointer items-center justify-end gap-2 rounded-l-[6px] pr-2.5 pl-1 text-right text-[13.5px] leading-tight text-cine-fg hover:bg-cine-surface-2', gekozen === k.naam && 'bg-cine-surface-3 font-medium', aan && aan !== k.naam && !banden.some(p => p.van === k.naam && p.naar === aan) && 'text-cine-fg-3')}><span className="min-w-0">{k.naam}</span><span className="w-[1.6em] shrink-0 text-[12.5px] text-cine-fg-3 tabular-nums">{k.n}</span></button></li>)}</ul>
            <svg width={W} height={hoog} aria-hidden="true" className="block">{banden.map(p => <path key={p.van + p.naar} d={d(p)} className={cn('stroom', aan && (aan === p.van || aan === p.naar) && 'aan', aan && aan !== p.van && aan !== p.naar && 'uit')} onMouseEnter={() => zet(p.van)} onMouseLeave={() => zet(null)} onClick={() => doe(p.van)}><title>{`${p.van}: ${rapporten(p.n)} van ${p.naar}`}</title></path>)}{links.map(k => <rect key={k.naam} x={0} y={k.y + (k.h - k.n * DIK) / 2} width={3} height={k.n * DIK} className="stroom-eind" />)}{rechts.map(k => <rect key={k.naam} x={W - 3} y={k.y + (k.h - k.n * DIK) / 2} width={3} height={k.n * DIK} className="stroom-eind" />)}</svg>
            <ul className="relative">{rechts.map(k => <li key={k.naam} onMouseEnter={() => zet(k.naam)} onMouseLeave={() => zet(null)} className="absolute inset-x-0 flex flex-col items-start justify-center gap-0.5 pl-3" style={{ top: k.y, height: k.h }}>{k.instituut ? <Merk naam={k.instituut} /> : <span className="text-[13.5px] leading-tight text-cine-fg">{k.naam}</span>}<span className="text-[12.5px] text-cine-fg-3">{rapporten(k.uniek!)}</span></li>)}</ul>
          </div>)}</div>
      <p className="klein-grijs mt-3">Schrijfwijzen van dezelfde organisatie zijn samengenomen. Een rapport met meer opdrachtgevers telt bij elk mee.{zonder > 0 && ` ${rapporten(zonder).replace(/^\w/, c => c.toUpperCase())} ${zonder === 1 ? 'noemt' : 'noemen'} geen opdrachtgever.`}</p>
    </Vlak>
  );
}

/** Welke rubricering rapporten zelf dragen. */
export function Rubricering({ rijen, nu, kies }: { rijen: TotaalRij[]; nu: Inperking; kies: (k: Inperking) => void }) {
  const tel = new Map<string, number>(); for (const r of rijen) { const k = r.per.has('rubricering') ? rubriek(r.per.get('rubricering')!.waarde) : ''; tel.set(k, (tel.get(k) ?? 0) + 1); }
  const l = [...tel].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1] - a[1]), max = Math.max(...tel.values()), dicht = tel.get('Vertrouwelijk') ?? 0;
  return (
    <Vlak><Kop onder="De rubricering die het rapport zelf noemt.">Hoe openbaar noemt het rapport zich</Kop>
      <ul>{l.map(([naam, n]) => { const k = `rubricering:${naam}`; return <li key={naam}><button type="button" aria-pressed={nu === k} onClick={() => kies(nu === k ? '' : k)} className={cn('-mx-2 grid w-[calc(100%+16px)] cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-[8px] px-2 py-2 text-left text-[13.5px] text-cine-fg hover:bg-cine-surface-2', nu === k && 'bg-cine-surface-3')}><span className={naam ? undefined : 'text-cine-fg-3'}>{naam || 'Niet vermeld'}</span><span className="text-[12.5px] text-cine-fg-3 tabular-nums">{n}</span><span className="staaf col-span-2 h-1.5!"><i style={{ width: `${(n / max) * 100}%`, ...(naam ? {} : { background: 'var(--cine-fg-4)' }) }} /></span></button></li>; })}</ul>
      {dicht > 0 && <p className="klein-grijs mt-3">{dicht === 1 ? 'Eén rapport noemt zich vertrouwelijk, maar staat' : `${dicht} rapporten noemen zich vertrouwelijk, maar staan`} wel openbaar op de site van het instituut.</p>}
    </Vlak>
  );
}
