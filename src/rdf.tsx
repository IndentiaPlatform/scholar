// RDF bekijken: dezelfde feiten als leesbare tabel, als graaf, en in de drie schrijfwijzen waar onderzoekers mee werken.
import { Check, Copy, Download } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { groepeer, leesTripels, naarJsonLd, naarTurtle, verkort, type RdfTerm, type Tripel } from '../shared/rdf-tekst.ts';
import { ApiFout, type Staat } from './api.ts';
import { Laden, Uit } from './delen.tsx';
import { href } from './router.ts';
import { Keuze } from './ui.tsx';

const Tripelbeeld = lazy(() => import('./tripelbeeld.tsx').then(m => ({ default: m.Tripelbeeld })));
/** Haalt een tekst op bij de server. */
export function useTekstVan(url: string): Staat<string> {
  const [s, zet] = useState<{ url: string; data?: string; fout?: ApiFout }>({ url }), [n, tel] = useState(0);
  useEffect(() => { const c = new AbortController(); zet({ url }); fetch(url, { signal: c.signal }).then(async r => { if (!r.ok) throw new ApiFout(r.status, `De server gaf een fout (${r.status}).`); zet({ url, data: await r.text() }); }).catch(e => { if (!c.signal.aborted) zet({ url, fout: e instanceof ApiFout ? e : new ApiFout(0, 'Dit is niet geladen. Controleer uw netwerk en probeer het opnieuw.') }); }); return () => c.abort(); }, [url, n]);
  return { data: s.data, fout: s.fout, laden: !s.data && !s.fout, opnieuw: () => tel(x => x + 1) };
}
export type RdfVorm = 'feiten' | 'graaf' | 'ttl' | 'jsonld' | 'nt';
export const bronHrefVan = (iri: string) => href('/bron', { iri });
const EIGEN = 'https://id.indentia.ai/';
/** Een adres met zijn naam. Eigen adressen openen in Scholar, de rest op het web. */
export function Adres({ iri, namen, kort = false }: { iri: string; namen?: Record<string, string>; kort?: boolean }) {
  const k = verkort(iri), naam = namen?.[iri], t = naam ?? k ?? (iri.startsWith(EIGEN) ? iri.slice(EIGEN.length) : iri);
  const inhoud = <>{t.length > 180 ? `${t.slice(0, 179)}…` : t}{naam && k && !kort && <span className="ml-1.5 font-mono text-[12px] text-cine-fg-3">{k}</span>}</>;
  return iri.startsWith(EIGEN) || namen?.[iri] !== undefined || k ? <a href={bronHrefVan(iri)} title={iri} className="break-words">{inhoud}</a> : <Uit naar={iri}>{inhoud}</Uit>;
}
const TYPE: Record<string, string> = { integer: 'geheel getal', double: 'getal', boolean: 'ja/nee', date: 'datum', gYear: 'jaar', gYearMonth: 'maand', dateTime: 'tijdstip' };
export function Waarde({ t, namen }: { t: RdfTerm; namen?: Record<string, string> }): ReactNode {
  if (t.soort === 'iri') return <Adres iri={t.waarde} namen={namen} />;
  if (t.soort === 'leeg') return <code>_:{t.waarde}</code>;
  if (t.soort === 'tripel') return <span className="rdf-tripel" title="Een tripelterm: dit verband wordt genoemd, niet beweerd"><Waarde t={t.s} namen={namen} /> <em><Waarde t={t.p} namen={namen} /></em> <Waarde t={t.o} namen={namen} /></span>;
  const s = t.type ? TYPE[t.type.split('#')[1] ?? ''] ?? verkort(t.type) : t.taal;
  return <span className="break-words whitespace-pre-line">{t.type?.endsWith('#boolean') ? (t.waarde === 'true' ? 'ja' : 'nee') : t.waarde}{s && <small className="ml-1.5 text-[12px] text-cine-fg-3">{s}</small>}</span>;
}
export function Kopieer({ tekst, naam = 'Kopieer' }: { tekst: string; naam?: string }) {
  const [ok, zet] = useState(false);
  return <button type="button" className="tekstknop" onClick={() => void navigator.clipboard.writeText(tekst).then(() => { zet(true); setTimeout(() => zet(false), 1600); }, () => {})}>{ok ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{ok ? 'Gekopieerd' : naam}</button>;
}
/** Turtle, JSON-LD en N-Triples met kleur voor adressen, tekst en sleutelwoorden. */
function Broncode({ tekst }: { tekst: string }) {
  const te = tekst.length > 160_000, t = te ? tekst.slice(0, 160_000) : tekst;
  const delen = useMemo(() => t.split(/("(?:[^"\\\n]|\\.)*"(?:@[\w-]+)?|<[^<>\s]*>|\bPREFIX\b|<<\(|\)>>|\b(?:isch|idoc|iglos|iid|rdf|rdfs|xsd|owl|skos|prov|dcterms|fabio|cito|foaf):[\w-]*)/g), [t]);
  return <><pre className="broncode rdf-code" lang="en" tabIndex={0}>{delen.map((d, i) => (i % 2 === 0 ? d : <span key={i} className={d[0] === '"' ? 'rdf-tekst' : d[0] === '<' && d !== '<<(' ? 'rdf-iri' : /^(PREFIX|<<\(|\)>>)$/.test(d) ? 'rdf-woord' : 'rdf-kort'}>{d}</span>))}</pre>{te && <p className="klein-grijs">Het bestand is langer dan hier past. Download het voor de volledige tekst.</p>}</>;
}
export function RdfKijker({ nt, namen, midden, download, vorm: begin = 'feiten', kop, hoog }: { nt: string; namen?: Record<string, string>; /** Dit adres staat in de graaf in het midden. */ midden?: string; /** Zonder extensie; de server levert het bestand. */ download?: (vorm: 'ttl' | 'jsonld' | 'nt') => string; vorm?: RdfVorm; kop?: ReactNode; hoog?: string }) {
  const [vorm, zet] = useState<RdfVorm>(begin), l = useMemo(() => leesTripels(nt), [nt]), tekst = useMemo(() => (vorm === 'ttl' ? naarTurtle(l) : vorm === 'jsonld' ? naarJsonLd(l).tekst : nt), [l, nt, vorm]), weg = vorm === 'jsonld' ? naarJsonLd(l).weg : 0;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{kop}<Keuze label="Vorm" waarde={vorm} kies={zet} opties={[['feiten', 'Feiten'], ['graaf', 'Graaf'], ['ttl', 'Turtle'], ['jsonld', 'JSON-LD'], ['nt', 'N-Triples']]} /><span className="text-[13px] text-cine-fg-3 tabular-nums">{l.length.toLocaleString('nl-NL')} feiten</span>
        <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">{vorm !== 'feiten' && vorm !== 'graaf' && <Kopieer tekst={tekst} />}{download && ([['ttl', 'Turtle'], ['jsonld', 'JSON-LD'], ['nt', 'N-Triples']] as const).map(([v, n]) => <a key={v} href={download(v)} download className="tekstknop"><Download size={14} aria-hidden="true" />{n}</a>)}</span></div>
      {vorm === 'feiten' ? <Feiten l={l} namen={namen} midden={midden} /> : vorm === 'graaf' ? <Suspense fallback={<Laden />}><Tripelbeeld l={l} namen={namen} midden={midden} hoog={hoog} /></Suspense> : <Broncode tekst={tekst} />}
      {weg > 0 && <p className="klein-grijs">JSON-LD kent geen tripelterm. {weg} {weg === 1 ? 'feit staat' : 'feiten staan'} daarom alleen in Turtle en N-Triples.</p>}
    </div>
  );
}
function Feiten({ l, namen, midden }: { l: Tripel[]; namen?: Record<string, string>; midden?: string }) {
  const [max, zet] = useState(12), g = useMemo(() => groepeer(l).sort((a, b) => Number((b.s as { waarde?: string }).waarde === midden) - Number((a.s as { waarde?: string }).waarde === midden)), [l, midden]);
  return <div className="flex flex-col gap-4">{g.slice(0, max).map((x, i) => <section key={i} className="rdf-onderwerp">{g.length > 1 && <h3><Waarde t={x.s} namen={namen} /></h3>}<dl>{x.per.map(({ p, o }) => <Regel key={p} p={p} o={o} namen={namen} />)}</dl></section>)}
    {g.length > max && <button type="button" className="tekstknop self-start" onClick={() => zet(max + 40)}>Nog {g.length - max} onderwerpen</button>}</div>;
}
export function Regel({ p, o, namen }: { p: string; o: RdfTerm[]; namen?: Record<string, string> }) {
  const [alles, zet] = useState(false), n = alles ? o.length : 8;
  return <div><dt>{verkort(p) === 'rdf:type' ? <a href={bronHrefVan(p)} title={p}>is een</a> : <Adres iri={p} namen={namen} />}</dt><dd><ul>{o.slice(0, n).map((x, i) => <li key={i}><Waarde t={x} namen={namen} /></li>)}</ul>{o.length > n && <button type="button" className="tekstknop" onClick={() => zet(true)}>Nog {o.length - n}</button>}</dd></div>;
}
