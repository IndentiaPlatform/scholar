// Bouwstenen die op meer pagina's terugkomen.
import { ArrowUpRight, BookmarkCheck, BookOpenText, BookmarkPlus, Check, ChevronDown, ChevronUp, Copy, FileText, LoaderCircle, MessagesSquare, Quote, Search, Sparkles, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Omslag } from './omslag.tsx';
import type { Status } from '../shared/engine.ts';
import { apa, bibtex, ris } from '../shared/citeer.ts';
import type { Bieb, Bewijs, Stuk, Treffer, WerkKort } from '../shared/types.ts';
import * as D from '../shared/duiding.ts';
import type { Reden } from '../shared/weeg.ts';
import { api, useWachten, type ApiFout, type Staat } from './api.ts';
import { Duidlabel, Duidvlak } from './duid.tsx';
import { LexiconStrook, MetadataBeeld, TekenUitleg, UitgeverRegel } from './metadata-beeld.tsx';
import { KiesVakje, SamenPaneel, useKeusLijst } from './samenvatting.tsx';
import { auteurHref, basePath, begripHref, buiten, documentHref, href, navigate, plekHref, termHref, werkHref } from './router.ts';
import { Btn, cn, LinkKnop, type Toon } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

export const getal = (n: number) => n.toLocaleString('nl-NL');
export const SOORT: Record<string, string> = { rapport: 'Rapport', artikel: 'Artikel', vakblad: 'Vakblad', congresbijdrage: 'Congresbijdrage', proefschrift: 'Proefschrift', presentatie: 'Presentatie', hoofdstuk: 'Hoofdstuk', boek: 'Boek', overig: 'Overig' };
export const USOORT: Record<string, string> = { bevinding: 'Bevinding', verwachting: 'Verwachting', aanbeveling: 'Aanbeveling', aanname: 'Aanname' };
export const KRACHT: Record<Bewijs['kracht'], string> = { weak: 'zwak', moderate: 'matig', strong: 'sterk' };
export const THEMA: Record<string, string> = { noordzee: 'Varen en Noordzee', luchtvaart: 'Luchtvaart', gezondheid: 'Gezondheid', energie: 'Energie', digitaal: 'Digitaal', eigen: 'Stellingen van gebruikers' };
export const datumKort = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
export const EXPLAINER = 'https://explainer.indentia.ai';

export function useTitel(t: string) { useEffect(() => { document.title = `${t} · Scholar`; }, [t]); }
export const Markeer = ({ stukken }: { stukken: Stuk[] }) => <>{stukken.map((s, i) => (s.m ? <mark key={i}>{s.t}</mark> : <span key={i}>{s.t}</span>))}</>;

export function Laden({ wat = 'Laden' }: { wat?: string }) {
  const wacht = useWachten();
  if (wacht) return <p className="laden" role="status"><LoaderCircle size={16} className="draai" aria-hidden="true" />Scholar wordt bijgewerkt. De pagina gaat zo vanzelf verder…</p>;
  return <p className="laden" role="status"><LoaderCircle size={16} className="draai" aria-hidden="true" />{wat}…</p>;
}
export function Fout({ fout, opnieuw }: { fout: ApiFout; opnieuw?: () => void }) {
  return <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-cine-negative/50 bg-cine-surface p-4 text-[14px] text-cine-fg" role="alert"><p>{fout.message}</p>{opnieuw && fout.status !== 404 && <Btn onClick={opnieuw}>Opnieuw proberen</Btn>}{fout.status === 404 && <LinkKnop href={href('/')}>Naar het begin</LinkKnop>}</div>;
}
export function Haal<T>({ staat, wat, children }: { staat: Staat<T>; wat?: string; children: (d: T) => ReactNode }) {
  if (staat.fout) return <Fout fout={staat.fout} opnieuw={staat.opnieuw} />;
  if (!staat.data) return <Laden wat={wat} />;
  return <div className={staat.laden ? 'verouderd' : undefined} aria-busy={staat.laden}>{children(staat.data)}</div>;
}
export const Uit = ({ naar, children }: { naar: string; children: ReactNode }) => <a href={naar} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={13} aria-hidden="true" className="uit" /><span className="sr-only"> (opent in een nieuw tabblad)</span></a>;

