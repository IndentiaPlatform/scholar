import { useLayoutEffect, useRef, useState } from 'react';
import { kaal, zinnenVan } from '../../shared/wiki.ts';
import { useTitel } from '../delen.tsx';
import { navigate, updateQuery, useLocation } from '../router.ts';
import { cn, Keuze, Kies, Leeg, Vlak } from '../ui.tsx';
import { aantal, Citaat, titelVan, useBreed, useWiki, zinHref } from './delen.tsx';

const kort = (t: string, m: number) => (t.length > m ? `${t.slice(0, m - 1).trimEnd()}…` : t);
export function GraafDeel() {
  // Zonder keuze begint de graaf bij het artikel met de meeste verbanden.
  const { w } = useWiki(), graad = (id: string) => w.relaties.filter(r => r.van === id || r.naar === id).length, { query } = useLocation(), laag = query.get('laag') === 'bewijs' ? 'bewijs' : 'artikelen', a = w.paginas.find(p => p.id === query.get('artikel')) ?? [...w.paginas].sort((x, y) => graad(y.id) - graad(x.id))[0];
  useTitel('Graaf · Wiki');
  if (!a) return <Leeg><p>Zodra er een artikel is, staan hier de verbanden.</p></Leeg>;
  const veel = w.paginas.length + w.gewenst.length > 8;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3"><Keuze label="Wat toont de graaf" waarde={laag} kies={v => updateQuery({ laag: v === 'bewijs' ? v : null }, { replace: true })} opties={[['artikelen', 'Artikelen'], ['bewijs', 'Bewijs per zin']]} />
        {(laag === 'bewijs' || veel) && <Kies label="Artikel" value={a.id} onChange={e => updateQuery({ artikel: e.target.value }, { replace: true })}>{w.paginas.map(p => <option key={p.id} value={p.id}>{p.titel}</option>)}</Kies>}</div>
      {laag === 'bewijs' ? <Bewijs key={a.id} artikel={a.id} /> : <Artikelen hier={a.id} />}
    </div>
  );
}
/** Tot acht artikelen staat alles in beeld. Daarboven toont de graaf het gekozen artikel met zijn buren. */
function Artikelen({ hier }: { hier: string }) {
  const { w } = useWiki(), [ref, breed] = useBreed<HTMLDivElement>(600), [rand, zet] = useState<string | null>(null);
  let knopen: { id: string; titel: string; n?: number }[] = [...w.paginas.map(p => ({ id: p.id, titel: p.titel, n: zinnenVan(p).length })), ...w.gewenst], randen = w.relaties;
  if (knopen.length > 8) { const bij = new Set([hier, ...randen.filter(r => r.van === hier || r.naar === hier).flatMap(r => [r.van, r.naar])]); knopen = knopen.filter(k => bij.has(k.id)); randen = randen.filter(r => bij.has(r.van) && bij.has(r.naar)); }
  const B = breed ? 760 : 350, H = Math.max(breed ? 400 : 420, knopen.length * (breed ? 52 : 74)), b = breed ? 194 : 142;
  // Op een ellips snijden de lijnen geen kaders. Het midden blijft vrij voor de bijschriften.
  const P = Object.fromEntries(knopen.map((k, i) => { const h = -Math.PI / 2 - Math.PI / knopen.length + (i * 2 * Math.PI) / knopen.length; return [k.id, knopen.length === 1 ? [B / 2, H / 2] : [B / 2 + (B / 2 - b / 2 - 4) * Math.cos(h), H / 2 + (H / 2 - 34) * Math.sin(h)]]; }));
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
      <Vlak className="p-3!"><div ref={ref}><svg viewBox={`0 0 ${B} ${H}`} className="wiki-graaf w-full" role="img" aria-label={`${knopen.length} artikelen en ${randen.length} verbanden. De lijst ernaast toont dezelfde verbanden.`}>
        <defs><marker id="wiki-pijl" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="context-stroke" /></marker></defs>
        {randen.map((r, i) => { const [x, y] = P[r.van], [u, v] = P[r.naar], dx = u - x, dy = v - y, f = Math.min(Math.abs((b / 2 + 5) / (dx || 1e-6)), Math.abs(31 / (dy || 1e-6))), x1 = x + dx * f, y1 = y + dy * f, x2 = u - dx * f, y2 = v - dy * f; return (
          <g key={r.id} className={cn('rand', rand === r.id && 'aan')} onClick={() => zet(o => (o === r.id ? null : r.id))}><line x1={x1} y1={y1} x2={x2} y2={y2} markerEnd="url(#wiki-pijl)" /><line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: 'transparent', strokeWidth: 18 }} /><text x={x1 + (x2 - x1) * .42} y={y1 + (y2 - y1) * .42 + 4} textAnchor="middle">{breed ? kort(r.soort, 26) : i + 1}</text></g>
        ); })}
        {knopen.map(k => { const [x, y] = P[k.id], gat = k.n === undefined; return (
          <g key={k.id} className={cn('knoop', gat && 'gat', k.id === hier && 'hier')} onClick={gat ? undefined : () => navigate(zinHref(k.id))}><title>{k.titel}</title><rect x={x - b / 2} y={y - 26} width={b} height={52} rx={9} /><text x={x} y={y - 2} textAnchor="middle" style={breed ? undefined : { fontSize: 12.5 }}>{kort(k.titel, breed ? 23 : 18)}</text><text className="sub" x={x} y={y + 15} textAnchor="middle">{gat ? 'nog geen artikel' : aantal(k.n!, 'zin', 'zinnen')}</text></g>
        ); })}
      </svg></div></Vlak>
      <Vlak><h2 className="mb-2 text-[15px] font-semibold">Verbanden</h2>{randen.length === 0 && <p className="text-[14px] text-cine-fg-3">Er zijn nog geen verbanden goedgekeurd.</p>}
        <ol className="flex flex-col">{randen.map((r, i) => <li key={r.id} className="border-t border-cine-line first:border-t-0"><button type="button" aria-expanded={rand === r.id} onClick={() => zet(o => (o === r.id ? null : r.id))} className={cn('flex w-full cursor-pointer gap-3 py-2.5 text-left text-[14px] leading-snug text-cine-fg-2', rand === r.id && 'text-cine-fg')}><span className="w-4 shrink-0 text-cine-fg-3 tabular-nums">{i + 1}</span><span><strong className="font-medium text-cine-fg">{titelVan(w, r.van)}</strong> {r.soort} <strong className="font-medium text-cine-fg">{titelVan(w, r.naar)}</strong></span></button>
          {rand === r.id && <div className="flex flex-col gap-3 pb-3 pl-7">{r.claims.map(c => <Citaat key={c} id={c} />)}</div>}</li>)}</ol></Vlak>
    </div>
  );
}
/** Links de zinnen, rechts de publicaties waarop ze steunen, met een draad ertussen. */
function Bewijs({ artikel }: { artikel: string }) {
  const { w } = useWiki(), [ref, breed] = useBreed<HTMLDivElement>(560), [draad, zet] = useState<string | null>(null), [lijnen, zetLijnen] = useState<{ d: string; z: string; w: string }[]>([]), kader = useRef<HTMLDivElement>(null);
  const zinnen = zinnenVan(w.paginas.find(p => p.id === artikel)!).filter(z => z.claims.length), van = (z: (typeof zinnen)[number]) => [...new Set(z.claims.flatMap(c => w.claims[c]?.werk ?? []))], werken = [...new Set(zinnen.flatMap(van))];
  useLayoutEffect(() => {
    const k = kader.current; if (!k) return;
    const teken = () => { const o = k.getBoundingClientRect(), plek = (id: string) => k.querySelector(`[data-draad="${CSS.escape(id)}"]`)!.getBoundingClientRect(); zetLijnen(zinnen.flatMap(z => van(z).map(x => { const a = plek(z.id), c = plek(x), x1 = a.right - o.left, x2 = c.left - o.left, y1 = a.top + a.height / 2 - o.top, y2 = c.top + c.height / 2 - o.top, m = (x1 + x2) / 2; return { z: z.id, w: x, d: `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}` }; }))); };
    const r = new ResizeObserver(teken); r.observe(k); teken(); return () => r.disconnect();
  }, [artikel, w]); // eslint-disable-line react-hooks/exhaustive-deps
  const raakt = (id: string) => draad !== null && (draad === id || lijnen.some(l => (l.z === draad && l.w === id) || (l.w === draad && l.z === id)));
  const knop = (id: string, t: string) => <li key={id}><button type="button" data-draad={id} aria-pressed={draad === id} onClick={() => zet(o => (o === id ? null : id))} className={cn('w-full cursor-pointer rounded-[8px] border border-cine-line bg-cine-surface px-3 py-2 text-left text-[13.5px] leading-snug text-cine-fg-2 hover:border-cine-line-strong', raakt(id) && 'border-cine-accent text-cine-fg')}>{t}</button></li>;
  return (
    <div ref={ref}><p className="mb-3 text-[14px] text-cine-fg-3">Links de zinnen, rechts de publicaties waarop ze steunen. Kies er een om de draden te volgen.</p>
      <div ref={kader} className={cn('relative grid items-center', breed ? 'grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-x-24' : 'grid-cols-2 gap-x-8')}><svg className="wiki-draden" aria-hidden="true">{lijnen.map((l, i) => <path key={i} d={l.d} className={draad !== null && (l.z === draad || l.w === draad) ? 'aan' : undefined} />)}</svg>
        <ol className="flex flex-col gap-2">{zinnen.map(z => knop(z.id, kaal(z.tekst)))}</ol><ol className="flex flex-col gap-3">{werken.map(x => knop(x, `${w.werken[x]?.instituut} ${w.werken[x]?.jaar}, ${w.werken[x]?.titel}`))}</ol></div></div>
  );
}
