import { BellPlus, MessagesSquare, PanelRight, SearchX, SlidersHorizontal, Waypoints } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { GEBIED_ICOON, GebiedTeken, Stapel } from '../omslag.tsx';
import { Band } from '../band.tsx';
import { GEBIED, type Gebied } from '../../shared/gebied.ts';
import type { Status } from '../../shared/engine.ts';
import { weegStelling } from '../../shared/weeg.ts';
import type { Facet, Stelling, Uitspraak, UitspraakTreffer, WerkKort, ZoekAntwoord } from '../../shared/types.ts';
import { api, useApi } from '../api.ts';
import { Dialoog, getal, Haal, Instituutnaam, Jaren, Markeer, StatusLabel, useMelding, useTitel, USOORT, Vindplaats, Weegbalk, WerkRegel, Zoekveld } from '../delen.tsx';
import { begripHref, href, navigate, stellingHref, updateQuery, useLocation, werkHref } from '../router.ts';
import { assistentHref } from './assistent.tsx';
import { ReeksKnop } from '../samenvatting.tsx';
import * as D from '../../shared/duiding.ts';
import { Duidlabel } from '../duid.tsx';
import { Btn, cn, invoer, Kies, Leeg, LinkKnop, Tabs, Vlak } from '../ui.tsx';
import { Voorproef } from '../voorproef.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import type { Stellingen } from './stellingen.tsx';

const Groep = ({ titel, children }: { titel: string; children: React.ReactNode }) => <fieldset className="min-w-0 border-t border-cine-line pt-3.5 first:border-0 first:pt-0"><legend className="float-left mb-1.5 w-full text-[13px] font-semibold text-cine-fg">{titel}</legend><div className="clear-both flex flex-col">{children}</div></fieldset>;
const Vink = ({ aan, zet, naam, aantal, teken }: { aan: boolean; zet: (v: boolean) => void; naam: string; aantal: number; teken?: React.ReactNode }) => <label className="-mx-1.5 flex min-h-[30px] cursor-pointer items-center gap-2 rounded-[7px] px-1.5 text-[13.5px] text-cine-fg-2 hover:bg-cine-surface-2"><input type="checkbox" checked={aan} onChange={e => zet(e.target.checked)} />{teken}<span className={cn('min-w-0 flex-1 py-1', aan && 'font-medium text-cine-fg')}>{naam}</span><span className="text-[12.5px] text-cine-fg-3 tabular-nums">{getal(aantal)}</span></label>;
const Vinken = ({ naam, titel, facet, query }: { naam: string; titel: string; facet: Facet[]; query: URLSearchParams }) => {
  const nu = query.get(naam)?.split(',').filter(Boolean) ?? [];
  if (!facet.length && !nu.length) return null;
  return <Groep titel={titel}>{facet.map(f => { const aan = nu.includes(f.id); return <Vink key={f.id} aan={aan} naam={f.naam} aantal={f.aantal} teken={naam === 'gebied' ? <GebiedTeken gebied={f.id as Gebied} className="size-[19px]" /> : undefined} zet={() => updateQuery({ [naam]: (aan ? nu.filter(x => x !== f.id) : [...nu, f.id]).join(','), pagina: undefined }, { replace: true })} />; })}</Groep>;
};