/** Link naar de plek in het rapport: hier als Scholar de tekst heeft, anders in de PDF bij het instituut. */
export function Vindplaats({ werk, pagina, citaat }: { werk: WerkKort; pagina: number; citaat?: string }) {
  if (pagina === 0) return <Uit naar={werk.url}>samenvatting</Uit>;
  if (werk.vrij) return <a href={documentHref(werk.id, { p: pagina, c: citaat })}>{werk.delen ? 'deel' : 'p.'} {pagina}</a>;
  return werk.pdf ? <Uit naar={plekHref(werk, pagina)}>PDF, p. {pagina}</Uit> : <span>p. {pagina}</span>;
}

// ---- Status en weging
const TOON: Record<Status, { toon: Toon; teken: string; extra?: string }> = {
  ondersteund: { toon: 'goed', teken: '●' }, 'zwak ondersteund': { toon: 'leeg', teken: '◐', extra: 'border-cine-positive/60 border-solid text-cine-positive' }, betwist: { toon: 'amber', teken: '◆' },
  'zwak weersproken': { toon: 'leeg', teken: '◐', extra: 'border-cine-negative/60 border-solid text-cine-negative' }, weerlegd: { toon: 'nee', teken: '■' }, verondersteld: { toon: 'leeg', teken: '○' },
};
export const StatusLabel = ({ status, groot = false, punten, los }: { status: Status; groot?: boolean; /** Steun en tegenspraak; dan staat de stand in de uitleg. */ punten?: readonly [steun: number, tegen: number]; /** In een link of knop. */ los?: boolean }) => { const t = TOON[status]; return <Duidlabel d={D.STATUS[status]} hier={punten && D.stand(...punten)} los={los} toon={t.toon} className={cn(t.extra, groot && 'h-[28px] px-3 text-[14px]')}><span aria-hidden="true" className="text-[9px]">{t.teken}</span>{status}</Duidlabel>; };

/** Tegenspraak naar links, steun naar rechts, met de drempel van 3 punten als streep. */
export function Weegbalk({ steun, tegen, klein = false, los }: { steun: number; tegen: number; klein?: boolean; /** In een link of knop. */ los?: boolean }) {
  const max = Math.max(6, steun, tegen), pct = (n: number) => `${(n / max) * 100}%`;
  return (
    <Duidvlak d={D.WEEGSCHAAL} hier={D.stand(steun, tegen)} los={los} className={klein ? 'klein' : 'vol'}><span className={klein ? 'weegbalk klein' : 'weegbalk'} role="img" aria-label={`Tegenspraak ${tegen} punten, steun ${steun} punten. Vanaf 3 punten is het genoeg.`}>
      <span className="weeg-getal tegen">{tegen}</span>
      <span className="weeg-helft links"><i className="tegen" style={{ width: pct(tegen) }} /><b style={{ right: pct(3) }} /></span>
      <span className="weeg-helft rechts"><i className="voor" style={{ width: pct(steun) }} /><b style={{ left: pct(3) }} /></span>
      <span className="weeg-getal voor">{steun}</span>
    </span></Duidvlak>
  );
}
export const REDEN: Record<Reden, string> = {
  telt: 'Telt mee', 'zelfde-groep': 'Telt niet extra: uit deze bron telt al een sterker stuk', vervangen: 'Vervangen door een nieuwere uitgave', 'telt-niet': 'Alleen ter informatie', later: 'Bestond in dit jaar nog niet', uitgezet: 'Door u uitgezet',
};

// ---- Bibliotheek
interface BiebDoen { heeft: (id: string) => boolean; wissel: (w: WerkKort) => Promise<void> }
const BiebContext = createContext<BiebDoen>({ heeft: () => false, wissel: async () => {} });
export function BiebLeverancier({ children }: { children: ReactNode }) {
  const [ids, zet] = useState<Set<string>>(new Set());
  const meld = useMelding();
  useEffect(() => { api<Bieb>('/bibliotheek').then(b => zet(new Set(b.items.map(i => i.werk))), () => {}); }, []);
  const wissel = useCallback(async (w: WerkKort) => {
    const weg = ids.has(w.id);
    try {
      const b = await api<Bieb>('/bibliotheek', { body: weg ? { actie: 'verwijder', werk: w.id } : { actie: 'bewaar', werk: w.id, labels: [], notitie: '' } });
      zet(new Set(b.items.map(i => i.werk)));
      meld(weg ? 'Uit uw bibliotheek gehaald.' : 'Bewaard in uw bibliotheek.');
    } catch (e) { meld((e as Error).message); }
  }, [ids, meld]);
  const waarde = useMemo(() => ({ heeft: (id: string) => ids.has(id), wissel }), [ids, wissel]);
  return <BiebContext.Provider value={waarde}>{children}</BiebContext.Provider>;
}
export function BewaarKnop({ werk }: { werk: WerkKort }) {
  const { heeft, wissel } = useContext(BiebContext), aan = heeft(werk.id);
  return <button type="button" className="tekstknop" aria-pressed={aan} onClick={() => void wissel(werk)}>{aan ? <BookmarkCheck size={14} aria-hidden="true" /> : <BookmarkPlus size={14} aria-hidden="true" />}{aan ? 'Bewaard' : 'Bewaar'}</button>;
}

