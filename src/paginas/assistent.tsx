// De onderzoeksassistent: eerdere gesprekken links, het gesprek rechts. Alles staat op de server bij de persoon die is
// aangemeld; deze pagina bewaart zelf niets. Een lopende vraag gaat door als u weggaat en is terug te vinden.
import { Ban, ChartColumn, ClipboardList, Download, ExternalLink, FileText, LoaderCircle, Maximize2, MessagesSquare, PanelLeft, Pencil, Plus, RotateCcw, Scale, SearchCheck, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PromptComposer } from '@indentia/ui/ops/cinematic/builder';
import { ETIKET, SLEUTEL, type AssistentStatus, type Beurt, type Gebeurtenis, type Gesprek, type GesprekKort, type Resultaat, type Stap, type Tabel, type Verwijzing } from '../../shared/gesprek.ts';
import { STATUS_UITLEG } from '../../shared/weeg.ts';
import type { WerkKort } from '../../shared/types.ts';
import { Hemel, Nacht } from '../band.tsx';
import { GastUitleg } from '../aanmelden.tsx';
import { api, useApi, type ApiFout } from '../api.ts';
import { datumKort, Fout, Haal, Kopieer, KRACHT, Laden, StatusLabel, useMelding, useTitel, Weegbalk } from '../delen.tsx';
import { csvHref, Grafiek } from '../grafiek.tsx';
import { basePath, documentHref, href, navigate, stellingHref, useLocation, werkHref } from '../router.ts';
import { AntwoordBronnen, bronHref, BronnenLijst, BronnenMenu, Zekerbalk, ZekerUitleg, zekerZin } from '../bronnen.tsx';
import { Tekst, VertaalbareTekst } from '../tekst.tsx';
import { useAccount, useSessie, useWaarheen } from '../sessie.ts';
import * as D from '../../shared/duiding.ts';
import { Duid } from '../duid.tsx';
import { Btn, invoer, Keuze, Leeg, LinkKnop } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { WikiConceptBlok } from '../wiki/concept.tsx';

export const assistentHref = (vraag: string) => href('/assistent', { vraag });
export const gesprekHref = (id: string) => href('/assistent', { id });
const SOORT: Record<Resultaat['soort'], string> = { grafiek: 'Grafiek', weergave: 'Weergave', rapport: 'Rapport', stelling: 'Stelling', wiki: 'Wiki-artikel' };
const adres = (id: string, rest = '') => `${basePath}/api/v1/gesprekken/${id}${rest}`;
const basis = () => encodeURIComponent(`${location.origin}${basePath}`);

export function AssistentPagina() {
  const { query } = useLocation(), id = query.get('id'), lijst = useApi<GesprekKort[]>('/gesprekken'), status = useApi<AssistentStatus>('/assistent'), [open, zet] = useState(false);
  const { opnieuw } = lijst, bezig = lijst.data?.some(g => g.bezig);
  useEffect(() => { if (!bezig) return; const t = setInterval(opnieuw, 6000); return () => clearInterval(t); }, [bezig, opnieuw]);
  useEffect(() => zet(false), [id]);
  return (
    <div className="assistent">
      <aside className={open ? 'gesprekken is-open' : 'gesprekken'} aria-label="Uw gesprekken">
        <LinkKnop className="w-full justify-start" href={href('/assistent')}><Plus aria-hidden="true" />Nieuw gesprek</LinkKnop>
        {lijst.fout ? <Fout fout={lijst.fout} opnieuw={opnieuw} /> : lijst.data ? <Lijst alle={lijst.data} nu={id} /> : <Laden />}
      </aside>
      <div className="gesprek">
        <button type="button" className="tekstknop mb-3 min-[901px]:hidden" aria-expanded={open} onClick={() => zet(o => !o)}><PanelLeft size={15} aria-hidden="true" />{open ? 'Gesprekken verbergen' : `Uw gesprekken${lijst.data?.length ? ` (${lijst.data.length})` : ''}`}</button>
        <Haal staat={status} wat="Assistent laden">{s => (id ? <Verloop key={id} id={id} status={s} ververs={opnieuw} /> : <Begin status={s} vraag={query.get('vraag') ?? ''} ververs={opnieuw} />)}</Haal>
      </div>
    </div>
  );
}