/** Alleen het zoeken op de server. De reis over het netwerk zit er niet in, en dat staat erbij. */
const Zoektijd = ({ ms }: { ms: number }) => <span className="text-cine-fg-3 tabular-nums" title="Zo lang zocht de server. De tijd over het netwerk telt niet mee."> in {ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} s`}</span>;

export function Zoeken() {
  const { query } = useLocation(), q = query.get('q') ?? '', tab = query.get('tab') ?? 'publicaties';
  useTitel(q || 'Publicaties');
  const gebied = query.get('gebied'), kop = !q && tab === 'publicaties' && gebied && gebied in GEBIED ? (gebied as Gebied) : null;
  const tabs = [['publicaties', 'Publicaties'], ['uitspraken', 'Uitspraken'], ['stellingen', 'Stellingen']] as const;
  return (
    <div className="flex flex-col gap-3">
      {kop ? <Band icoon={GEBIED_ICOON[kop]} gebied={kop} titel={GEBIED[kop].naam}>Onder meer {GEBIED[kop].wat}.</Band> : <h1 className="sr-only">Zoeken in Scholar</h1>}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2"><div className="min-w-[280px] flex-1"><Zoekveld waarde={q} behoud={{ tab: tab === 'publicaties' ? undefined : tab }} /></div><Tabs label="Soort resultaat" items={tabs.map(([id, naam]) => ({ naam, href: href('/zoeken', { q, tab: id === 'publicaties' ? undefined : id }), nu: tab === id }))} /></div>
      {tab === 'uitspraken' ? <Uitspraken q={q} /> : tab === 'stellingen' ? <StellingTreffers q={q} /> : <Publicaties q={q} query={query} />}
    </div>
  );
}

function Publicaties({ q, query }: { q: string; query: URLSearchParams }) {
  const [filters, zetFilters] = useState(false), [bewaar, zetBewaar] = useState(false);
  const p = new URLSearchParams(query); p.delete('tab'); p.delete('bekijk');
  const staat = useApi<ZoekAntwoord>(`/zoeken?${p}`), van = Number(query.get('van')) || undefined, tot = Number(query.get('tot')) || undefined;
  const ruim = useRuim(), [smal, zetSmal] = useState(() => { try { return localStorage.getItem('scholar-filters') === '0'; } catch { return false; } }), klap = () => { zetSmal(o => { try { localStorage.setItem('scholar-filters', o ? '1' : '0'); } catch { /* alleen gemak */ } return !o; }); };
  const bekijk = query.get('bekijk'), actief = ['gebied', 'instituut', 'soort', 'taal', 'begrip', 'volledig', 'van', 'tot'].some(k => query.get(k));
  return (
    <Haal staat={staat} wat="Zoeken">{d => { const toon = d.treffers.some(t => t.werk.id === bekijk) ? bekijk! : d.treffers[0]?.werk.id; return (
      <div className="zoekvlak" data-filters={smal ? undefined : ''} data-voorproef={ruim && bekijk !== '0' && d.totaal > 0 ? '' : undefined}>
        <Vlak className={cn('flex-col gap-4 lg:sticky lg:top-[68px] lg:max-h-[calc(100dvh-80px)] lg:overflow-y-auto lg:[scrollbar-width:thin]', smal ? 'lg:hidden' : 'lg:flex', filters ? 'flex' : 'hidden')} aria-label="Filters">
          <Groep titel="Jaar">
            <Jaren jaren={d.jaren} van={van} tot={tot} kies={j => updateQuery({ van: j, tot: j, pagina: undefined })} />
            <div className="mt-2 grid grid-cols-2 gap-1">{[['Alle jaren', undefined], ['Vanaf 2025', 2025], ['Vanaf 2020', 2020], ['Vanaf 2010', 2010]].map(([n, j]) => <button key={n} type="button" aria-pressed={van === j && !tot} className={cn('h-7 cursor-pointer rounded-[7px] text-[12.5px] text-cine-fg-3 outline-none hover:bg-cine-surface-2 hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent', van === j && !tot && 'bg-cine-surface-3 font-medium text-cine-fg')} onClick={() => updateQuery({ van: j as number | undefined, tot: undefined, pagina: undefined })}>{n}</button>)}</div>
          </Groep>
          <Vinken naam="gebied" titel="Vakgebied" facet={d.facetten.gebied} query={query} />
          <Vinken naam="instituut" titel="Instituut" facet={d.facetten.instituut} query={query} />
          {d.facetten.volledig.length > 0 && <Groep titel="Volledige tekst"><Vink aan={query.get('volledig') === '1'} naam="Alleen gelezen rapporten" aantal={d.facetten.volledig[0].aantal} zet={v => updateQuery({ volledig: v ? '1' : undefined, pagina: undefined }, { replace: true })} /></Groep>}
          <Vinken naam="begrip" titel="Begrip" facet={d.facetten.begrip} query={query} />
          <Vinken naam="soort" titel="Soort" facet={d.facetten.soort} query={query} />
          <Vinken naam="taal" titel="Taal" facet={d.facetten.taal} query={query} />
          {actief && <Btn onClick={() => navigate(href('/zoeken', { q }))}>Filters wissen</Btn>}
        </Vlak>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            <p className="mr-auto text-[14px] text-cine-fg-2"><span role="status">{d.totaal === 0 ? 'Niets gevonden' : <><strong className="font-semibold text-cine-fg tabular-nums">{getal(d.totaal)}</strong> {d.totaal === 1 ? 'publicatie' : 'publicaties'}</>}</span><Zoektijd ms={d.ms} /></p>
            <Btn className="lg:hidden" aria-expanded={filters} onClick={() => zetFilters(!filters)}><SlidersHorizontal aria-hidden="true" />Filters</Btn>
            <Btn className="hidden lg:inline-flex" aria-expanded={!smal} onClick={klap}><SlidersHorizontal aria-hidden="true" />{smal ? 'Filters' : 'Verberg filters'}</Btn>
            {ruim && bekijk === '0' && d.totaal > 0 && <Btn onClick={() => updateQuery({ bekijk: undefined }, { replace: true })}><PanelRight aria-hidden="true" />Voorbeeld</Btn>}
            {d.totaal > 1 && <LinkKnop href={href('/samenhang', { q })}><Waypoints aria-hidden="true" />Als graaf</LinkKnop>}
            <ReeksKnop werken={d.treffers.map(t => t.werk)} let={/auteur:|\d{3}/i.test(q) ? undefined : q} />
            {q && <a className="tekstknop px-2" href={assistentHref(`Wat is er in de publicaties bekend over ${q}, en waar spreken ze elkaar tegen?`)}><MessagesSquare size={14} aria-hidden="true" />Laat uitzoeken</a>}
            {q && <button type="button" className="tekstknop px-2" onClick={() => zetBewaar(true)}><BellPlus size={14} aria-hidden="true" />Bewaar zoekopdracht</button>}
            <Kies label="Volgorde" value={query.get('sorteer') ?? ''} onChange={e => updateQuery({ sorteer: e.target.value, pagina: undefined }, { replace: true })}><option value="">Relevantie</option><option value="datum">Nieuwste eerst</option></Kies>
          </div>
          {d.uitgebreid.length > 0 && <p className="uitleg-regel">Ook gezocht op {d.uitgebreid.map((u, i) => <span key={u.begrip}>{i > 0 && '; '}{u.woorden.slice(0, 4).join(', ')} (<a href={begripHref(u.begrip)}>{u.naam}</a>)</span>)}. <button type="button" className="tekstknop" onClick={() => updateQuery({ uitbreiden: '0', pagina: undefined })}>Alleen mijn woorden</button></p>}
          {query.get('uitbreiden') === '0' && <p className="uitleg-regel">Er is alleen op uw eigen woorden gezocht. <button type="button" className="tekstknop" onClick={() => updateQuery({ uitbreiden: undefined, pagina: undefined })}>Verwante woorden ook</button></p>}
          {d.verruimd && d.totaal > 0 && <p className="melding">Geen publicatie bevat al uw woorden. Dit komt het dichtst in de buurt.</p>}
          {d.totaal === 0 && <Leeg icoon={<SearchX />}><p>Geen publicatie past bij deze vraag{actief ? ' met deze filters' : ''}.</p><p>Probeer minder of andere woorden. Van de meeste publicaties zijn alleen titel, auteurs en samenvatting openbaar; van 52 rapporten is ook de volledige tekst doorzoekbaar.</p><p><Buiten q={q} /></p></Leeg>}
          {d.totaal > 0 && <Vlak className="p-0! md:p-0!"><ol className="werken" start={(d.pagina - 1) * d.perPagina + 1}>{d.treffers.map(t => <li key={t.werk.id}><WerkRegel werk={t.werk} titel={t.titel} fragment={t.fragment} paginas={t.paginas} via={t.via} lexicon={t.lexicon} open={!ruim && (d.totaal === 1 || t.werk.nummer?.toLowerCase() === q.trim().toLowerCase())} {...(ruim ? { kies: () => updateQuery({ bekijk: t.werk.id }, { replace: true }), gekozen: bekijk !== '0' && t.werk.id === toon } : {})} /></li>)}</ol></Vlak>}
          <Bladeren pagina={d.pagina} aantal={Math.ceil(d.totaal / d.perPagina)} />
          {d.totaal > 0 && q && <p className="klein-grijs"><Buiten q={q} /></p>}
        </div>
        {ruim && bekijk !== '0' && toon && <Voorproef id={toon} sluit={() => updateQuery({ bekijk: '0' }, { replace: true })} />}
        {bewaar && <Bewaar q={q} vraag={query.toString()} sluit={() => zetBewaar(false)} />}
      </div>
    ); }}</Haal>
  );
}
/** Vanaf deze breedte is er plaats voor een voorbeeld naast de lijst. */
const RUIM = '(min-width: 1360px)', useRuim = () => useSyncExternalStore(f => { const m = matchMedia(RUIM); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(RUIM).matches);
const Buiten = ({ q }: { q: string }) => <>Zoek hetzelfde in <a href={`https://scholar.google.com/scholar?q=${encodeURIComponent(q.replace(/auteur:/gi, 'author:'))}`} target="_blank" rel="noreferrer">Google Scholar</a>, over alle uitgevers heen.</>;

