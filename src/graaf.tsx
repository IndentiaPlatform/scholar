// De graafweergave: knopen en randen uit de ontologie, met wat er over de gekozen knoop bekend is. Elke soort ziet eruit als wat hij is:
// een publicatie heeft een omslag, een auteur initialen, een stelling haar oordeel. Dezelfde verbanden staan ook als lijst.
import { ArrowUpRight, ChartNoAxesGantt, CircleDot, Crosshair, Download, List, Map as Kaart, Maximize2, Minimize2, Network, Quote, Search, Workflow, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GEBIED, type Gebied } from '../shared/gebied.ts';
import { KNOOP, RAND, type Knoop, type KnoopSoort, type Rand, type RandSoort, type Samenhang } from '../shared/samenhang.ts';
import { Auteurteken, auteurKleur } from './auteurteken.tsx';
import { StatusLabel } from './delen.tsx';
import { maakOp, streeknamen, streken, type Vorm } from './graafopmaak.ts';
import { bewaarBeeld } from './graafuit.ts';
import type { VlakLijn } from './graaflijn.ts';
import { GraafVlak, useVlakmaat, type VlakKnoop } from './graafvlak.tsx';
import { GebiedTeken, Omslag } from './omslag.tsx';
import { VERF } from './patroon.ts';
import { auteurHref, begripHref, documentHref, href, navigate, stellingHref, termHref, werkHref } from './router.ts';
import { HERKOMST } from '../shared/duiding.ts';
import { Duid } from './duid.tsx';
import { cn, Keuze, Leeg } from './ui.tsx';

export const bronAdres = (iri: string) => href('/bron', { iri });
const deelId = (k: Knoop) => k.id.slice(k.id.indexOf(':') + 1);
export function knoopHref(k: Knoop, werk?: string): string | undefined {
  const id = deelId(k);
  return k.soort === 'publicatie' ? werkHref(id) : k.soort === 'begrip' ? termHref(id) : k.soort === 'onderwerp' ? begripHref(id) : k.soort === 'stelling' ? stellingHref(id) : k.soort === 'auteur' ? auteurHref(k.naam)
    : werk && (k.soort === 'hoofdstuk' || k.soort === 'uitspraak') ? k.pagina ? documentHref(werk, { p: k.pagina, c: k.soort === 'uitspraak' ? k.naam.replace(/…$/, '') : undefined }) : werkHref(werk) : undefined;
}
const inkorten = (t: string, m: number) => (t.length > m ? `${t.slice(0, m - 1).trimEnd()}…` : t);
/** "2 . Measurement setup" → nummer en titel. */
export const kopVan = (t: string): [string, string] => { const m = /^((?:\d+|[A-Z])(?:\s?\.\s?\d+)*)\s*[.:]?\s+(\S.*)$/.exec(t); return m && (/\d/.test(m[1]) || /^[A-Z]\s*\./.test(t)) ? [m[1].replace(/\s/g, ''), m[2]] : ['', t]; };
const OORDEEL: Record<string, string> = { ondersteund: 'var(--cine-positive)', 'zwak ondersteund': 'var(--cine-positive)', betwist: 'var(--cine-warning)', 'zwak weersproken': 'var(--cine-negative)', weerlegd: 'var(--cine-negative)' };
const kleurVan = (k: Knoop): string => (k.soort === 'publicatie' || k.soort === 'onderwerp' ? VERF[k.gebied ?? 'overig'][1] : k.soort === 'begrip' ? 'var(--graaf-blauw)' : k.soort === 'uitspraak' ? 'var(--graaf-paars)' : k.soort === 'stelling' ? OORDEEL[k.status ?? ''] ?? 'var(--cine-fg-3)' : k.soort === 'auteur' ? auteurKleur(k.naam) : 'var(--cine-accent)');
const omslagVan = (k: Knoop) => ({ id: deelId(k), gebied: k.gebied ?? 'overig', instituut: (k.instituut ?? 'TNO') as 'TNO', jaar: k.jaar ?? 0 });
const lijnVan = (r: Rand): VlakLijn => ({ id: r.id, van: r.van, naar: r.naar, naam: RAND[r.soort].naam, ...({ steunt: { kleur: 'var(--cine-positive)', dik: 2.6, pijl: true, stroomt: true }, weerspreekt: { kleur: 'var(--cine-negative)', dik: 2.6, pijl: true, streep: '7 6' }, 'verwijst-naar': { kleur: 'var(--cine-fg-3)', dik: 2, pijl: true }, 'lijkt-op': { dik: 1.6, streep: '1 6' }, omschrijft: { dik: 2.4 }, 'versie-van': { dik: 2.4 } } as Partial<Record<RandSoort, Partial<VlakLijn>>>)[r.soort] });

