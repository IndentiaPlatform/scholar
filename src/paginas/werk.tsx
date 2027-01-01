import { BookOpen, ExternalLink, FileText, MessagesSquare, Target } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { VERF } from '../patroon.ts';
import { Omslag } from '../omslag.tsx';
import { INGEST, type Bewijs, type Samenvatting, type TermKort, type Uitspraak, type Veld, type Werk, type WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Auteurs, Begrippen, BewaarKnop, bijPagina, CiteerKnop, datumKort, getal, Haal, Instituutnaam, Laden, SOORT, Uit, useTitel, WerkKlein, WerkRegel } from '../delen.tsx';
import { bronHrefVan, RdfKijker, useTekstVan } from '../rdf.tsx';
import { GEEN, LexiconKop, werkDeel } from '../voorproef.tsx';
import { basePath, doclangHref, documentHref, href, ketenHref, plekHref, stellingHref, updateQuery, useLocation } from '../router.ts';
import { SamenVlak, useKeusLijst } from '../samenvatting.tsx';
import { TermRij } from '../termen.tsx';
import { Kop, LinkKnop, PaginaKop, Tabs, Vlak } from '../ui.tsx';
import { MetadataBeeld, TekenUitleg, UitgeverRegel } from '../metadata-beeld.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { InWiki } from '../wiki/bij.tsx';
import { VeldenPaneel } from '../velden.tsx';
import { assistentHref } from './assistent.tsx';
import { Zij } from './begrippen.tsx';
import { UitspraakKaart } from './zoeken.tsx';

const WerkSamenhang = lazy(() => import('./samenhang.tsx').then(m => ({ default: m.WerkSamenhang })));

