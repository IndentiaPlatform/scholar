// Twee soorten begrippen: wat Lexicon uit de rapporten haalde, met de uitleg die daar staat, en de vaste lijst waarmee
// Scholar zoekt. Per begrip zijn de verklaringen van verschillende rapporten naast elkaar te lezen.
import { ArrowRight, BookOpen, FileSearch, MessagesSquare, Search, Share2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GEBIED_ICOON } from '../omslag.tsx';
import { gebiedVanBegrip } from '../../shared/gebied.ts';
import { Band } from '../band.tsx';
import { soortVan } from '../../shared/soort.ts';
import type { Begrip, Term, TermKort, WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Begrippen, getal, Haal, Instituutnaam, Jaren, useTitel, Vindplaats, WerkKlein, WerkRegel } from '../delen.tsx';
import { basePath, begripHref, href, navigate, stellingHref, termHref, updateQuery, useLocation, werkHref } from '../router.ts';
import { MetTerm, TermRij, UitlegLabel, type TermCijfers } from '../termen.tsx';
import { HERKOMST } from '../../shared/duiding.ts';
import { Duidlabel } from '../duid.tsx';
import { cn, invoer, Keuze, Kop, Leeg, LinkKnop, Tabs, Vlak } from '../ui.tsx';
import { InWiki } from '../wiki/bij.tsx';
import { assistentHref } from './assistent.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { Bladeren } from './zoeken.tsx';

export type { TermCijfers };
type MetAantal = Begrip & { aantal: number };
interface TermenAntwoord { cijfers: TermCijfers; totaal: number; pagina: number; per: number; letters: { letter: string; aantal: number }[]; termen: TermKort[]; werken: Record<string, WerkKort> }

export function BegrippenPagina() {
  useTitel('Begrippen');
  const { query } = useLocation(), vast = query.get('lijst') === 'vast';
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={BookOpen} patroon="mens" titel="Begrippen">{vast ? 'Zoekt u op “windpark”, dan vindt Scholar ook “wind farm”. Dat komt door deze lijst, waarin Nederlandse en Engelse woorden aan hetzelfde begrip hangen.' : 'Vaktaal uit de gelezen rapporten, met de betekenis erbij. Bij elk begrip ziet u of het rapport het zelf uitlegt of dat een taalmodel het omschreef.'}</Band>
      <Tabs label="Soort begrippen" items={[{ naam: 'Uit de rapporten', href: href('/begrippen'), nu: !vast }, { naam: 'Vaste begrippenlijst', href: href('/begrippen', { lijst: 'vast' }), nu: vast }]} />
      {vast ? <VasteLijst /> : <Woordenboek query={query} />}
    </div>
  );
}