function Lijst({ alle, nu }: { alle: GesprekKort[]; nu: string | null }) {
  const [q, zet] = useState(''), [wat, kies] = useState<'gesprekken' | 'gemaakt'>('gesprekken'), z = q.trim().toLowerCase(), { gast } = useSessie();
  if (!alle.length) return <p className="klein-grijs">Uw gesprekken komen hier te staan. {gast ? <GastUitleg wat="Ze verdwijnen" /> : 'Ze horen bij uw account en blijven bewaard tot u ze verwijdert.'}</p>;
  const vandaag = new Date().toDateString(), week = Date.now() - 7 * 86_400_000, groep = (iso: string) => (new Date(iso).toDateString() === vandaag ? 'Vandaag' : Date.parse(iso) > week ? 'Afgelopen week' : 'Eerder');
  const gemaakt = alle.flatMap(g => g.resultaten.map(r => ({ g, r }))).filter(x => !z || x.r.titel.toLowerCase().includes(z)).sort((a, b) => (a.r.op < b.r.op ? 1 : -1)), gesprekken = alle.filter(g => !z || g.titel.toLowerCase().includes(z) || g.resultaten.some(r => r.titel.toLowerCase().includes(z)));
  return (
    <>
      <Keuze label="Toon" waarde={wat} kies={kies} opties={[['gesprekken', 'Gesprekken'], ['gemaakt', 'Gemaakt']]} />
      {alle.length > 6 && <input type="search" className={invoer} value={q} onChange={e => zet(e.target.value)} placeholder="Zoek in titels" aria-label="Zoek in uw gesprekken" />}
      {wat === 'gemaakt' ? (gemaakt.length ? <ul>{gemaakt.map(({ g, r }) => <li key={g.id + r.id}><a href={`${gesprekHref(g.id)}#${r.id}`}><span>{r.titel}</span><small>{SOORT[r.soort]}, {datumKort(r.op)}</small></a></li>)}</ul> : <p className="klein-grijs">Hier komen uw grafieken, weergaven, rapporten, getoetste stellingen en wiki-artikelen.</p>)
        : gesprekken.length ? ['Vandaag', 'Afgelopen week', 'Eerder'].map(n => { const l = gesprekken.filter(g => groep(g.gewijzigd) === n); return l.length > 0 && <section key={n}><h2>{n}</h2><ul>{l.map(g => <li key={g.id}><a href={gesprekHref(g.id)} aria-current={g.id === nu ? 'page' : undefined}><span>{g.titel}</span>{g.document && <small title={g.document.titel}><FileText size={12} className="flex-none" aria-hidden="true" /><span className="truncate">{g.document.titel}</span></small>}<small>{g.bezig ? <><LoaderCircle size={12} className="draai" aria-hidden="true" /> bezig</> : `${g.beurten} ${g.beurten === 1 ? 'vraag' : 'vragen'}${g.resultaten.length ? `, ${g.resultaten.length} gemaakt` : ''}`}</small></a></li>)}</ul></section>; }) : <p className="klein-grijs">Geen titel met deze woorden.</p>}
    </>
  );
}

const VOORBEELDEN: [string, ReactNode, string[]][] = [
  ['Uitzoeken', <SearchCheck key="i" />, ['Wat is bekend over het risico van windparken voor de scheepvaart, en waar spreken de bronnen elkaar tegen?', 'Welke verwachtingen over waterstof in de luchtvaart staan in de rapporten, en welke zijn met een meting onderbouwd?']],
  ['In beeld brengen', <ChartColumn key="i" />, ['Laat in een warmtekaart zien hoe de onderwerpen per decennium verschoven.', 'Bouw een tijdlijn van uitspraken over autonoom varen waarin ik een citaat kan aanklikken.']],
  ['Toetsen', <Scale key="i" />, ['Toets de stelling: windvoortstuwing bespaart meer dan tien procent brandstof op zeeschepen.', 'Leggen de rapporten “cyberrisico” allemaal hetzelfde uit?']],
  ['Bundelen', <ClipboardList key="i" />, ['Schrijf een kort rapport over wat TNO, MARIN en NLR zeggen over cyberveiligheid.', 'Vat de publicaties in mijn bibliotheek samen en zeg wat er ontbreekt.']],
];
/** `document`: begin een gesprek over dat document. `pagina`: de bladzijde die de lezer voor zich heeft. */
export async function stel(vraag: string, id?: string, zonder: string[] = [], { document, pagina }: { document?: string; pagina?: number } = {}): Promise<string> {
  const g = id ?? (await api<GesprekKort>('/gesprekken', { body: document ? { document } : {} })).id;
  try { await api(`/gesprekken/${g}/vraag`, { body: { vraag, ...(zonder.length ? { zonder } : {}), ...(pagina ? { pagina } : {}) } }); }
  // Kwam de vraag niet aan, dan blijft er geen leeg gesprek in de lijst staan.
  catch (e) { if (!id) await api(`/gesprekken/${g}/verwijder`, { body: {} }).catch(() => {}); throw e; }
  return g;
}
function Begin({ status, vraag, ververs }: { status: AssistentStatus; vraag: string; ververs: () => void }) {
  useTitel('Assistent');
  const [t, zet] = useState(vraag), meld = useMelding(), [bezig, zetBezig] = useState(false), { gast, eigenModel: eigen } = useSessie(), account = useAccount(), waarheen = useWaarheen();
  useEffect(() => zet(vraag), [vraag]);
  const stuur = (v: string) => { zetBezig(true); stel(v).then(id => { ververs(); navigate(gesprekHref(id)); }, e => { meld((e as Error).message); zetBezig(false); }); };
  return (
    <div className="flex flex-col gap-6 md:pt-4">
      <Nacht className="voorkant"><div className="nacht-kader"><Hemel /></div><div className="flex flex-col gap-5 px-5 py-7 md:px-9 md:py-10">
      <header><h1 className="font-disp text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] text-cine-fg md:text-[44px]">Wat wilt u uitzoeken?</h1><p className="mt-3 max-w-[62ch] text-[15.5px] leading-relaxed text-cine-fg-2">De assistent zoekt en leest in Scholar, telt, tekent en schrijft. Elk antwoord verwijst naar de bron, tot op de pagina.</p></header>
      {status.beschikbaar ? <Invoer waarde={t} zet={zet} stuur={stuur} bezig={bezig} max={status.maxVraag} groot /> : <p className="melding">De assistent is nu niet beschikbaar. {status.reden} Uw eerdere gesprekken kunt u wel teruglezen.</p>}
      </div></Nacht>
      <div className="grid gap-3 sm:grid-cols-2">{VOORBEELDEN.map(([kop, icoon, l]) => <section key={kop} className="rounded-[14px] border border-cine-line bg-cine-surface p-4 pb-2.5"><h2 className="font-disp mb-2 flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.01em] text-cine-fg"><span className="leeg-teken size-9! rounded-[11px]! [&_svg]:size-[18px]!" aria-hidden="true">{icoon}</span>{kop}</h2><ul>{l.map(v => <li key={v}><button type="button" className="-mx-2 w-[calc(100%+16px)] cursor-pointer rounded-[8px] px-2 py-1.5 text-left text-[13.5px] leading-snug text-cine-fg-2 hover:bg-cine-surface-2 hover:text-cine-fg" onClick={() => { zet(v); document.getElementById('vraag')?.querySelector('textarea')?.focus(); }}>{v}</button></li>)}</ul></section>)}</div>
      <p className="klein-grijs">Uw gesprekken zijn alleen voor u te zien. {gast ? <GastUitleg wat="Ze verdwijnen" /> : `Ze horen bij ${account}.`} Uw vraag en de gelezen citaten gaan {waarheen}.{eigen ? '' : ' Zet er dus geen vertrouwelijke gegevens in.'} <a href={href('/herkomst') + '#assistent'}>Zo werkt de assistent</a></p>
    </div>
  );
}