export function Bladeren({ pagina, aantal }: { pagina: number; aantal: number }) {
  if (aantal < 2) return null;
  const ga = (p: number) => { updateQuery({ pagina: p === 1 ? undefined : p }); window.scrollTo({ top: 0 }); };
  return <nav className="flex items-center gap-4 text-[14px] text-cine-fg-2" aria-label="Pagina's"><Btn disabled={pagina <= 1} onClick={() => ga(pagina - 1)}>Vorige</Btn><span className="tabular-nums">Pagina {pagina} van {getal(aantal)}</span><Btn disabled={pagina >= aantal} onClick={() => ga(pagina + 1)}>Volgende</Btn></nav>;
}
function Bewaar({ q, vraag, sluit }: { q: string; vraag: string; sluit: () => void }) {
  const [naam, zet] = useState(q), meld = useMelding();
  return (
    <Dialoog titel="Zoekopdracht bewaren" sluit={sluit}>
      <form onSubmit={e => { e.preventDefault(); api('/bibliotheek', { body: { actie: 'bewaar-zoekopdracht', naam, vraag } }).then(() => { meld('Zoekopdracht bewaard in uw bibliotheek.'); sluit(); }, x => meld((x as Error).message)); }}>
        <label className="veld">Naam<input className={invoer} value={naam} onChange={e => zet(e.target.value)} maxLength={120} required /></label>
        <p className="klein-grijs">U vindt hem terug onder Bibliotheek, met filters en al. Scholar stuurt geen e-mail bij nieuwe resultaten.</p>
        <Btn type="submit" soort="hoofd" className="self-start">Bewaren</Btn>
      </form>
    </Dialoog>
  );
}