const ALLEEN = ['', 'letterlijk', 'meer', 'afkorting'] as const;
function Woordenboek({ query }: { query: URLSearchParams }) {
  const q = query.get('q') ?? '', [f, zet] = useState(q), alleen = (ALLEEN as readonly string[]).includes(query.get('alleen') ?? '') ? (query.get('alleen') ?? '') as (typeof ALLEEN)[number] : '', letter = query.get('letter') ?? '', werk = query.get('werk') ?? '';
  useEffect(() => zet(q), [q]);
  useEffect(() => { if (f.trim() === q) return; const t = setTimeout(() => updateQuery({ q: f.trim(), pagina: undefined, letter: undefined }, { replace: true }), 220); return () => clearTimeout(t); }, [f, q]);
  const staat = useApi<TermenAntwoord>(`/termen?${query}`);
  return (
    <Haal staat={staat} wat="Begrippen laden">{d => { const c = d.cijfers; return (
      <div className="flex flex-col gap-4">
        <Vlak className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-[230px] flex-1 lg:max-w-[380px]"><span className="sr-only">Zoek een begrip</span><Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-cine-fg-3" aria-hidden="true" /><input type="search" className={cn(invoer, 'h-10 pl-9')} value={f} placeholder="Zoek een begrip of afkorting" onChange={e => zet(e.target.value)} /></label>
            <Keuze label="Welke begrippen" waarde={alleen} kies={v => updateQuery({ alleen: v, pagina: undefined, letter: undefined })} opties={[['', <>Alle {!werk && <Getal n={query.get('alles') === '1' || q ? c.termen : c.kern} />}</>], ['letterlijk', <>Door het rapport uitgelegd {!werk && <Getal n={c.letterlijk} />}</>], ['meer', <>In meer rapporten {!werk && <Getal n={c.meer} />}</>], ['afkorting', <>Afkortingen {!werk && <Getal n={c.afkortingen} />}</>]]} />
          </div>
          <nav aria-label="Beginletter" className="flex flex-wrap gap-0.5">{[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'].map(l => { const n = d.letters.find(x => x.letter === l)?.aantal; return <button key={l} type="button" disabled={!n} aria-pressed={letter === l} title={n ? `${n} begrippen` : undefined} onClick={() => updateQuery({ letter: letter === l ? undefined : l, pagina: undefined })} className={cn('grid size-8 cursor-pointer place-items-center rounded-[7px] text-[13.5px] font-medium text-cine-fg-2 outline-none hover:bg-cine-surface-3 focus-visible:ring-2 focus-visible:ring-cine-accent disabled:cursor-default disabled:text-cine-fg-4/50 disabled:hover:bg-transparent', letter === l && 'bg-cine-accent text-cine-accent-fg hover:bg-cine-accent')}>{l === '#' ? '0–9' : l}</button>; })}</nav>
        </Vlak>
        {werk && <p className="melding flex flex-wrap items-center gap-x-4 gap-y-1"><span>Alleen begrippen uit <a href={werkHref(werk)}>{d.werken[werk]?.titel ?? 'dit rapport'}</a></span><button type="button" className="tekstknop" onClick={() => updateQuery({ werk: undefined, alles: undefined, pagina: undefined })}>Toon alle rapporten</button></p>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-cine-fg-2"><p role="status" className="mr-auto"><strong className="font-semibold text-cine-fg tabular-nums">{getal(d.totaal)}</strong> {d.totaal === 1 ? 'begrip' : 'begrippen'}{!werk && ` uit ${c.rapporten} rapporten`}</p>
          {!q && <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={query.get('alles') === '1'} onChange={e => updateQuery({ alles: e.target.checked ? '1' : undefined, pagina: undefined }, { replace: true })} />Ook begrippen die maar één keer voorkomen</label>}</div>
        {d.termen.length ? <Vlak className="p-0! md:p-0!"><ul>{d.termen.map(t => <TermRij key={t.id} t={t} werk={d.werken[t.werk]} extra={t.begrip ? <Duidlabel d={HERKOMST.vasteLijst}><BookOpen aria-hidden="true" />vaste lijst</Duidlabel> : undefined} />)}</ul></Vlak>
          : <Leeg icoon={<BookOpen />}><p>Geen begrip gevonden{q ? ` met “${q}”` : ''}.</p>{q && <LinkKnop href={href('/zoeken', { q })}>Zoek “{q}” in alle publicaties</LinkKnop>}</Leeg>}
        <Bladeren pagina={d.pagina} aantal={Math.ceil(d.totaal / d.per)} />
        <p className="klein-grijs">Uitgelezen met Indentia Lexicon. Een begrip telt pas mee als het woord echt op de genoemde pagina staat; {getal(c.ruis)} vondsten zijn weggelaten omdat het geen begrip was maar bijvoorbeeld een kop of een maat. <a href={href('/herkomst') + '#lexicon'}>Zo leest Lexicon</a></p>
      </div>
    ); }}</Haal>
  );
}
const Getal = ({ n }: { n: number }) => <span className="text-[12px] font-normal text-cine-fg-3 tabular-nums">{getal(n)}</span>;

function VasteLijst() {
  const staat = useApi<MetAantal[]>('/begrippen'), [f, zet] = useState('');
  return (
    <>
      <label className="relative w-full max-w-[380px]"><span className="sr-only">Zoek in de begrippenlijst</span><Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-cine-fg-3" aria-hidden="true" /><input type="search" className={cn(invoer, 'h-10 pl-9')} value={f} placeholder="Zoek in de lijst" onChange={e => zet(e.target.value)} /></label>
      <Haal staat={staat} wat="Begrippen laden">{l => <Boom lijst={l} filter={f.trim().toLowerCase()} />}</Haal>
    </>
  );
}
function Boom({ lijst, filter }: { lijst: MetAantal[]; filter: string }) {
  const kinderen = useMemo(() => { const m = new Map<string | null, MetAantal[]>(); for (const b of lijst) m.set(b.ruimer, [...(m.get(b.ruimer) ?? []), b]); return m; }, [lijst]), max = Math.max(...lijst.map(b => b.aantal));
  const regel = (b: MetAantal, top = false) => (
    <a href={begripHref(b.id)} className="group -mx-2 grid grid-cols-[minmax(0,1fr)_52px_44px] items-center gap-3 rounded-[7px] px-2 py-1.5 hover:bg-cine-surface-2"><span className="min-w-0 truncate"><span className={cn('text-[14px] text-cine-fg group-hover:text-cine-accent', top && 'text-[15px] font-semibold')}>{b.nl}</span>{b.en !== b.nl && <span lang="en" className="ml-2 text-[12.5px] text-cine-fg-3">{b.en}</span>}</span>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-cine-surface-3"><span className="block h-full rounded-full bg-cine-accent" style={{ width: `${Math.max(3, Math.sqrt(b.aantal / max) * 100)}%` }} /></span><span className="text-right text-[12.5px] text-cine-fg-3 tabular-nums">{getal(b.aantal)}</span></a>
  );
  if (filter) {
    const t = lijst.filter(b => [b.nl, b.en, ...b.ook].some(x => x.toLowerCase().includes(filter)));
    return t.length ? <Vlak className="max-w-[720px]">{t.map(b => <div key={b.id}>{regel(b)}</div>)}</Vlak> : <Leeg icoon={<BookOpen />}><p>Geen begrip gevonden. Kijk bij de <a href={href('/begrippen', { q: filter })}>begrippen uit de rapporten</a>, of <a href={href('/zoeken', { q: filter })}>zoek vrij in de publicaties</a>.</p></Leeg>;
  }
  const tak = (b: MetAantal): React.ReactNode => <li key={b.id}>{regel(b)}{kinderen.has(b.id) && <ul className="ml-1.5 border-l border-cine-line pl-3">{kinderen.get(b.id)!.map(tak)}</ul>}</li>;
  return <div className="columns-1 gap-3 md:columns-2 xl:columns-3">{(kinderen.get(null) ?? []).map(b => <Vlak key={b.id} className="mb-3 break-inside-avoid p-3.5! md:p-4!">{regel(b, true)}{kinderen.has(b.id) && <ul className="mt-1">{kinderen.get(b.id)!.map(tak)}</ul>}</Vlak>)}</div>;
}

// ---- Eén begrip
interface BegripAntwoord { begrip: Begrip; iri: string; aantal: number; ruimer: { id: string; nl: string } | null; smaller: { id: string; nl: string }[]; verwant: { id: string; nl: string }[]; jaren: { jaar: number; aantal: number }[]; perInstituut: { instituut: string; aantal: number }[]; nieuwste: WerkKort[]; stellingen: { id: string; tekst: string }[]; termen: TermKort[] }
export function BegripPagina() {
  const { query } = useLocation(), term = query.get('term');
  return term ? <TermPagina key={term} id={term} /> : <Vast id={query.get('id') ?? ''} />;
}
const Vast = ({ id }: { id: string }) => <Haal staat={useApi<BegripAntwoord>(`/begrippen/${encodeURIComponent(id)}`)} wat="Begrip laden">{d => <BegripInhoud d={d} />}</Haal>;
export const Zij = ({ titel, children, id }: { titel: React.ReactNode; children: React.ReactNode; id?: string }) => <Vlak id={id} className="flex flex-col gap-2.5 text-[14px]"><h2 className="text-[14px] font-semibold text-cine-fg">{titel}</h2>{children}</Vlak>;

function BegripInhoud({ d }: { d: BegripAntwoord }) {
  const b = d.begrip;
  useTitel(b.nl);
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={GEBIED_ICOON[gebiedVanBegrip(b.id)]} gebied={gebiedVanBegrip(b.id)} naam={b.id} boven={<><a href={href('/begrippen', { lijst: 'vast' })}>Vaste begrippenlijst</a>{d.ruimer && <> › <a href={begripHref(d.ruimer.id)}>{d.ruimer.nl}</a></>}</>} titel={b.nl} rechts={<><LinkKnop soort="hoofd" href={href('/zoeken', { begrip: b.id })}><FileSearch aria-hidden="true" />{getal(d.aantal)} publicaties</LinkKnop><LinkKnop href={`${basePath}/api/v1/begrippen/${b.id}/rdf`} target="_blank" rel="noreferrer"><Share2 aria-hidden="true" />RDF</LinkKnop></>}><span lang="en">{b.en}</span>{b.ook.length > 0 && <>. Ook: {b.ook.join(', ')}</>}</Band>
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4">
          {d.termen.length > 0 && <Vlak className="px-0! pb-1!"><div className="px-4 md:px-5"><Kop onder="Gevonden in de gelezen rapporten.">Zo leggen de rapporten het uit</Kop></div><ul>{d.termen.map(t => <TermRij key={t.id} t={t} />)}</ul></Vlak>}
          <Vlak><Kop onder={d.perInstituut.filter(i => i.aantal).map(i => `${i.instituut} ${getal(i.aantal)}`).join(', ')}>Publicaties per jaar</Kop><Jaren jaren={d.jaren} kies={j => navigate(href('/zoeken', { begrip: b.id, van: j, tot: j }))} /></Vlak>
          <Vlak className="px-0! pb-1!"><div className="px-4 md:px-5"><Kop>Nieuwste publicaties</Kop></div><div className="werken">{d.nieuwste.map(w => <WerkRegel key={w.id} werk={w} />)}</div></Vlak>
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          <InWiki begrip={b.id} />
          <Zij titel="Plaats in de lijst"><dl className="feiten">{d.ruimer && <><dt>Ruimer</dt><dd><a href={begripHref(d.ruimer.id)}>{d.ruimer.nl}</a></dd></>}{d.smaller.length > 0 && <><dt>Nauwer</dt><dd><Begrippen lijst={d.smaller} /></dd></>}{d.verwant.length > 0 && <><dt>Verwant</dt><dd><Begrippen lijst={d.verwant} /></dd></>}</dl></Zij>
          {d.stellingen.length > 0 && <Zij titel="Stellingen"><ul className="compact">{d.stellingen.map(s => <li key={s.id}><a href={stellingHref(s.id)}>{s.tekst}</a></li>)}</ul></Zij>}
        </aside>
      </div>
    </div>
  );
}

interface TermAntwoord { term: Term; kort: TermKort; iri: string; lexicon: string; model: string; werken: Record<string, WerkKort>; begrip: { id: string; nl: string; en: string; aantal: number } | null; buren: { id: string; nl: string; samen: number }[]; elders: WerkKort[] }
function TermPagina({ id }: { id: string }) {
  return <Haal staat={useApi<TermAntwoord>(`/termen/${encodeURIComponent(id)}`)} wat="Begrip laden">{d => <TermInhoud d={d} />}</Haal>;
}
function TermInhoud({ d }: { d: TermAntwoord }) {
  const t = d.term, zelf = t.in.filter(v => v.bepaling).length, vormen = [t.nl, t.en, t.afkorting, ...t.ook], l = [...t.in].sort((a, b) => Number(b.bepaling) - Number(a.bepaling) || Number(!!b.omschrijving) - Number(!!a.omschrijving) || b.aantal - a.aantal);
  useTitel(t.nl);
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={BookOpen} patroon="mens" boven={<><a href={href('/begrippen')}>Begrippen uit de rapporten</a></>} titel={<>{t.nl}{t.afkorting && t.afkorting !== t.nl && <span className="ml-3 align-[4px] font-mono text-[17px] font-medium text-cine-fg-3">{t.afkorting}</span>}</>}
        rechts={<><LinkKnop href={href('/zoeken', { q: `"${t.nl}"` })}><FileSearch aria-hidden="true" />Zoek in publicaties</LinkKnop><LinkKnop href={assistentHref(`Wat betekent “${t.nl}” in de rapporten, en gebruiken ze het allemaal op dezelfde manier?`)}><MessagesSquare aria-hidden="true" />Vraag de assistent</LinkKnop></>}>
        {t.zonderNl ? 'Alleen in het Engels gevonden' : t.en && t.en.toLowerCase() !== t.nl.toLowerCase() ? <span lang="en">{t.en}</span> : null}{t.ook.length > 0 && <>{t.zonderNl || t.en ? '. ' : ''}Ook geschreven als {t.ook.join(', ')}</>}</Band>
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4">
          <Kop onder={zelf ? 'Een zin waarin het rapport het zelf uitlegt staat bovenaan.' : 'Geen van de rapporten legt het begrip zelf uit in één zin. De omschrijving is van een taalmodel; de zin eronder staat letterlijk in het rapport.'}>{l.length === 1 ? 'Zo gebruikt één rapport het' : `Zo gebruiken ${l.length} rapporten het`}</Kop>
          <div className={cn('grid gap-3', l.length > 1 && 'xl:grid-cols-2')}>{l.map(v => { const w = d.werken[v.werk]; return (
            <VertaalGroep key={v.werk}><Vlak toon={v.bepaling ? 'goed' : undefined} className="flex flex-col gap-3">
              <p className="flex flex-wrap items-center gap-2"><UitlegLabel soort={soortVan(v)} />{v.woordenlijst && <Duidlabel d={HERKOMST.woordenlijst}>woordenlijst</Duidlabel>}<span className="ml-auto text-[12.5px] text-cine-fg-3 tabular-nums">{getal(v.aantal)} keer genoemd</span></p>
              {!v.bepaling && v.omschrijving && <p className="text-[16px] leading-relaxed text-cine-fg"><T t={v.omschrijving} taal={v.taal} /></p>}
              <blockquote className={cn('papier', v.bepaling ? 'text-[16.5px]' : 'text-[14px]')}>{v.bepaling ? null : <span className="mb-0.5 block text-[12.5px] text-(--papier-zacht)">Zo staat het er</span>}<T t={v.citaat} taal={w.taal} toon={<>“<MetTerm tekst={v.citaat} vormen={vormen} />”</>} maak={x => <MetTerm tekst={x} vormen={vormen} />} /></blockquote>
              {v.bepaling && v.omschrijving && <p className="text-[13.5px] leading-normal text-cine-fg-3"><span className="font-medium text-cine-fg-2">Omschrijving van het taalmodel:</span> <T t={v.omschrijving} taal={v.taal} /></p>}
              <p><VertaalKnop /></p><p className="mt-auto text-[13px] leading-normal text-cine-fg-3"><Instituutnaam naam={w.instituut} /> {w.jaar} · <a href={werkHref(w.id)}><T t={w.titel} taal={w.taal} /></a> · <Vindplaats werk={w} pagina={v.pagina} citaat={v.citaat} /></p>
            </Vlak></VertaalGroep>
          ); })}</div>
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          {d.begrip && <Zij titel="Ook in de vaste begrippenlijst"><p className="text-cine-fg-2">Scholar zoekt met <a href={begripHref(d.begrip.id)}>{d.begrip.nl}</a> en vindt dan {getal(d.begrip.aantal)} publicaties.</p></Zij>}
          {d.buren.length > 0 && <Zij titel="Staat vaak in dezelfde rapporten"><span className="chips">{d.buren.map(b => <a key={b.id} className="chip" href={termHref(b.id)} title={`Samen in ${b.samen} rapporten`}>{b.nl}</a>)}</span></Zij>}
          {d.elders.length > 0 && <Zij titel="Andere publicaties die het noemen"><ul className="compact">{d.elders.map(w => <WerkKlein key={w.id} w={w} />)}</ul><a href={href('/zoeken', { q: `"${t.nl}"` })} className="inline-flex items-center gap-1">Alle vindplaatsen<ArrowRight className="size-3.5" aria-hidden="true" /></a></Zij>}
          <Zij titel="Hoe dit gemaakt is"><p className="text-[13px] leading-relaxed text-cine-fg-3">Gevonden door Indentia Lexicon met een taalmodel. De computer controleerde daarna dat het woord en de zin op de genoemde pagina staan. Of de omschrijving klopt, is niet door een mens nagekeken. <a href={href('/herkomst') + '#lexicon'}>Meer hierover</a></p><p><a href={`${basePath}/api/v1/termen/${encodeURIComponent(t.id)}/rdf`} target="_blank" rel="noreferrer">Dit begrip als RDF</a></p></Zij>
        </aside>
      </div>
    </div>
  );
}