export function Invoer({ waarde, zet, stuur, bezig, stop, max, groot, uitleg }: { waarde: string; zet: (t: string) => void; stuur: (v: string) => void; bezig: boolean; stop?: () => void; max: number; groot?: boolean; uitleg?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null), [hoog, zetHoog] = useState(groot ? 92 : 48);
  // Het veld groeit mee met de vraag; de bouwsteen zelf heeft een vaste hoogte.
  useEffect(() => { const e = ref.current; if (!e) return; const h = e.style.height; e.style.height = '0px'; const n = e.scrollHeight; e.style.height = h; zetHoog(Math.min(240, Math.max(groot ? 92 : 48, n))); }, [waarde, groot]);
  useEffect(() => { if (groot) ref.current?.focus({ preventScroll: true }); }, [groot]);
  const zetKort = (v: string) => zet(v.slice(0, max));
  return <div id="vraag"><PromptComposer className="max-w-none" value={waarde} onValueChange={zetKort} onSubmit={v => { if (v.length > 2 && !bezig) stuur(v); }} textareaRef={ref} fieldHeight={hoog} busy={!!stop} onStop={stop} label="Uw vraag aan de assistent" submitLabel="Verstuur vraag" stopLabel="Stop" placeholder={uitleg ?? (groot ? 'Stel een vraag, vraag om een grafiek of leg een stelling voor' : 'Vraag door, of vraag om een aanpassing')} /></div>;
}