/** Een klein voorbeeld van de knoop, voor de legenda, de lijst en het paneel. */
export function Vormpje({ soort, k, className }: { soort: KnoopSoort; k?: Knoop; className?: string }) {
  if (k?.soort === 'publicatie') return <Omslag w={omslagVan(k)} stil className={cn('w-[15px]', className)} />;
  if (k?.soort === 'onderwerp') return <GebiedTeken gebied={k.gebied ?? 'overig'} className={cn('size-4', className)} />;
  if (k?.soort === 'auteur') return <span className={cn('auteurteken size-4 text-[0px]', className)} style={{ background: auteurKleur(k.naam) }} aria-hidden="true" />;
  return <span className={cn('vormpje', className)} data-soort={soort} aria-hidden="true">{soort === 'uitspraak' && <Quote />}</span>;
}

function KnoopBeeld({ k, tijd }: { k: Knoop; tijd: boolean }) {
  switch (k.soort) {
    case 'publicatie': return k.midden && !tijd ? <div className="k-midden"><Omslag w={omslagVan(k)} className="w-[100px]" /><b>{k.naam}</b><small>{k.onder}</small></div>
      : <div className="k-pub" data-midden={k.midden ? '' : undefined}><Omslag w={omslagVan(k)} stil className="w-[44px]" /><b>{k.label ?? k.onder}</b><span className="k-titel">{k.naam}<small>{k.onder}</small></span></div>;
    case 'hoofdstuk': { const [nr, t] = kopVan(k.naam); return <div className="k-deel" title={k.naam}>{nr && <i>{nr}</i>}<span>{t}</span></div>; }
    case 'begrip': return <div className="k-begrip" title={`${k.naam}, ${k.onder}`}><span>{k.naam}</span></div>;
    case 'onderwerp': return <div className="k-onderwerp" style={{ ['--v' as string]: VERF[k.gebied ?? 'overig'][0], ['--n' as string]: VERF[k.gebied ?? 'overig'][1] }}><GebiedTeken gebied={k.gebied ?? 'overig'} className="size-[22px]" /><span>{k.naam}</span></div>;
    case 'auteur': return <div className="k-auteur"><Auteurteken naam={k.naam} className="size-[24px]" /><span>{k.naam}</span></div>;
    case 'uitspraak': return <div className="k-uitspraak" title={k.naam}><Quote aria-hidden="true" /><span>{k.naam}</span></div>;
    case 'stelling': return <div className="k-stelling" style={{ ['--k' as string]: OORDEEL[k.status ?? ''] }} title={k.naam}>{k.status && <StatusLabel status={k.status} los />}<span>{k.naam}</span></div>;
  }
}

