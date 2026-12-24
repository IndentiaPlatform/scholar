// Losse RDF als graaf: adressen zijn knopen, eigenschappen de lijnen. Getallen en teksten staan in het paneel, niet als knoop.
import { ArrowUpRight, Waypoints, X } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { verkort, type RdfTerm, type Tripel } from '../shared/rdf-tekst.ts';
import { maakNet } from './graafopmaak.ts';
import { GraafVlak, useVlakmaat } from './graafvlak.tsx';
import { hash } from './patroon.ts';
import { navigate } from './router.ts';
import { bronHrefVan, Regel } from './rdf.tsx';
import { Leeg } from './ui.tsx';

const MAX = 260, kort = (t: string, n = 58) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
// Elke klasse een eigen kleur, zodat gelijke dingen er gelijk uitzien. De naam van de klasse staat er altijd bij.
const TINT = ['var(--r1)', 'var(--r7)', 'var(--r3)', 'var(--r5)', 'var(--r2)', 'var(--r4)', 'var(--r6)'] as const, tint = (k?: string) => (k ? TINT[hash(k) % TINT.length] : 'var(--cine-fg-3)');
export function Tripelbeeld({ l, namen = {}, midden, hoog = 'min(68dvh, 720px)' }: { l: Tripel[]; namen?: Record<string, string>; midden?: string; hoog?: string }) {
  const [vlak, maat] = useVlakmaat<HTMLDivElement>(), [keus, zet] = useState<string | null>(null);
  const { knopen, randen, weg } = useMemo(() => {
    const k = new Map<string, { id: string; klasse?: string }>(), r: { id: string; van: string; naar: string; p: string; genoemd?: boolean }[] = [], id = (t: RdfTerm) => (t.soort === 'iri' ? t.waarde : t.soort === 'leeg' ? `_:${t.waarde}` : null);
    const voeg = (x: string) => { if (!k.has(x)) k.set(x, { id: x }); };
    const rand = (s: RdfTerm, p: RdfTerm, o: RdfTerm, genoemd = false) => { const a = id(s), b = id(o), e = id(p); if (a && b && e) { voeg(a); voeg(b); r.push({ id: `r${r.length}`, van: a, naar: b, p: e, ...(genoemd ? { genoemd } : {}) }); } };
    for (const { s, p, o } of l) {
      if (verkort((p as { waarde: string }).waarde) === 'rdf:type' && o.soort === 'iri') { const a = id(s); if (a) { voeg(a); k.get(a)!.klasse ??= verkort(o.waarde) ?? o.waarde; } continue; }
      if (o.soort === 'tripel') { rand(o.s, o.p, o.o, true); const a = id(s), b = id(o.s); if (a && b) { voeg(a); r.push({ id: `r${r.length}`, van: a, naar: b, p: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies' }); } continue; }
      rand(s, p, o);
    }
    const over = r.slice(0, MAX), bij = new Set(over.flatMap(x => [x.van, x.naar])); if (midden) bij.add(midden);
    return { knopen: [...k.values()].filter(x => bij.has(x.id)), randen: over, weg: r.length - over.length };
  }, [l, midden]);
  const beelden = useMemo(() => new Map(knopen.map(k => {
    const naam = kort(namen[k.id] ?? verkort(k.id) ?? decodeURIComponent(k.id.split(/[/#]/).filter(Boolean).slice(-2).join('/'))), klasse = k.klasse && kort(k.klasse, 26), t = naam.length > 26 ? 2 : 1;
    return [k.id, { ...k, naam, klasse, b: Math.min(214, Math.max(76, Math.max(Math.ceil(naam.length / t) * 7.4 + (t > 1 ? 22 : 0), (klasse?.length ?? 0) * 6.7) + 30)), h: 16 + t * 16.5 + (klasse ? 15 : 0), midden: k.id === midden }] as const;
  })), [knopen, namen, midden]);
  const opmaak = useMemo(() => (maat && knopen.length > 1 ? maakNet([...beelden.values()], randen, maat.b, maat.h) : null), [beelden, randen, maat, knopen]);
  const vlakKnopen = useMemo(() => [...beelden.values()].map(k => ({ id: k.id, naam: k.klasse ? `${k.naam}, ${k.klasse}` : k.naam, kleur: k.midden ? 'var(--cine-accent)' : tint(k.klasse), midden: k.midden })), [beelden]);
  const lijnen = useMemo(() => randen.map(r => ({ id: r.id, van: r.van, naar: r.naar, naam: kort(namen[r.p] ?? verkort(r.p) ?? r.p, 40), pijl: true, dik: 1.6, ...(r.genoemd ? { streep: '5 5' } : {}) })), [randen, namen]);
  const teken = useCallback((id: string) => { const k = beelden.get(id); return k ? <div className="k-adres" data-midden={k.midden ? '' : undefined} data-bekend={k.klasse && !k.midden ? '' : undefined} style={{ ['--k' as string]: tint(k.klasse) }} title={id}><b>{k.naam}</b>{k.klasse && <small>{k.klasse}</small>}</div> : null; }, [beelden]);
  const open = useCallback((id: string) => { if (/^https?:/.test(id)) navigate(bronHrefVan(id)); }, []);
  const feiten = useMemo(() => { const per = new Map<string, RdfTerm[]>(); for (const t of l) if (keus && (t.s.soort === 'iri' ? t.s.waarde : t.s.soort === 'leeg' ? `_:${t.s.waarde}` : '') === keus) { const p = (t.p as { waarde: string }).waarde; per.set(p, [...(per.get(p) ?? []), t.o]); } return [...per]; }, [l, keus]);
  if (knopen.length < 2) return <Leeg icoon={<Waypoints />}><p>Deze feiten bestaan alleen uit tekst en getallen; er valt niets te verbinden. Kies Feiten.</p></Leeg>;
  return (
    <div className="graafkader" style={{ height: hoog }}>
      <div className="graafvlak" ref={vlak}>
        {opmaak && <GraafVlak opmaak={opmaak} vorm="kaart" knopen={vlakKnopen} lijnen={lijnen} beeld={teken} keus={keus} kies={zet} dubbel={open} benoem={randen.length <= 45} paneel={keus && (maat?.b ?? 0) > 700 ? 350 : 0} naam={`Graaf met ${knopen.length} adressen. Kies Feiten voor dezelfde gegevens als tekst.`} />}
        {keus && <aside className="graafpaneel" aria-label="Gekozen adres"><div className="flex items-start justify-between gap-3"><h3 className="min-w-0 text-[15px] leading-snug font-semibold break-words">{namen[keus] ?? verkort(keus) ?? keus}</h3><button type="button" className="icoonknop [&_svg]:size-4" aria-label="Sluiten" title="Sluiten" onClick={() => zet(null)}><X /></button></div><p className="font-mono text-[12px] break-all text-cine-fg-3">{keus}</p>{/^https?:/.test(keus) && <a className="tekstknop" href={bronHrefVan(keus)}><ArrowUpRight size={14} aria-hidden="true" />Alles over dit adres</a>}{feiten.length > 0 && <div className="rdf-onderwerp"><dl>{feiten.map(([p, o]) => <Regel key={p} p={p} o={o} namen={namen} />)}</dl></div>}</aside>}
      </div>
      <div className="graafvoet"><p className="text-[12.5px] text-cine-fg-3">Klik voor de feiten, dubbelklik om het adres te openen. Een stippellijn is een verband dat wordt genoemd en niet beweerd.{weg > 0 && ` Nog ${weg} verbanden passen niet in dit beeld.`}</p></div>
    </div>
  );
}