interface Gelezen { velden: Veld[]; termen: number; letterlijk: number; lexicon: string; model: string; /** Er is geen vrije PDF; Lexicon las de pagina van het instituut. */ bron?: 'pagina' }
interface WerkAntwoord {
  werk: Werk; kort: WerkKort; iri: string; uitspraken: Uitspraak[]; begrippen: { id: string; nl: string; en: string }[]; versies: WerkKort[]; verwijst: WerkKort[]; geciteerdDoor: WerkKort[]; verwant: WerkKort[];
  stellingen: { id: string; tekst: string; bewijs: Bewijs[] }[]; uitgelezen: Gelezen | null; samengevat: Samenvatting | null;
}
export function WerkPagina() {
  const { query } = useLocation(), id = query.get('id') ?? '';
  return <Haal staat={useApi<WerkAntwoord>(`/werken/${encodeURIComponent(id)}`)} wat="Publicatie laden">{d => <Inhoud key={d.werk.id} d={d} />}</Haal>;
}
function Inhoud({ d }: { d: WerkAntwoord }) {
  const { werk: w, kort, uitgelezen: u } = d, ingest = w.id.startsWith(INGEST), { aan } = useKeusLijst(), { query } = useLocation(), deel = ['metadata', 'samenhang', 'rdf'].includes(query.get('deel') ?? '') ? query.get('deel')! : '';
  useCitatieKop(w, kort);
  useTitel(w.titel);
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);
  const delen: [string, string, number | undefined][] = [['metadata', 'Metadata', u?.velden.length || undefined], ['begrippen', 'Begrippen', u?.termen || undefined], ['stellingen', 'Stellingen', d.stellingen.length || undefined], ['uitspraken', 'Uitspraken', d.uitspraken.length || undefined], ['geciteerd', 'Geciteerd door', d.geciteerdDoor.length || undefined], ['verwijst', 'Verwijst naar', d.verwijst.length || undefined], ['versies', 'Andere versies', d.versies.length || undefined]];
  const er = delen.filter(x => x[2]);
  return (
    <div className="flex flex-col gap-5">
      <header className="werk-kop" style={{ ['--v' as string]: VERF[kort.gebied][1] }}><Omslag w={kort} className="w-[74px] md:w-[150px]" /><div className="flex min-w-0 flex-1 flex-col gap-3.5">
        <VertaalGroep><PaginaKop titel={<span className="block max-w-[70ch]"><T t={w.titel} taal={w.taal} /></span>} boven={<><Instituutnaam naam={w.instituut} /><span>{SOORT[w.soort]}{w.nummer ? ` · ${w.nummer}` : ''} · {w.jaar}</span><VertaalKnop className="ml-2" wat="Titel" /></>}>
          {w.titelAlt && <p className="mb-1 text-[16px]"><T t={w.titelAlt} /></p>}<UitgeverRegel werk={kort} className="mb-1.5" /><p className="text-[14.5px]"><Auteurs namen={kort.auteurs} rapport={kort.auteursRapport} max={30} /></p>{w.bron && w.bron !== w.nummer && w.bron !== kort.uitgever.reeks && <p className="mt-1 text-[13px] text-cine-fg-3">{w.bron}</p>}
        </PaginaKop></VertaalGroep>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{kort.vrij && <LinkKnop soort="hoofd" href={documentHref(w.id)}><FileText aria-hidden="true" />Lees hier</LinkKnop>}{kort.pdf && <LinkKnop soort={kort.vrij ? undefined : 'hoofd'} href={kort.pdf} target="_blank" rel="noreferrer"><FileText aria-hidden="true" />PDF bij {w.instituut}</LinkKnop>}{!w.zonderAdres && <LinkKnop href={w.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Pagina bij de bron</LinkKnop>}<BewaarKnop werk={kort} /><CiteerKnop werk={kort} /><a className="tekstknop" href={kort.document ? documentHref(w.id, { vorm: 'assistent' }) : assistentHref(`Wat zijn de belangrijkste uitkomsten van "${w.titel}" (${w.instituut}, ${w.jaar}), en wat zeggen andere publicaties daarover?`)}><MessagesSquare size={14} aria-hidden="true" />Vraag de assistent</a>{aan && kort.samen && <a className="tekstknop" href={ketenHref(w.id)}><Target size={14} aria-hidden="true" />Effectketen</a>}</div>
        {!deel && er.length > 1 && <nav aria-label="Op deze pagina" className="flex flex-wrap gap-1.5">{d.samengevat && <a href="#ai-samenvatting" className="chip">AI-samenvatting</a>}{er.map(([id, naam, n]) => <a key={id} href={`#${id}`} className="chip">{naam} <span className="text-cine-fg-3 tabular-nums">{n}</span></a>)}</nav>}
      </div></header>
      <Tabs label="Onderdeel" items={[
        { naam: 'Overzicht', href: werkDeel(w.id), nu: !deel }, ...(kort.document ? [{ naam: kort.vrij ? 'Lezen' : 'Document', href: documentHref(w.id), nu: false }] : []), ...(kort.doclang ? [{ naam: 'DocLang Viewer', href: doclangHref(w.id), nu: false }] : []), { naam: 'Metadata', href: werkDeel(w.id, 'metadata'), nu: deel === 'metadata', aantal: u?.velden.length || undefined },
        { naam: 'Samenhang', href: werkDeel(w.id, 'samenhang'), nu: deel === 'samenhang' }, { naam: 'RDF', href: werkDeel(w.id, 'rdf'), nu: deel === 'rdf' }]} />
      {deel === 'samenhang' ? <Suspense fallback={<Laden />}><WerkSamenhang id={w.id} laag={query.get('laag') === 'tussen' ? 'tussen' : 'binnen'} kies={l => updateQuery({ laag: l }, { replace: true })} hoog="max(480px, calc(100dvh - 330px))" /></Suspense>
        : deel === 'rdf' ? <WerkRdf id={w.id} iri={d.iri} titel={w.titel} /> : deel === 'metadata' ? <MetadataDeel w={w} kort={kort} u={u} /> : <>
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4">
          {u && u.velden.length > 0 && <Vlak id="metadata"><MetadataBeeld velden={u.velden} taal={w.taal} uitgever={kort.uitgever} instituut={w.instituut} auteurs={kort.auteurs} link={u.bron ? undefined : bijPagina(kort)} kop={<LexiconKop pagina={u.bron === 'pagina'} />} /><div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1"><TekenUitleg /><a className="tekstknop" href={werkDeel(w.id, 'metadata')}>Alle velden met vindplaats</a></div></Vlak>}
          {w.samenvatting ? <VertaalGroep><Vlak><Kop rechts={<VertaalKnop wat="Samenvatting" />}>Samenvatting</Kop><p className="max-w-[78ch] text-[15px] leading-[1.68] text-cine-fg-2"><T t={w.samenvatting} taal={w.taal} /></p></Vlak></VertaalGroep> : ingest ? null : <p className="melding">Het instituut geeft bij deze publicatie geen samenvatting{w.volledig ? '. De volledige tekst is wel gelezen.' : '.'}</p>}
          <SamenVlak werk={kort} klaar={d.samengevat} beschikbaar={aan} />
          {u && u.termen > 0 && <Termen id={w.id} u={u} />}
          {w.volledig && w.tekstlaag === false && <p className="melding" id="metadata">Van dit rapport zijn geen begrippen en metadata gelezen: de PDF bestaat uit plaatjes en bevat geen leesbare tekst.</p>}
          {d.stellingen.length > 0 && <Vlak id="stellingen"><Kop>Bewijs bij stellingen</Kop>{d.stellingen.map(s => <VertaalGroep key={s.id}><div className="bij-stelling"><a href={stellingHref(s.id)} className="font-medium text-cine-fg hover:text-cine-accent"><T t={s.tekst} taal="nl" /></a>{s.bewijs.map(b => <blockquote key={b.id} className={b.houding === 'steunt' ? 'voor' : 'tegen'}><small>{b.houding === 'steunt' ? 'Steunt' : 'Weerspreekt'}, {b.pagina ? bijPagina(kort)(b.pagina, b.citaat) : 'samenvatting'}</small><T t={b.citaat} taal={b.taal} /></blockquote>)}<p><VertaalKnop /></p></div></VertaalGroep>)}</Vlak>}
          {d.uitspraken.length > 0 && <Vlak id="uitspraken"><Kop onder="Letterlijke zinnen, door de computer gekozen op signaalwoorden. Niemand heeft ze beoordeeld.">Uitspraken in deze publicatie</Kop><div>{d.uitspraken.map(x => <UitspraakKaart key={x.id} eigen t={{ uitspraak: x, werk: kort }} />)}</div></Vlak>}
          {d.geciteerdDoor.length > 0 && <Lijst id="geciteerd" titel={`Geciteerd door (${d.geciteerdDoor.length})`} werken={d.geciteerdDoor} uitleg="Alleen verwijzingen vanuit rapporten waarvan de volledige tekst is doorgewerkt." />}
          {d.verwijst.length > 0 && <Lijst id="verwijst" titel={`Verwijst naar (${d.verwijst.length})`} werken={d.verwijst} uitleg="Herkend aan een DOI, een rapportnummer of een volledige titel in de tekst." />}
          {d.versies.length > 0 && <Lijst id="versies" titel="Andere versies" werken={d.versies} uitleg={d.versies.some(v => v.id.startsWith(INGEST)) || ingest ? 'Dezelfde publicatie uit een andere bron, met een eigen kopie van de tekst.' : 'Zelfde titel in een van de drie bestanden.'} />}
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          {d.begrippen.length > 0 && <Zij titel="Onderwerpen"><Begrippen lijst={d.begrippen} /></Zij>}
          <InWiki werk={w.id} />
          <VertaalGroep><Zij titel={<span className="flex items-center justify-between gap-2">Verwante publicaties<VertaalKnop klein wat="Verwante publicaties" /></span>}><ul className="compact">{d.verwant.map(v => <WerkKlein key={v.id} w={v} />)}</ul></Zij></VertaalGroep>
          <Zij titel="Herkomst"><dl className="feiten">
            <dt>{ingest ? 'Versie van' : 'Opgehaald'}</dt><dd>{datumKort(w.opgehaald)}</dd>
            {w.doi && <><dt>DOI</dt><dd><Uit naar={`https://doi.org/${w.doi}`}>{w.doi}</Uit></dd></>}
            {w.licentie && <><dt>Licentie</dt><dd>{w.licentie}</dd></>}
            <dt>Gelezen</dt><dd>{w.volledig ? (w.tekstlaag === false ? 'PDF zonder leesbare tekst' : `volledige tekst, ${w.paginas} pagina's`) : ingest ? (kort.document ? 'volledige tekst' : 'alleen titel en gegevens, er zat geen tekst bij') : 'titel, auteurs en samenvatting'}</dd>
            {w.sha256 && <><dt>Bronrecord</dt><dd><code title={w.sha256}>{w.sha256.slice(0, 16)}…</code></dd></>}
            {w.pdfSha256 && <><dt>PDF</dt><dd><code title={w.pdfSha256}>{w.pdfSha256.slice(0, 16)}…</code></dd></>}
            <dt>In de graaf</dt><dd><a href={werkDeel(w.id, 'rdf')}>RDF</a>, <a href={bronHrefVan(d.iri)}>bladeren</a></dd>
          </dl></Zij>
          {!ingest && <Zij titel="In Google Scholar">
            <p><Uit naar={w.vergelijking?.zoeklink ?? `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${w.titel}"`)}`}>Zoek deze titel daar</Uit></p>
            {w.vergelijking && (w.vergelijking.belemmeringen.length ? <><p className="klein-grijs">Wat Google Scholar hier in de weg zit:</p><ul className="lijst text-[13.5px]">{w.vergelijking.belemmeringen.map(b => <li key={b}>{BELEMMERING[b] ?? b}</li>)}</ul></> : <p className="klein-grijs">Bij dit rapport vonden we geen technische belemmering voor Google Scholar.</p>)}
          </Zij>}
        </aside>
      </div></>}
    </div>
  );
}
/** Alle velden, waar ze staan, en hoe ze zich verhouden tot de site van het instituut. */
function MetadataDeel({ w, kort, u }: { w: Werk; kort: WerkKort; u: Gelezen | null }) {
  if (!u?.velden.length) return <p className="melding">{w.volledig && w.tekstlaag === false ? 'Van dit rapport is geen metadata gelezen: de PDF bestaat uit plaatjes en bevat geen leesbare tekst.' : u ? 'Lexicon vond in deze publicatie geen metadata.' : GEEN}</p>;
  return <Vlak id="metadata"><Kop onder={u.bron ? 'Van deze publicatie is geen PDF vrij beschikbaar. Indentia Lexicon las de tekst op de pagina van het instituut.' : 'Gelezen door Indentia Lexicon op de eerste bladzijden, en vergeleken met de site van het instituut.'}>Metadata uit de publicatie</Kop><VeldenPaneel velden={u.velden} taal={w.taal} beeld={<div className="flex flex-col gap-3"><MetadataBeeld velden={u.velden} taal={w.taal} uitgever={kort.uitgever} instituut={w.instituut} auteurs={kort.auteurs} link={u.bron ? undefined : bijPagina(kort)} /><TekenUitleg /></div>} link={u.bron ? () => null : (p, c) => (kort.vrij ? <a href={documentHref(w.id, { p, c })}>lees p. {p}</a> : kort.pdf ? <Uit naar={plekHref(kort, p)}>open in de PDF</Uit> : null)} /><p className="klein-grijs mt-3">Lexicon {u.lexicon}, model {u.model}.</p></Vlak>;
}
function WerkRdf({ id, iri, titel }: { id: string; iri: string; titel: string }) {
  const adres = `${basePath}/api/v1/werken/${encodeURIComponent(id)}/rdf`, s = useTekstVan(adres);
  return <Vlak><Kop onder="Titel, auteurs, onderwerpen, hoofdstukken, uitspraken en gelezen metadata van deze publicatie, zoals ze in de graaf staan." rechts={<a className="tekstknop" href={bronHrefVan(iri)}>Bekijk in de RDF-bladeraar</a>}>RDF</Kop><Haal staat={s} wat="RDF laden">{nt => <Suspense fallback={<Laden />}><RdfKijker nt={nt} namen={{ [iri]: titel }} midden={iri} download={v => `${adres}?vorm=${v}&download=1`} hoog="max(460px, calc(100dvh - 440px))" /></Suspense>}</Haal></Vlak>;
}
/** Zotero, Mendeley en Google Scholar lezen deze velden uit de kop van de pagina. */
function useCitatieKop(w: Werk, kort: WerkKort): void {
  useEffect(() => {
    const zet = (naam: string, waarde?: string) => { if (!waarde) return; const m = document.createElement('meta'); m.name = naam; m.content = waarde; m.dataset.citatie = ''; document.head.append(m); };
    zet('citation_title', w.titel); for (const a of w.auteurs ?? []) zet('citation_author', a); zet('citation_publication_date', w.datum.replaceAll('-', '/')); zet('citation_doi', w.doi); zet('citation_technical_report_number', w.nummer); zet('citation_technical_report_institution', kort.uitgever.naam ?? w.instituut); zet('citation_language', w.taal); zet('citation_abstract_html_url', w.url); zet('citation_pdf_url', kort.pdf);
    return () => document.head.querySelectorAll('meta[data-citatie]').forEach(m => m.remove());
  }, [w, kort]);
}
export const BELEMMERING: Record<string, string> = {
  metatags: 'de pagina heeft geen citatiegegevens voor zoekmachines', 'pdf-koppeling': 'de pagina noemt de PDF niet in de citatiegegevens', 'max 5 MB': 'de PDF is groter dan 5 MB',
  doorzoekbaar: 'de PDF bevat geen leesbare tekst', robots: 'robots.txt houdt zoekmachines buiten',
};
const Lijst = ({ id, titel, werken, uitleg }: { id: string; titel: string; werken: WerkKort[]; uitleg: string }) => <Vlak id={id} className="px-0! pb-1!"><div className="px-4 md:px-5"><Kop onder={uitleg}>{titel}</Kop></div><div className="werken">{werken.map(w => <WerkRegel key={w.id} werk={w} />)}</div></Vlak>;

/** De begrippen van dit ene rapport: eerst die het zelf uitlegt, dan die het vaakst voorkomen. */
function Termen({ id, u }: { id: string; u: Gelezen }) {
  const d = useApi<{ totaal: number; termen: TermKort[] }>(`/termen?${new URLSearchParams({ werk: id, volgorde: 'rapporten', per: '8' })}`).data;
  return (
    <Vlak id="begrippen" className="px-0! pb-1!"><div className="px-4 md:px-5"><Kop onder={u.letterlijk ? `${u.letterlijk === 1 ? 'Eén begrip legt' : `${u.letterlijk} begrippen legt`} het rapport zelf uit; bij de andere staat een omschrijving van een taalmodel.` : 'Het rapport legt deze begrippen niet in één zin uit. De omschrijvingen zijn van een taalmodel.'} rechts={<LinkKnop href={href('/begrippen', { werk: id, alles: '1' })}><BookOpen aria-hidden="true" />Alle {getal(u.termen)}</LinkKnop>}>Begrippen in dit rapport</Kop></div>
      {d && <ul>{d.termen.map(t => <TermRij key={t.id} t={t} bron={false} />)}</ul>}</Vlak>
  );
}