export function Graafbeeld({ data, werk, kop, meer, onKies, hoog = 'calc(100dvh - 190px)' }: { data: Samenhang; /** De publicatie waar het beeld over gaat, voor links naar de bladzijde. */ werk?: string; kop?: ReactNode; /** Laat ook zien wat er nu buiten valt. */ meer?: ReactNode; /** Een publicatie in het midden zetten. */ onKies?: (werk: string) => void; hoog?: string }) {
  const boom = data.knopen.some(k => k.midden) && !data.knopen.some(k => k.soort === 'publicatie' && !k.midden), kader = useRef<HTMLDivElement>(null), [vlak, maat] = useVlakmaat<HTMLDivElement>();
  const [keus, zetKeus] = useState<string | null>(null), [uit, zetUit] = useState<ReadonlySet<string>>(new Set()), [vorm, zetVorm] = useState<Vorm>(boom ? 'boom' : 'kaart'), [beeld, zetBeeld] = useState<'graaf' | 'lijst'>('graaf'), [vol, zetVol] = useState(false), [zoek, zetZoek] = useState<{ id: string; n: number } | null>(null);
  const per = useMemo(() => new Map(data.knopen.map(k => [k.id, k])), [data]);
  const soorten = useMemo(() => { const n = new Map<KnoopSoort, number>(); for (const k of data.knopen) n.set(k.soort, (n.get(k.soort) ?? 0) + 1); return [...n]; }, [data]), randSoorten = useMemo(() => { const n = new Map<RandSoort, number>(); for (const r of data.randen) n.set(r.soort, (n.get(r.soort) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); }, [data]);
  const opmaak = useMemo(() => (maat ? maakOp(data, vorm, maat.b, maat.h) : null), [data, vorm, maat]), streek = useMemo(() => streken(data), [data]);
  const knopen = useMemo<VlakKnoop[]>(() => data.knopen.map(k => ({ id: k.id, kleur: kleurVan(k), naam: `${KNOOP[k.soort].naam}: ${k.naam}${k.onder ? `, ${k.onder}` : ''}`, midden: k.midden, ...((k.soort === 'publicatie' || k.soort === 'onderwerp') && streek.has(k.id) ? { gloed: VERF[streek.get(k.id)!][1] } : {}) })), [data, streek]);
  const namen = useMemo(() => (opmaak && vorm === 'kaart' ? streeknamen(data, opmaak.plek).map(s => ({ ...s, naam: GEBIED[s.g].naam, kleur: VERF[s.g][1] })) : undefined), [data, opmaak, vorm]);
  const gebieden = useMemo(() => { const n = new Map<Gebied, number>(); for (const k of data.knopen) if (k.soort === 'publicatie' && k.gebied) n.set(k.gebied, (n.get(k.gebied) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); }, [data]);
  const lijnen = useMemo(() => data.randen.filter(r => !uit.has(`rand:${r.soort}`)).map(lijnVan), [data, uit]);
  // Wat de lezer uitzet, en wat daardoor nergens meer aan vastzit.
  const weg = useMemo(() => { const w = new Set(data.knopen.filter(k => uit.has(k.soort)).map(k => k.id)); if (!uit.size) return w; const vast = new Set(data.randen.filter(r => !uit.has(`rand:${r.soort}`) && !w.has(r.van) && !w.has(r.naar)).flatMap(r => [r.van, r.naar])), had = new Set(data.randen.flatMap(r => [r.van, r.naar])); for (const k of data.knopen) if (!k.midden && had.has(k.id) && !vast.has(k.id)) w.add(k.id); return w; }, [data, uit]);
  useEffect(() => { zetKeus(null); zetVorm(boom ? 'boom' : 'kaart'); }, [data, boom]);
  useEffect(() => { const f = () => zetVol(document.fullscreenElement === kader.current); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);

  const wissel = (s: string) => zetUit(o => { const n = new Set(o); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const teken = useCallback((id: string) => { const k = per.get(id); return k ? <KnoopBeeld k={k} tijd={vorm === 'tijd'} /> : null; }, [per, vorm]);
  const open = useCallback((id: string) => { const k = per.get(id); if (k?.soort === 'publicatie' && onKies && !k.midden) return onKies(deelId(k)); const h = k && knoopHref(k, werk); if (h) navigate(h); }, [per, onKies, werk]);
  const gekozen = keus ? per.get(keus) : undefined, nietIn = Object.entries(data.weggelaten).filter(([, n]) => n > 0);
  if (data.knopen.length < 2) return <Leeg icoon={<Network />}><p>Van deze publicatie zijn geen verbanden bekend.</p></Leeg>;
  return (
    <div ref={kader} className="graafkader" style={vol ? undefined : { height: hoog }}>
      <div className="graafbalk">
        {kop}
        <Keuze label="Weergave" waarde={beeld} kies={zetBeeld} opties={[['graaf', <span key="g" className="graafoptie" title="Graaf"><Network aria-hidden="true" /><span>Graaf</span></span>], ['lijst', <span key="l" className="graafoptie" title="Lijst"><List aria-hidden="true" /><span>Lijst</span></span>]]} />
        {beeld === 'graaf' && <Keuze label="Opmaak" waarde={vorm} kies={zetVorm} opties={[boom ? ['boom', <span key="b" className="graafoptie" title="Boom"><Workflow aria-hidden="true" /><span>Boom</span></span>] : ['kaart', <span key="k" className="graafoptie" title="Kaart"><Kaart aria-hidden="true" /><span>Kaart</span></span>], ['ringen', <span key="r" className="graafoptie" title="Ringen"><CircleDot aria-hidden="true" /><span>Ringen</span></span>], ...(boom ? [] : [['tijd', <span key="t" className="graafoptie" title="Tijdlijn"><ChartNoAxesGantt aria-hidden="true" /><span>Tijdlijn</span></span>] as const])]} />}
        <span className="ml-auto flex items-center gap-0.5">
          <span className="graafzoek"><Search aria-hidden="true" /><select aria-label="Zoek een knoop" value={keus ?? ''} onChange={e => { const id = e.target.value || null; zetKeus(id); if (id) zetZoek(o => ({ id, n: (o?.n ?? 0) + 1 })); }}>
            <option value="">Zoek een knoop…</option>{soorten.map(([s]) => <optgroup key={s} label={KNOOP[s].meer}>{data.knopen.filter(k => k.soort === s).sort((a, b) => a.naam.localeCompare(b.naam, 'nl')).map(k => <option key={k.id} value={k.id}>{inkorten(k.naam, 90)}</option>)}</optgroup>)}
          </select></span>
          {beeld === 'graaf' && opmaak && <IcoonKnop naam="Bewaar als afbeelding" doe={() => void bewaarBeeld(kader.current!, data, opmaak, vorm, lijnen, knopen, weg)}><Download /></IcoonKnop>}
          <IcoonKnop naam={vol ? 'Volledig scherm sluiten' : 'Volledig scherm'} doe={() => void (vol ? document.exitFullscreen() : kader.current?.requestFullscreen())}>{vol ? <Minimize2 /> : <Maximize2 />}</IcoonKnop>
        </span>
      </div>
      <div className="graafvlak" ref={vlak}>
        {beeld === 'lijst' ? <Verbanden data={data} per={per} uit={uit} kies={zetKeus} keus={keus} />
          : opmaak && <GraafVlak opmaak={opmaak} vorm={vorm} knopen={knopen} lijnen={lijnen} beeld={teken} keus={keus} kies={zetKeus} dubbel={open} weg={weg} streken={namen} zoek={zoek} paneel={gekozen && (maat?.b ?? 0) > 700 ? 350 : 0} naam={`Graaf met ${data.knopen.length} knopen en ${data.randen.length} verbanden. Kies Lijst voor dezelfde verbanden als tekst.`} />}
        {gekozen && <Paneel k={gekozen} data={data} per={per} werk={werk} kies={zetKeus} onKies={onKies} />}
      </div>
      <div className="graafvoet">
        <div role="group" aria-label="Soorten knopen" className="contents">{soorten.map(([s, n]) => <button key={s} type="button" aria-pressed={!uit.has(s)} title={`${KNOOP[s].uitleg} ${KNOOP[s].klasse}`} onClick={() => wissel(s)} className="graafkeus"><Vormpje soort={s} />{n} {n === 1 ? KNOOP[s].naam.toLowerCase() : KNOOP[s].meer}</button>)}</div>
        <i className="graafscheiding" aria-hidden="true" />
        <div role="group" aria-label="Soorten verbanden" className="contents">{randSoorten.map(([s, n]) => <button key={s} type="button" aria-pressed={!uit.has(`rand:${s}`)} title={RAND[s].eigenschap} onClick={() => wissel(`rand:${s}`)} className="graafkeus"><i className="graaflijn" data-soort={s} aria-hidden="true" />{RAND[s].naam} {n}</button>)}</div>
        {((gebieden.length > 1 && vorm !== 'kaart') || nietIn.length > 0) && <p className="flex basis-full flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-cine-fg-3">{gebieden.length > 1 && vorm !== 'kaart' && gebieden.map(([g]) => <span key={g} className="inline-flex items-center gap-1.5"><GebiedTeken gebied={g} className="size-4" />{GEBIED[g].naam}</span>)}{nietIn.length > 0 && <span>Niet in beeld: {nietIn.map(([s, n]) => `${n} ${n === 1 ? KNOOP[s as KnoopSoort].naam.toLowerCase() : KNOOP[s as KnoopSoort].meer}`).join(', ')}. {meer}</span>}</p>}
      </div>
    </div>
  );
}
const IcoonKnop = ({ naam, doe, children }: { naam: string; doe: () => void; children: ReactNode }) => <button type="button" className="icoonknop [&_svg]:size-4" aria-label={naam} title={naam} onClick={doe}>{children}</button>;

function Paneel({ k, data, per, werk, kies, onKies }: { k: Knoop; data: Samenhang; per: Map<string, Knoop>; werk?: string; kies: (id: string | null) => void; onKies?: (werk: string) => void }) {
  const groepen = new Map<string, { r: Rand; k: Knoop }[]>(), h = knoopHref(k, werk);
  for (const r of data.randen) if (r.van === k.id || r.naar === k.id) { const n = r.van === k.id ? RAND[r.soort].naam : RAND[r.soort].terug, l = groepen.get(n) ?? []; l.push({ r, k: per.get(r.van === k.id ? r.naar : r.van)! }); groepen.set(n, l); }
  return (
    <aside className="graafpaneel" aria-label="Gekozen knoop">
      <div className="flex items-start gap-3">
        {k.soort === 'publicatie' ? <Omslag w={omslagVan(k)} stil className="w-[52px]" /> : k.soort === 'auteur' ? <Auteurteken naam={k.naam} className="size-10 text-[14px]" /> : k.soort === 'onderwerp' ? <GebiedTeken gebied={k.gebied ?? 'overig'} className="size-10" /> : null}
        <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 text-[12.5px] text-cine-fg-3">{KNOOP[k.soort].naam}{k.onder ? `, ${k.onder}` : ''}{k.status && <StatusLabel status={k.status} />}</p><h3 className="mt-0.5 text-[15.5px] leading-snug font-semibold text-cine-fg">{k.soort === 'uitspraak' ? `“${k.naam}”` : k.naam}</h3></div>
        <IcoonKnop naam="Sluiten" doe={() => kies(null)}><X /></IcoonKnop>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px]">
        {h && <a href={h} className="tekstknop"><ArrowUpRight size={14} aria-hidden="true" />{k.soort === 'uitspraak' || k.soort === 'hoofdstuk' ? 'Lees op de bladzijde' : 'Openen'}</a>}
        {k.soort === 'publicatie' && onKies && !k.midden && <button type="button" className="tekstknop" onClick={() => onKies(deelId(k))}><Crosshair size={14} aria-hidden="true" />Zet in het midden</button>}
        <a href={bronAdres(k.iri)} className="tekstknop"><Network size={14} aria-hidden="true" />RDF</a>
      </p>
      {[...groepen].map(([naam, l]) => (
        <section key={naam}><h4 className="mb-1 text-[12.5px] font-semibold text-cine-fg-3">{l[0]!.r.soort === 'lijkt-op' ? <Duid d={HERKOMST.lijktOp}>{naam}</Duid> : naam} ({l.length})</h4>
          <ul className="flex flex-col">{l.slice(0, 40).map(({ r, k: b }) => <li key={r.id} className="border-t border-cine-line py-1.5 first:border-0"><button type="button" className="flex w-full cursor-pointer items-start gap-2 text-left text-[13.5px] leading-snug text-cine-fg-2 hover:text-cine-accent" onClick={() => kies(b.id)}><Vormpje soort={b.soort} k={b} className="mt-0.5" /><span className="min-w-0">{inkorten(b.naam, 150)}{b.soort === 'publicatie' && b.onder && <span className="text-cine-fg-3"> ({b.onder})</span>}</span></button>
            {r.citaat && <Vindplek r={r} k={k} b={b} werk={werk} />}</li>)}</ul></section>
      ))}
    </aside>
  );
}
/** Het citaat waar een verband op rust, met een link naar de bladzijde. */
function Vindplek({ r, k, b, werk }: { r: Rand; k: Knoop; b: Knoop; werk?: string }) {
  const w = [k, b].find(x => x.soort === 'publicatie'), id = w ? deelId(w) : werk;
  return <p className="mt-1 ml-5.5 border-l-2 border-cine-line-strong pl-2 text-[12.5px] leading-snug text-cine-fg-3">{r.citaat}{id && !!r.pagina && <> <a className="text-cine-accent hover:underline" href={documentHref(id, { p: r.pagina, c: r.citaat?.replace(/…$/, '') })}>p. {r.pagina}</a></>}</p>;
}
function Verbanden({ data, per, uit, kies, keus }: { data: Samenhang; per: Map<string, Knoop>; uit: ReadonlySet<string>; kies: (id: string) => void; keus: string | null }) {
  const l = data.randen.filter(r => !uit.has(`rand:${r.soort}`) && !uit.has(per.get(r.van)!.soort) && !uit.has(per.get(r.naar)!.soort) && (!keus || r.van === keus || r.naar === keus));
  const cel = (id: string) => { const k = per.get(id)!; return <button type="button" className="flex cursor-pointer items-start gap-2 text-left hover:text-cine-accent" onClick={() => kies(id)}><Vormpje soort={k.soort} k={k} className="mt-0.5" /><span>{inkorten(k.naam, 160)}</span></button>; };
  return <div className="h-full overflow-auto bg-cine-surface p-1" tabIndex={0} role="region" aria-label="Verbanden als lijst"><table className="graaftabel"><thead><tr><th>Van</th><th>Verband</th><th>Naar</th><th>Pagina</th></tr></thead><tbody>{l.map(r => <tr key={r.id}><td>{cel(r.van)}</td><td title={RAND[r.soort].eigenschap}>{RAND[r.soort].naam}</td><td>{cel(r.naar)}</td><td className="num">{r.pagina || ''}</td></tr>)}</tbody></table></div>;
}