// ---- Het gesprek
interface Live { stappen: Stap[]; tekst: string; resultaten: Resultaat[]; /** Het antwoord staat er; de tweede ronde loopt. Bij herstel: hoeveel punten. */ nakijken?: { herstel?: number } }
const LEEG: Live = { stappen: [], tekst: '', resultaten: [] };
/** Volgt een lopende vraag. Valt de verbinding weg, dan gaat de browser verder na het laatst ontvangen bericht. */
function useLoop(id: string, aan: boolean, klaar: (b?: Beurt) => void): Live {
  const [l, zet] = useState<Live>(LEEG), einde = useRef(klaar);
  einde.current = klaar;
  useEffect(() => {
    if (!aan) return;
    zet(LEEG);
    const es = new EventSource(adres(id, '/stroom'));
    es.onmessage = m => {
      const e = JSON.parse(m.data as string) as Gebeurtenis;
      if (e.t === 'klaar') { es.close(); einde.current(e.beurt); return; }
      zet(o => (e.t === 'tekst' ? { ...o, tekst: o.tekst + e.deel } : e.t === 'grens' ? { ...o, tekst: '' } : e.t === 'resultaat' ? { ...o, resultaten: [...o.resultaten, e.resultaat] } : e.t === 'nakijken' ? { ...o, nakijken: { herstel: e.herstel } } : { ...o, stappen: o.stappen.some(s => s.id === e.stap.id) ? o.stappen.map(s => (s.id === e.stap.id ? e.stap : s)) : [...o.stappen, e.stap] }));
    };
    // Een 204 sluit de bron: de vraag is al klaar of de server is herstart. Het gesprek zelf weet hoe het zit.
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) einde.current(); };
    return () => es.close();
  }, [id, aan]);
  return l;
}
/** Het gesprek in een vlak naast het document: zonder eigen kop, met een eigen schuifbalk en het invoerveld eronder. */
export interface InPaneel { titel: string; pagina?: number; /** Vragen die bij de open bladzijde passen, boven het invoerveld. */ snel?: (stuur: (v: string) => void, bezig: boolean) => ReactNode }
export function Verloop({ id, status, ververs, paneel }: { id: string; status: AssistentStatus; ververs: () => void; paneel?: InPaneel }) {
  const [g, zet] = useState<Gesprek | null>(null), [fout, zetFout] = useState<ApiFout | null>(null), [t, zetT] = useState(''), meld = useMelding(), onder = useRef<HTMLDivElement>(null), rol = useRef<HTMLDivElement>(null), pagina = paneel?.pagina;
  const laad = useCallback(() => api<Gesprek>(`/gesprekken/${id}`).then(zet, zetFout), [id]);
  useEffect(() => { void laad(); }, [laad]);
  useTitel(paneel?.titel ?? g?.titel ?? 'Gesprek');
  // In het smalle vlak naast een document blijft de vraag bovenaan staan, zodat u het antwoord vanaf het begin leest.
  const naarOnder = useCallback(() => { const e = rol.current, a = e && [...e.querySelectorAll('.beurt')].at(-1); if (a) e.scrollTop += a.getBoundingClientRect().top - e.getBoundingClientRect().top - 14; else onder.current?.scrollIntoView({ block: 'end' }); }, []), er = !!g;
  const klaar = useCallback(() => { void laad(); ververs(); }, [laad, ververs]), live = useLoop(id, !!g?.bezig, klaar);
  // Volg het antwoord alleen als de lezer al onderaan was.
  const volg = useRef(true);
  useEffect(() => { const e = rol.current, doel = e ?? window, f = () => { volg.current = e ? e.clientHeight + e.scrollTop > e.scrollHeight - 160 : innerHeight + scrollY > document.documentElement.scrollHeight - 220; }; doel.addEventListener('scroll', f, { passive: true }); return () => doel.removeEventListener('scroll', f); }, [er]);
  useEffect(() => { if (g?.bezig && volg.current) naarOnder(); }, [live, g?.bezig, naarOnder]);
  // Welke publicaties niet meetellen. Een gesprek begint waar de laatste vraag was gebleven.
  const [weg, zetWeg] = useState<ReadonlySet<string> | null>(null), zonder = useMemo(() => weg ?? new Set(g?.verloop.at(-1)?.zonder), [weg, g]);
  const wissel = useCallback((w: string) => zetWeg(o => { const n = new Set(o ?? zonder); if (!n.delete(w)) n.add(w); return n; }), [zonder]);
  const namen = useMemo(() => new Map(g?.verloop.flatMap(b => b.verwijzingen).flatMap(v => (v.werk ? [[v.werk, v.publicatie ?? v.titel] as const] : []))), [g]);
  const eerste = useRef(true);
  useEffect(() => { if (!g || !eerste.current) return; eerste.current = false; const h = location.hash.slice(1); if (h) setTimeout(() => document.getElementById(h)?.scrollIntoView(), 60); else if (g.verloop.length > 1 || g.bezig) naarOnder(); }, [g, naarOnder]);
  const stuur = useCallback((v: string) => { volg.current = true; stel(v, id, [...zonder], { pagina }).then(() => { zetT(''); zet(o => o && { ...o, bezig: true, afgebroken: undefined, lopend: { vraag: v, op: new Date().toISOString() } }); ververs(); }, e => meld((e as Error).message)); }, [id, meld, ververs, zonder, pagina]);
  if (fout && paneel) return <div className="leesinhoud"><Fout fout={fout} opnieuw={() => { zetFout(null); void laad(); }} /></div>;
  if (fout) return <Leeg icoon={<MessagesSquare />}><h1>Dit gesprek is er niet</h1><p>{fout.message} Gesprekken zijn alleen te openen door wie ze begon.</p><LinkKnop href={href('/assistent')}>Nieuw gesprek</LinkKnop></Leeg>;
  if (!g) return <Laden wat="Gesprek laden" />;
  const uit = new Map([...g.uitgewerkt, ...live.resultaten].map(r => [r.id, r])), kan = status.beschikbaar && !g.bezig;
  const invoerVak = <>{zonder.size > 0 && <Uitgezet weg={zonder} namen={namen} wissel={wissel} alles={() => zetWeg(new Set())} />}{paneel?.snel && kan && paneel.snel(stuur, g.bezig)}{status.beschikbaar ? <Invoer waarde={t} zet={zetT} stuur={stuur} bezig={g.bezig} max={status.maxVraag} stop={g.bezig ? () => void api(`/gesprekken/${id}/stop`, { body: {} }).catch(e => meld((e as Error).message)) : undefined} uitleg={g.document ? 'Vraag door over dit document' : undefined} /> : <p className="melding">De assistent is nu niet beschikbaar. {status.reden}</p>}</>;
  const inhoud = (
    <div className="verloop">
      {!paneel && <Kop g={g} zet={n => { zet(o => o && { ...o, titel: n }); ververs(); }} weg={() => { ververs(); navigate(href('/assistent')); }} />}
      {g.verloop.map(b => <BeurtBlok key={b.nr} b={b} id={id} uit={uit} opnieuw={kan && b.nr === g.verloop.length && b.stop !== 'klaar' ? () => stuur(b.vraag) : undefined} herstel={kan ? stuur : undefined} weg={zonder} wissel={wissel} namen={namen} vast={g.document?.id} />)}
      {g.bezig && g.lopend && (
        <article className="beurt" aria-busy="true"><h2 className="vraag">{g.lopend.vraag}</h2>
          <Stappen stappen={live.stappen} />
          {live.resultaten.filter(r => !live.resultaten.some(x => x.vervangt === r.id)).map(r => <ResultaatBlok key={r.id} r={r} id={id} uit={uit} />)}
          {live.tekst && <Tekst tekst={live.tekst} bronnen={new Map()} />}
          {live.tekst ? live.nakijken && <p className="laden py-0!" role="status"><LoaderCircle size={15} className="draai" aria-hidden="true" />{live.nakijken.herstel ? 'Niet alles stond in de bron; de assistent verbetert het antwoord' : 'Elke zin naast de bron leggen'}…</p> : <p className="laden" role="status"><LoaderCircle size={15} className="draai" aria-hidden="true" />{live.stappen.some(s => s.staat === 'loopt') ? 'Bezig' : live.stappen.length ? 'Bezig met wat gevonden is' : 'Vraag bekijken'}…</p>}
        </article>
      )}
      {g.afgebroken && !g.bezig && <article className="beurt"><h2 className="vraag">{g.afgebroken.vraag}</h2><p className="melding">Deze vraag is niet afgemaakt: Scholar werd intussen herstart. {kan && <button type="button" className="tekstknop" onClick={() => stuur(g.afgebroken!.vraag)}><RotateCcw size={14} aria-hidden="true" />Stel hem opnieuw</button>}</p></article>}
      {!paneel && <div className="invoer-vast">{invoerVak}</div>}
      <div ref={onder} />
    </div>
  );
  return paneel ? <><div className="leesinhoud" ref={rol} tabIndex={0} role="region" aria-label="Gesprek over dit document">{inhoud}</div><div className="paneel-invoer">{invoerVak}</div></> : inhoud;
}
function Kop({ g, zet, weg }: { g: Gesprek; zet: (t: string) => void; weg: () => void }) {
  const [naam, zetNaam] = useState<string | null>(null), meld = useMelding();
  return (
    <header className="flex flex-col gap-1.5">
      {g.document && <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-cine-fg-3"><FileText size={14} className="flex-none" aria-hidden="true" /><span className="flex-none">Over</span><a className="truncate text-(--link) hover:underline" href={documentHref(g.document.id, { vorm: 'assistent' })} title={g.document.titel}>{g.document.titel}</a></p>}
      {naam === null ? <h1 className="font-disp text-[22px] leading-tight font-semibold text-cine-fg">{g.titel}</h1> : <form className="flex gap-2" onSubmit={e => { e.preventDefault(); api<GesprekKort>(`/gesprekken/${g.id}/naam`, { body: { titel: naam } }).then(r => { zet(r.titel); zetNaam(null); }, x => meld((x as Error).message)); }}><input autoFocus className={invoer} value={naam} maxLength={120} onChange={e => zetNaam(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') zetNaam(null); }} aria-label="Naam van het gesprek" /><Btn type="submit">Bewaar</Btn></form>}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-0.5"><span className="klein-grijs">Begonnen op {datumKort(g.gemaakt)}</span><button type="button" className="tekstknop" onClick={() => zetNaam(g.titel)}><Pencil size={13} aria-hidden="true" />Naam wijzigen</button><a className="tekstknop" download href={adres(g.id, `/export?basis=${basis()}`)}><Download size={14} aria-hidden="true" />Download</a>
        <button type="button" className="tekstknop" onClick={() => { if (confirm('Dit gesprek en alles wat erin is gemaakt verwijderen? Dit kan niet ongedaan worden gemaakt.')) api(`/gesprekken/${g.id}/verwijder`, { body: {} }).then(weg, e => meld((e as Error).message)); }}><Trash2 size={13} aria-hidden="true" />Verwijder</button></p>
    </header>
  );
}
const Stappen = ({ stappen }: { stappen: Stap[] }) => (stappen.length ? <ol className="stappen">{stappen.map(s => <li key={s.id} className={s.staat}>{s.label}{s.gevonden !== undefined && <small>{s.gevonden.toLocaleString('nl-NL')} gevonden</small>}{s.staat === 'fout' && <small>lukte niet</small>}</li>)}</ol> : null);

/** Boven het invoerveld: wat de assistent bij de volgende vraag overslaat. */
function Uitgezet({ weg, namen, wissel, alles }: { weg: ReadonlySet<string>; namen: ReadonlyMap<string, string>; wissel: (w: string) => void; alles: () => void }) {
  const l = [...weg];
  return <div className="uitgezet"><p><Ban aria-hidden="true" />{l.length === 1 ? 'Eén publicatie telt niet mee' : `${l.length} publicaties tellen niet mee`}{l.length > 1 && <button type="button" className="tekstknop" onClick={alles}>Alles weer gebruiken</button>}</p><ul>{l.map(w => <li key={w}><button type="button" onClick={() => wissel(w)} title={namen.get(w) ?? w} aria-label={`${namen.get(w) ?? w}: weer gebruiken`}><span>{namen.get(w) ?? w}</span><X aria-hidden="true" /></button></li>)}</ul></div>;
}
function BeurtBlok({ b, id, uit, opnieuw, herstel, weg, wissel, namen, vast }: { b: Beurt; id: string; uit: Map<string, Resultaat>; opnieuw?: () => void; herstel?: (v: string) => void; weg: ReadonlySet<string>; wissel: (w: string) => void; namen: ReadonlyMap<string, string>; vast?: string }) {
  const bronnen = useMemo(() => new Map(b.verwijzingen.map(v => [`${v.soort}:${v.id}`, v])), [b]), eigen = b.resultaten.flatMap(r => uit.get(r) ?? []), vervangen = new Set(eigen.map(r => r.vervangt)), later = new Map([...uit.values()].flatMap(r => (r.vervangt ? [[r.vervangt, r.id] as const] : []))), zwak = b.controle.etiket === 'deels' || b.controle.etiket === 'zonder-verwijzing' || b.controle.etiket === 'niets-gelezen';
  const n = new Set(b.verwijzingen.map(v => v.werk ?? `${v.soort}:${v.id}`)).size, beweert = b.zinnen?.some(z => z.niveau);
  return (
    <article className="beurt"><AntwoordBronnen zinnen={b.zinnen} verwijzingen={b.verwijzingen} uit={weg} wissel={wissel} vast={vast}>
      <h2 className="vraag">{b.vraag}</h2>
      {eigen.filter(r => !vervangen.has(r.id)).map(r => (later.has(r.id) ? <Verouderd key={r.id} r={r} naar={later.get(r.id)!}><ResultaatBlok r={r} id={id} uit={uit} /></Verouderd> : <ResultaatBlok key={r.id} r={r} id={id} uit={uit} herstel={herstel} />))}
      {b.zonder && b.zonder.length > 0 && <p className="klein-grijs">Beantwoord zonder {b.zonder.map(w => `“${namen.get(w) ?? w}”`).join(' en ')}.</p>}
      {b.antwoord && <VertaalGroep><VertaalbareTekst tekst={b.antwoord} zinnen={b.zinnen} bronnen={bronnen} /><p className="flex flex-wrap items-center gap-x-5 gap-y-1"><VertaalKnop wat="Antwoord" />{n > 0 && <BronnenMenu />}</p></VertaalGroep>}
      {b.melding && <p className="melding">{b.melding} {opnieuw && <button type="button" className="tekstknop" onClick={opnieuw}><RotateCcw size={14} aria-hidden="true" />Opnieuw proberen</button>}</p>}
      {b.controle.etiket !== 'vast' && (b.antwoord || b.stappen.length > 0) && (
        <details className="verantwoording">
          <summary>{beweert && <Zekerbalk zinnen={b.zinnen!} />}<strong className={beweert ? 'gewoon' : zwak ? 'zwak' : undefined}>{beweert ? zekerZin(b.zinnen) : ETIKET[b.controle.etiket].naam}</strong>{beweert && zwak && <strong className="zwak">{ETIKET[b.controle.etiket].naam}</strong>}<span>{[n ? `${n} ${n === 1 ? 'bron' : 'bronnen'}` : '', `${b.stappen.length} ${b.stappen.length === 1 ? 'stap' : 'stappen'}`, `${Math.max(1, Math.round(b.ms / 1000))} seconden`].filter(Boolean).join(', ')}</span></summary>
          {b.antwoord && <><h3>Zekerheid</h3><ZekerUitleg zinnen={b.zinnen} /></>}
          <p>{ETIKET[b.controle.etiket].uitleg}{b.controle.nietGevonden.length > 0 && <> Niet teruggevonden: <strong>{b.controle.nietGevonden.join(', ')}</strong>.</>}</p>
          {n > 0 && <VertaalGroep><h3 className="flex flex-wrap items-center gap-x-4">Bronnen<span className="font-normal"><VertaalKnop wat="Bronnen" /></span></h3><BronnenLijst verwijzingen={b.verwijzingen} opnieuw={herstel && (() => herstel(b.vraag))} /></VertaalGroep>}
          {b.stappen.length > 0 && <><h3>Stappen</h3><Stappen stappen={b.stappen} /></>}
          <p className="klein-grijs">Model {b.model}, {new Date(b.op).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' })}, corpus {b.korpus}. {b.antwoord && <Kopieer tekst={b.antwoord.replace(/\]\((?:bladzijde|werk|uitspraak|stelling|begrip|term|keten):[^)\s]+\)/g, ']').replace(/\[([^\]]*)\]/g, '$1')} wat="Kopieer antwoord" />}</p>
        </details>
      )}
    </AntwoordBronnen></article>
  );
}

// ---- Resultaten
const GEEN: ReadonlySet<string> = new Set();
/** Een resultaat dat verderop in het gesprek is verbeterd: dicht, maar niet weg. */
function Verouderd({ r, naar, children }: { r: Resultaat; naar: string; children: ReactNode }) {
  const [open, zet] = useState(false);
  return <><p className="melding verbeterd"><span>{SOORT[r.soort]} “{r.titel}” is verderop verbeterd.</span><button type="button" className="tekstknop" onClick={() => document.getElementById(naar)?.scrollIntoView({ block: 'start' })}>Naar de nieuwe versie</button><button type="button" className="tekstknop" aria-expanded={open} onClick={() => zet(o => !o)}>{open ? 'Verberg deze versie' : 'Toon deze versie'}</button></p>{open && children}</>;
}
function ResultaatBlok({ r, id, uit, herstel }: { r: Resultaat; id: string; uit: Map<string, Resultaat>; herstel?: (v: string) => void }) {
  return (
    <VertaalGroep><figure className={`resultaat resultaat-${r.soort}`} id={r.id}>
      <figcaption><h3><T t={r.titel} /></h3>{r.toelichting && <p><T t={r.toelichting} /></p>}<p><VertaalKnop wat={r.titel} /></p></figcaption>
      {r.soort === 'grafiek' ? <GrafiekBlok r={r} id={id} /> : r.soort === 'weergave' ? <Weergave r={r} id={id} herstel={herstel} /> : r.soort === 'rapport' ? <Rapport r={r} id={id} uit={uit} /> : r.soort === 'wiki' ? <WikiConceptBlok r={r} id={id} /> : <Concept r={r} id={id} />}
    </figure></VertaalGroep>
  );
}
function GrafiekBlok({ r, id }: { r: Extract<Resultaat, { soort: 'grafiek' }>; id: string }) {
  return <Haal staat={useApi<Tabel>(`/gesprekken/${id}/gegevens/${r.spec.gegevens}`)} wat="Gegevens laden">{t => <Grafiek spec={r.spec} tabel={t} titel={r.titel} csv={csvHref(id, t.id)} />}</Haal>;
}
function useDonker(): boolean {
  const lees = () => !!document.querySelector('[data-iu-theme="dark"], .dark'), [d, zet] = useState(lees);
  useEffect(() => { const o = new MutationObserver(() => zet(lees())); o.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['data-iu-theme', 'class'] }); return () => o.disconnect(); }, []);
  return d;
}
/** Code van het model, in een afgeschermd kader zonder netwerk, cookies of toegang tot Scholar. */
function Weergave({ r, id, herstel }: { r: Extract<Resultaat, { soort: 'weergave' }>; id: string; herstel?: (v: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), [hoogte, zetH] = useState(420), [fout, zetF] = useState(''), donker = useDonker();
  useEffect(() => {
    const f = (e: MessageEvent) => {
      const d = e.data as { scholar?: string; hoogte?: number; fout?: string; bron?: string };
      if (e.source !== ref.current?.contentWindow || d?.scholar !== 'weergave') return;
      if (typeof d.hoogte === 'number') zetH(Math.min(2200, Math.max(160, d.hoogte + 4)));
      if (typeof d.fout === 'string') zetF(d.fout);
      const m = typeof d.bron === 'string' ? SLEUTEL.exec(d.bron) : null;
      if (!m || !navigator.userActivation?.isActive) return;
      api<Verwijzing[]>(`/verwijzingen?s=${encodeURIComponent(m[0])}`).then(([v]) => { const naar = v && bronHref(m[1]!, m[2]!, v, m[1] === 'uitspraak' ? v.titel : undefined); if (naar) navigate(naar); }, () => {});
    };
    addEventListener('message', f); return () => removeEventListener('message', f);
  }, []);
  return (
    <>
      {fout && <p className="melding">Deze weergave geeft een fout: {fout}. {herstel && <button type="button" className="tekstknop" onClick={() => herstel(`De weergave "${r.titel}" (${r.id}) geeft in de browser deze fout: ${fout}. Herstel dat.`)}>Laat de assistent dit herstellen</button>}</p>}
      <iframe ref={ref} title={r.titel} sandbox="allow-scripts" referrerPolicy="no-referrer" src={adres(id, `/resultaten/${r.id}/weergave?thema=${donker ? 'donker' : 'licht'}`)} style={{ height: hoogte }} allow="fullscreen" />
      <p className="grafiek-voet"><span>Gebouwd door de assistent met gegevens uit Scholar</span><button type="button" className="tekstknop" onClick={() => void ref.current?.requestFullscreen()}><Maximize2 size={13} aria-hidden="true" />Volledig scherm</button>{r.gegevens.map((g, i) => <a key={g} className="tekstknop" download href={csvHref(id, g)}><Download size={14} aria-hidden="true" />CSV{r.gegevens.length > 1 ? ` ${i + 1}` : ''}</a>)}</p>
    </>
  );
}
function Rapport({ r, id, uit }: { r: Extract<Resultaat, { soort: 'rapport' }>; id: string; uit: Map<string, Resultaat> }) {
  const [open, zet] = useState(false), sleutels = useMemo(() => [...new Set([...r.tekst.matchAll(/\]\(((?:bladzijde|werk|uitspraak|stelling|begrip|term|keten):[^)\s]+)\)/g)].map(m => m[1]))], [r]);
  const v = useApi<Verwijzing[]>(open || sleutels.length ? `/verwijzingen?s=${sleutels.map(encodeURIComponent).join(',')}` : null), bronnen = new Map((v.data ?? []).map(x => [`${x.soort}:${x.id}`, x]));
  const beeld = (n: string): ReactNode => { const x = uit.get(n); return x && x.soort !== 'rapport' ? <ResultaatInTekst r={x} id={id} /> : null; };
  return (
    <>
      <div className={open ? 'rapport' : 'rapport dicht'}><AntwoordBronnen verwijzingen={v.data ?? []} uit={GEEN}><VertaalbareTekst tekst={r.tekst} bronnen={bronnen} resultaat={open ? beeld : undefined} /></AntwoordBronnen></div>
      <p className="grafiek-voet"><span className={r.controle.etiket === 'deels' || r.controle.etiket === 'zonder-verwijzing' ? 'zwak' : undefined}><Duid d={D.ANTWOORD[r.controle.etiket]}>{ETIKET[r.controle.etiket].naam}</Duid>{r.controle.nietGevonden.length ? `; niet teruggevonden: ${r.controle.nietGevonden.join(', ')}` : ''}</span><button type="button" className="tekstknop nadruk" aria-expanded={open} onClick={() => zet(o => !o)}><FileText size={14} aria-hidden="true" />{open ? 'Inklappen' : 'Lees het hele rapport'}</button><a className="tekstknop" download href={adres(id, `/resultaten/${r.id}/tekst?basis=${basis()}`)}><Download size={14} aria-hidden="true" />Markdown</a></p>
    </>
  );
}
const ResultaatInTekst = ({ r, id }: { r: Resultaat; id: string }) => <div className="in-tekst"><p><strong>{r.titel}</strong></p>{r.soort === 'grafiek' ? <GrafiekBlok r={r} id={id} /> : r.soort === 'weergave' ? <Weergave r={r} id={id} /> : r.soort === 'stelling' ? <p><StatusLabel status={r.concept.status} punten={[r.concept.steun, r.concept.tegen]} /></p> : null}</div>;

function Concept({ r, id }: { r: Extract<Resultaat, { soort: 'stelling' }>; id: string }) {
  const c = r.concept, [over, zet] = useState(r.overgenomen), [bezig, zetB] = useState(false), meld = useMelding(), { gast } = useSessie();
  const kant = (h: 'steunt' | 'weerspreekt') => c.bewijs.filter(b => b.houding === h);
  return (
    <>
      <div className="grid items-center gap-x-8 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"><div><StatusLabel status={c.status} groot punten={[c.steun, c.tegen]} /><p className="mt-1.5 text-[13.5px] text-cine-fg-3">{STATUS_UITLEG[c.status]}</p></div><div><div className="weeg-kop"><span>Tegenspraak</span><span>Steun</span></div><Weegbalk steun={c.steun} tegen={c.tegen} /></div></div>
      <div className="concept-bewijs">{(['weerspreekt', 'steunt'] as const).map(h => <section key={h}><h4>{h === 'steunt' ? 'Pleit ervoor' : 'Pleit ertegen'}</h4>{kant(h).length ? <ul>{kant(h).map(b => <li key={b.id}><blockquote><T t={b.citaat} taal={b.taal} /></blockquote><WerkNaam id={b.werk} uitspraak={b.uitspraak} pagina={b.pagina} /><small><Duid d={D.KRACHT[b.kracht]}>{KRACHT[b.kracht]}</Duid>, <Duid d={D.BEWIJS.groep}>bron of model</Duid>: {b.groep}{b.let_op ? <>. <T t={b.let_op} taal="nl" /></> : ''}</small></li>)}</ul> : <p className="klein-grijs">Niets gevonden.</p>}</section>)}</div>
      <p className="grafiek-voet"><span>De assistent koos de citaten en hun kracht; de rekenkern bepaalde de uitkomst.</span>{over ? <a className="tekstknop nadruk" href={stellingHref(over)}><ExternalLink size={14} aria-hidden="true" />Staat bij uw stellingen</a> : gast ? <span>Overnemen bij Stellingen kan als u bent aangemeld.</span> : <Btn disabled={bezig} title="Iedereen ziet de stelling dan bij Stellingen; uw naam ziet alleen wie is aangemeld" onClick={() => { zetB(true); api<{ stelling: string }>(`/gesprekken/${id}/resultaten/${r.id}/overnemen`, { body: {} }).then(x => { zet(x.stelling); meld('Overgenomen. De stelling staat nu op uw naam bij Stellingen.'); }, e => { meld((e as Error).message); zetB(false); }); }}>Neem over op mijn naam</Btn>}</p>
    </>
  );
}
function WerkNaam({ id, uitspraak, pagina }: { id: string; uitspraak: string; pagina: number }) {
  const w = useApi<{ kort: WerkKort }>(`/werken/${encodeURIComponent(id)}`).data?.kort;
  return <p className="werk-meta"><a href={`${werkHref(id)}#u-${uitspraak}`}>{w ? <T t={w.titel} taal={w.taal} /> : 'Publicatie'}</a>{w && ` · ${w.instituut} ${w.jaar}`}{pagina ? `, p. ${pagina}` : ', samenvatting'}</p>;
}