export function UitspraakKaart({ t, extra, eigen = false }: { /** op de pagina van de publicatie zelf: titel weglaten */ eigen?: boolean; t: { uitspraak: Uitspraak; tekst?: UitspraakTreffer['tekst']; werk: UitspraakTreffer['werk'] }; extra?: React.ReactNode }) {
  const u = t.uitspraak;
  return (
    <VertaalGroep><article className="uitspraak" id={`u-${u.id}`}>
      <blockquote><T t={u.citaat} taal={u.taal} toon={t.tekst && <Markeer stukken={t.tekst} />} /></blockquote>
      <p className="werk-meta mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1"><Duidlabel d={D.UITSPRAAK[u.soort]}>{USOORT[u.soort]}</Duidlabel>{!u.stellig && <Duidlabel d={D.VOORZICHTIG} toon="leeg">voorzichtig</Duidlabel>}{!eigen && <span><a href={werkHref(t.werk.id)}><T t={t.werk.titel} taal={t.werk.taal} /></a> · <Instituutnaam naam={t.werk.instituut} /> {t.werk.jaar}</span>}<Vindplaats werk={t.werk} pagina={u.pagina} citaat={u.citaat} /><VertaalKnop /></p>
      {extra}
    </article></VertaalGroep>
  );
}
function Uitspraken({ q }: { q: string }) {
  const { query } = useLocation(), soort = query.get('soort') ?? '';
  const staat = useApi<{ totaal: number; treffers: UitspraakTreffer[]; ms: number }>(`/uitspraken?${new URLSearchParams({ q, ...(soort ? { soort } : {}), max: '60' })}`);
  return (
    <Haal staat={staat} wat="Uitspraken zoeken">{d => (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3"><p className="mr-auto text-[14px] text-cine-fg-2"><span role="status"><strong className="font-semibold text-cine-fg tabular-nums">{getal(d.totaal)}</strong> {d.totaal === 1 ? 'uitspraak' : 'uitspraken'}</span><Zoektijd ms={d.ms} />{d.totaal > d.treffers.length ? `, hier staan de eerste ${d.treffers.length}` : ''}</p>
          <Kies label="Soort" value={soort} onChange={e => updateQuery({ soort: e.target.value }, { replace: true })}><option value="">Alle</option>{Object.entries(USOORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Kies></div>
        <p className="uitleg-regel">Letterlijke zinnen, door de computer uitgekozen op signaalwoorden en nog door niemand beoordeeld. Gebruik ze als bewijs bij een <a href={href('/stellingen')}>stelling</a>.</p>
        {d.totaal === 0 ? <Leeg icoon={<SearchX />}><p>Geen uitspraak gevonden. Zoek met een of twee woorden, zoals “brandstof” of “aanvaring”.</p></Leeg> : <Vlak className="py-1! md:py-2!">{d.treffers.map(t => <UitspraakKaart key={t.uitspraak.id} t={t} />)}</Vlak>}
      </div>
    )}</Haal>
  );
}
function StellingTreffers({ q }: { q: string }) {
  const s = useApi<Stellingen>('/stellingen'), z = useApi<{ treffers: UitspraakTreffer[] }>(`/uitspraken?${new URLSearchParams({ q, max: '100' })}`);
  const woorden = q.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  return (
    <Haal staat={s} wat="Stellingen laden">{d => {
      const inTreffers = new Set((z.data?.treffers ?? []).map(t => t.uitspraak.werk));
      const l = [...d.redactie, ...d.eigen].map(x => ({ x, n: woorden.filter(w => `${x.tekst} ${x.kern} ${x.bewijs.map(b => b.citaat).join(' ')}`.toLowerCase().includes(w.replace(/(en|s)$/, ''))).length + (x.bewijs.some(b => inTreffers.has(b.werk)) ? 0.5 : 0) }))
        .filter(y => !woorden.length || y.n >= Math.max(1, woorden.length / 2)).sort((a, b) => b.n - a.n);
      return <VertaalGroep><div className="flex flex-col gap-3"><div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-[14px] text-cine-fg-2"><strong className="font-semibold text-cine-fg">{l.length}</strong> {l.length === 1 ? 'stelling' : 'stellingen'}</p><VertaalKnop /></div>
        {l.length > 0 && <Vlak className="py-1!">{l.map(({ x }) => { const w = weegStelling(x); return <StellingRegel key={x.id} id={x.id} tekst={x.tekst} kern={x.kern} status={w.status} steun={w.steun} tegen={w.tegen} werken={bronnen(x, d.werken)} />; })}</Vlak>}
        <p className="text-[14px] text-cine-fg-2">Staat uw vraag er niet bij? <a href={href('/stellingen', { nieuw: q })}>Maak er zelf een stelling van</a>.</p></div></VertaalGroep>;
    }}</Haal>
  );
}
/** De publicaties achter een stelling, elk één keer. */
export const bronnen = (x: Stelling, werken: Record<string, WerkKort>) => [...new Set(x.bewijs.map(b => b.werk))].flatMap(i => werken[i] ?? []);
export const StellingRegel = ({ id, tekst, kern, status, steun, tegen, werken }: { /** De bronnen, als stapeltje omslagen. */ werken?: WerkKort[]; id: string; tekst: string; kern?: string; status: Status; steun: number; tegen: number }) => (
  // De link beslaat de hele regel; het label en de balk liggen erboven, want die leggen zichzelf uit.
  <div className="group relative -mx-2 flex flex-wrap items-start justify-between gap-x-8 gap-y-2 border-t border-cine-line px-2 py-4 first:border-0 hover:bg-cine-surface-2">
    <span className="min-w-[240px] flex-1"><a href={stellingHref(id)} className="block text-[15.5px] leading-snug font-medium text-cine-fg group-hover:text-cine-accent after:absolute after:inset-0 after:content-['']"><T t={tekst} taal="nl" /></a>{kern && <span className="mt-1 block max-w-[78ch] text-[13.5px] leading-normal text-cine-fg-3"><T t={kern} taal="nl" /></span>}</span>
    {!!werken?.length && <Stapel werken={werken} className="max-md:hidden" />}<span className="flex w-[170px] shrink-0 flex-col items-end gap-2 pt-0.5 [&>button]:relative [&>button]:z-1"><StatusLabel status={status} punten={[steun, tegen]} /><Weegbalk steun={steun} tegen={tegen} klein /></span>
  </div>
);