// ---- Korte meldingen
const MeldContext = createContext<(t: string) => void>(() => {});
export const useMelding = () => useContext(MeldContext);
export function MeldLeverancier({ children }: { children: ReactNode }) {
  const [t, zet] = useState('');
  useEffect(() => { if (!t) return; const id = setTimeout(() => zet(''), 4000); return () => clearTimeout(id); }, [t]);
  return <MeldContext.Provider value={zet}>{children}<div className={cn('pointer-events-none fixed bottom-7 left-1/2 z-[60] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[10px] border border-cine-line-strong bg-cine-surface-3 px-4 py-2.5 text-[14px] text-cine-fg shadow-lg transition-[opacity,translate] duration-200', t ? 'opacity-100' : 'translate-y-4 opacity-0')} role="status" aria-live="polite">{t}</div></MeldContext.Provider>;
}

// ---- Dialoog en citeren
export function Dialoog({ titel, sluit, children }: { titel: string; sluit: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="dialoog" aria-labelledby={id} onCancel={e => { e.preventDefault(); sluit(); }} onClick={e => { if (e.target === ref.current) sluit(); }}>
      <div className="dialoog-in"><header><h2 id={id}>{titel}</h2><button type="button" className="icoonknop" onClick={sluit} aria-label="Sluiten"><X size={17} aria-hidden="true" /></button></header>{children}</div>
    </dialog>
  );
}
export function Kopieer({ tekst, wat }: { tekst: string; wat: string }) {
  const [ok, zet] = useState(false), meld = useMelding();
  return <button type="button" className="tekstknop" onClick={() => navigator.clipboard.writeText(tekst).then(() => { zet(true); setTimeout(() => zet(false), 1500); }, () => meld('Kopiëren lukte niet; selecteer de tekst.'))}>{ok ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{ok ? 'Gekopieerd' : wat}</button>;
}
export function CiteerKnop({ werk }: { werk: WerkKort }) {
  const [open, zet] = useState(false);
  return (
    <>
      <button type="button" className="tekstknop" onClick={() => zet(true)}><Quote size={14} aria-hidden="true" />Citeer</button>
      {open && (
        <Dialoog titel="Citeren" sluit={() => zet(false)}>
          {([['APA', apa(werk), 'apa'], ['BibTeX', bibtex(werk), 'bibtex'], ['RIS', ris(werk), 'ris']] as const).map(([naam, tekst, vorm]) => (
            <section key={naam} className="citeer"><div><h3>{naam}</h3><span><Kopieer tekst={tekst} wat="Kopieer" /><a className="tekstknop" download href={`${basePath}/api/v1/werken/${encodeURIComponent(werk.id)}/verwijzing?vorm=${vorm}`}><FileText size={14} aria-hidden="true" />Bestand</a></span></div><pre>{tekst}</pre></section>
          ))}
          <p className="klein-grijs">Gemaakt uit de metadata van het instituut. Ontbreekt een auteur of nummer daar, dan ontbreekt het hier ook.</p>
        </Dialoog>
      )}
    </>
  );
}

// ---- Publicatie in een lijst
export function Auteurs({ namen, max = 6, rapport }: { namen: string[]; max?: number; /** Namen die Lexicon in het document las, als het instituut er geen noemt. */ rapport?: string[] }) {
  if (!namen.length && rapport?.length) return <span title="Het instituut noemt geen auteurs; deze namen staan in het document zelf">{rapport.slice(0, max).join(', ')}{rapport.length > max && ` en ${rapport.length - max} anderen`} <span className="text-cine-fg-3">(uit het document)</span></span>;
  if (!namen.length) return <span>de site noemt geen auteurs</span>;
  return <>{namen.slice(0, max).map((a, i) => <span key={a}>{i > 0 && ', '}<a href={auteurHref(a)}>{a}</a></span>)}{namen.length > max && ` en ${namen.length - max} anderen`}</>;
}
export const bijPagina = (w: { id: string; document?: true; vrij?: true; pdf?: string; delen?: true }) => (p: number, c?: string) => { const h = plekHref(w, p, c), t = `${w.delen ? 'deel' : 'p.'} ${p}`; return w.document || w.pdf ? <a href={h} {...buiten(h)}>{t}</a> : <>{t}</>; };
export const Instituutnaam = ({ naam }: { naam: string }) => <span className="font-semibold text-cine-fg">{naam}</span>;
const actie = 'tekstknop';
export function WerkRegel({ werk, titel, fragment, paginas, via, extra, lexicon, open: begin = false, kies, gekozen = false }: { /** Toont de publicatie in het vak naast de lijst. */ kies?: () => void; gekozen?: boolean; werk: WerkKort; titel?: Stuk[]; fragment?: Stuk[]; paginas?: number[]; via?: string[]; extra?: ReactNode; lexicon?: Treffer['lexicon']; /** de metadata meteen tonen */ open?: boolean }) {
  const [open, zetOpen] = useState(begin), [samen, zetSamen] = useState(false), id = useId(), { aan } = useKeusLijst();
  useEffect(() => zetOpen(begin), [begin, werk.id]);
  return (
    <VertaalGroep><article className={cn('werk', aan && 'met-vak')} data-gekozen={gekozen || undefined} onClick={kies && (e => { if (!(e.target as HTMLElement).closest('a,button,input,label,summary,select') && !getSelection()?.toString()) kies(); })}>
      <a href={werkHref(werk.id)} tabIndex={-1} aria-hidden="true" className="werk-omslag"><Omslag w={werk} stil /></a><KiesVakje werk={werk} />
      <h3><a href={werkHref(werk.id)}><T t={werk.titel} taal={werk.taal} toon={titel && <Markeer stukken={titel} />} /></a></h3>
      <UitgeverRegel werk={werk} className="mt-1.5 mb-1" />
      <p className="werk-meta">{werk.jaar} · {SOORT[werk.soort]}{werk.nummer ? ` · ${werk.nummer}` : ''} · <Auteurs namen={werk.auteurs} rapport={werk.auteursRapport} />{werk.volledig && <> <Duidlabel d={D.HERKOMST.gelezen} toon="keus" className="ml-1 h-[19px] align-[1px]">volledig gelezen</Duidlabel></>}</p>
      {!!fragment?.length && <p className="werk-fragment"><T t={fragment.map(s => s.t).join('')} taal={werk.taal} toon={<Markeer stukken={fragment} />} /></p>}
      {kies && <button type="button" className="voorproefknop" aria-pressed={gekozen} onClick={kies}>{gekozen ? 'In beeld' : 'Bekijk'}</button>}
      {lexicon && !open && <LexiconStrook velden={lexicon.velden} className="mt-2" zonder={[...(werk.opdrachtgever ? ['opdrachtgever'] : []), ...(lexicon.velden.find(v => v.veld === 'documentnummer')?.oordeel === 'gelijk' ? ['documentnummer'] : [])]} />}
      {!!paginas?.length && <p className="werk-paginas">In de volledige tekst op {paginas.map((p, i) => <span key={p}>{i > 0 && ', '}{bijPagina(werk)(p)}</span>)}</p>}
      {!!via?.length && <p className="werk-paginas">Gevonden via het begrip {via.join(' en ')}</p>}
      {extra}
      <div className="werk-acties">
        <BewaarKnop werk={werk} /><CiteerKnop werk={werk} />
        <VertaalKnop />
        {aan && werk.samen && <button type="button" className={actie} aria-expanded={samen} onClick={() => zetSamen(!samen)}><Sparkles size={14} aria-hidden="true" />{samen ? 'Samenvatting verbergen' : 'Vat samen'}</button>}
        {lexicon ? <button type="button" className={actie} aria-expanded={open} aria-controls={id} onClick={() => zetOpen(!open)}>{open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}{open ? 'Metadata verbergen' : `Alle metadata (${lexicon.velden.length})`}</button> : werk.volledig && <a className={actie} href={`${werkHref(werk.id)}#metadata`}>Metadata</a>}
        {werk.geciteerdDoor > 0 && <a className={actie} href={`${werkHref(werk.id)}#geciteerd`}>Geciteerd door {werk.geciteerdDoor}</a>}
        {werk.uitspraken > 0 && <a className={actie} href={`${werkHref(werk.id)}#uitspraken`}>{werk.uitspraken} {werk.uitspraken === 1 ? 'uitspraak' : 'uitspraken'}</a>}
        {werk.versies > 0 && <a className={actie} href={`${werkHref(werk.id)}#versies`}>{werk.versies + 1} versies</a>}
        {werk.stellingen > 0 && <a className="tekstknop nadruk" href={`${werkHref(werk.id)}#stellingen`}>Bewijs bij {werk.stellingen} {werk.stellingen === 1 ? 'stelling' : 'stellingen'}</a>}
        {werk.document && <a className={actie} href={documentHref(werk.id, { vorm: 'assistent' })}><MessagesSquare size={14} aria-hidden="true" />Vraag</a>}
        {werk.vrij ? <a className="tekstknop nadruk rechts" href={documentHref(werk.id)}><BookOpenText size={14} aria-hidden="true" />Lees hier</a> : werk.pdf ? <span className="rechts"><Uit naar={werk.pdf}>PDF bij {werk.instituut}</Uit></span> : <span className="rechts"><Uit naar={werk.url}>{werk.instituut}</Uit></span>}
      </div>
      {samen && <SamenPaneel werk={werk} />}
      {lexicon && open && <div id={id} className="mt-3 rounded-[12px] border border-cine-line bg-cine-bg p-3.5 md:p-4"><MetadataBeeld velden={lexicon.velden} taal={werk.taal} uitgever={werk.uitgever} instituut={werk.instituut} auteurs={werk.auteurs} termen={lexicon.termen} kern={lexicon.kern} alleTermen={href('/begrippen', { werk: werk.id, alles: '1' })} link={bijPagina(werk)}
        kop={<p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-cine-fg"><Sparkles className="size-3.5 text-cine-accent" aria-hidden="true" />Uit het rapport gelezen door Indentia Lexicon</p>} /><div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1"><TekenUitleg /><a className="tekstknop" href={`${werkHref(werk.id)}#metadata`}>Naar de vindplaatsen</a></div></div>}
    </article></VertaalGroep>
  );
}
/** Een publicatie in een smalle lijst: klein omslag, titel, instituut en jaar. */
export const WerkKlein = ({ w }: { w: WerkKort }) => <li className="met-omslag"><Omslag w={w} stil className="w-[32px]" /><span className="min-w-0"><a href={werkHref(w.id)}><T t={w.titel} taal={w.taal} /></a><small>{w.instituut} {w.jaar}</small></span></li>;
export const Begrippen = ({ lijst }: { lijst: { id: string; nl: string }[] }) => <span className="chips">{lijst.map(b => <a key={b.id} className="chip" href={begripHref(b.id)}>{b.nl}</a>)}</span>;

/** Staafjes per jaar. Met `kies` wordt elk staafje een knop. */
export function Jaren({ jaren, kies, van, tot }: { jaren: { jaar: number; aantal: number }[]; kies?: (j: number) => void; van?: number; tot?: number }) {
  if (jaren.length < 2) return null;
  const a = jaren[0].jaar, z = jaren[jaren.length - 1].jaar, max = Math.max(...jaren.map(j => j.aantal)), per = new Map(jaren.map(j => [j.jaar, j.aantal]));
  return (
    <figure className="jaren"><div>{Array.from({ length: z - a + 1 }, (_, i) => a + i).map(j => {
      const n = per.get(j) ?? 0, titel = `${j}: ${n}`, h = { height: `${n ? Math.max(4, (n / max) * 100) : 0}%` }, uit = (van && j < van) || (tot && j > tot);
      return kies ? <button key={j} type="button" title={titel} aria-label={`${titel} publicaties, kies dit jaar`} disabled={!n} className={uit ? 'uit-bereik' : undefined} onClick={() => kies(j)}><i style={h} /></button> : <span key={j} title={titel}><i style={h} /></span>;
    })}</div><figcaption><span>{a}</span><span>{z}</span></figcaption></figure>
  );
}

// ---- Zoekveld met suggesties
export interface Suggestie { soort: 'begrip' | 'term' | 'auteur'; id: string; tekst: string; extra: string }
export const SUGGESTIE: Record<Suggestie['soort'], string> = { begrip: 'begrip', term: 'begrip uit een rapport', auteur: 'auteur' };
export const suggestieHref = (s: Suggestie) => (s.soort === 'begrip' ? begripHref(s.id) : s.soort === 'term' ? termHref(s.id) : auteurHref(s.tekst));
export function useSuggesties(q: string, aan: boolean): Suggestie[] {
  const [sug, zet] = useState<Suggestie[]>([]);
  useEffect(() => {
    if (!aan || q.trim().length < 2) { zet([]); return; }
    const c = new AbortController(), t = setTimeout(() => { api<Suggestie[]>(`/suggesties?q=${encodeURIComponent(q)}`, { signal: c.signal }).then(zet, () => {}); }, 120);
    return () => { clearTimeout(t); c.abort(); };
  }, [q, aan]);
  return sug;
}
export function Zoekveld({ waarde = '', groot = false, autoFocus = false, behoud, naar }: { waarde?: string; groot?: boolean; autoFocus?: boolean; behoud?: Record<string, string | undefined>; /** Een andere pagina dan de zoekresultaten. */ naar?: string }) {
  const [q, zet] = useState(waarde), [open, zetOpen] = useState(false), [actief, zetActief] = useState(-1), id = useId(), sug = useSuggesties(q, open);
  useEffect(() => { zet(waarde); }, [waarde]);
  useEffect(() => { zetActief(-1); }, [sug]);
  const ga = (s: Suggestie) => { zetOpen(false); navigate(suggestieHref(s)); };
  const stuur = (e: FormEvent) => { e.preventDefault(); if (actief >= 0 && sug[actief]) return ga(sug[actief]); zetOpen(false); navigate(href(naar ?? '/zoeken', { ...behoud, q: q.trim() })); };
  return (
    <form role="search" className={cn('relative w-full', groot ? 'max-w-[680px]' : 'max-w-[1100px]')} onSubmit={stuur} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) zetOpen(false); }}>
      <label className="sr-only" htmlFor={id}>Zoek in Scholar</label>
      <div {...(groot ? { 'data-builder-frame': 'soft' } : {})} className={cn('flex items-center gap-2 transition-shadow focus-within:ring-2 focus-within:ring-cine-accent/40', groot ? 'h-[62px] rounded-2xl pr-2.5 pl-5' : 'h-11 rounded-[10px] border border-cine-line-strong bg-cine-surface pr-1 pl-3.5')}>
        <Search className={cn('shrink-0 text-cine-fg-3', groot ? 'size-5' : 'size-4')} aria-hidden="true" />
        <input id={id} type="search" role="combobox" aria-expanded={open && sug.length > 0} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={actief >= 0 ? `${id}-${actief}` : undefined} autoComplete="off" autoFocus={autoFocus} value={q} maxLength={400}
          className={cn('min-w-0 flex-1 border-0 bg-transparent text-cine-fg outline-none placeholder:text-cine-fg-3', groot ? 'text-[17px]' : 'text-[15px]')} placeholder="Zoek een onderwerp, auteur of rapportnummer" onChange={e => { zet(e.target.value); zetOpen(true); }}
          onKeyDown={e => { if (e.key === 'ArrowDown' && sug.length) { e.preventDefault(); zetActief(a => (a + 1) % sug.length); } else if (e.key === 'ArrowUp' && sug.length) { e.preventDefault(); zetActief(a => (a <= 0 ? sug.length - 1 : a - 1)); } else if (e.key === 'Escape') zetOpen(false); }} />
        <Btn type="submit" soort="hoofd" className={groot ? 'h-10 rounded-[10px] px-5 text-[14.5px]' : undefined}>Zoek</Btn>
      </div>
      {open && sug.length > 0 && <ul id={`${id}-l`} role="listbox" className="absolute top-[calc(100%+6px)] right-0 left-0 z-20 overflow-hidden rounded-[12px] border border-cine-line-strong bg-cine-surface-2 p-1 text-left shadow-(--iu-shadow-md)">{sug.map((s, i) => <li key={s.soort + s.id} id={`${id}-${i}`} role="option" aria-selected={i === actief} className={cn('flex cursor-pointer justify-between gap-4 rounded-[8px] px-3 py-2 text-[14.5px] text-cine-fg hover:bg-cine-surface-3', i === actief && 'bg-cine-surface-3')} onMouseDown={e => { e.preventDefault(); ga(s); }}><span className="font-medium">{s.tekst}</span><span className="truncate text-[12.5px] text-cine-fg-3">{s.soort === 'auteur' ? s.extra : `${SUGGESTIE[s.soort]}${s.extra ? ` · ${s.extra}` : ''}`}</span></li>)}</ul>}
    </form>
  );
}
