// De RDF-bladeraar: alles wat de graaf over één adres (IRI) weet, en alles wat ernaar verwijst. Elk adres is een link naar de volgende.
import { Box, Braces, FileText, Link2, Scale, Search, Tag, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Band } from '../band.tsx';
import type { BronAntwoord, BronRegel } from '../../shared/bron.ts';
import { INGEST } from '../../shared/types.ts';
import { verkort, type RdfTerm } from '../../shared/rdf-tekst.ts';
import { useApi } from '../api.ts';
import { getal, Haal, useTitel } from '../delen.tsx';
import { Adres, bronHrefVan, Kopieer, RdfKijker, Waarde } from '../rdf.tsx';
import { auteurHref, basePath, begripHref, href, navigate, stellingHref, termHref, useLocation, werkHref } from '../router.ts';
import { Btn, invoer, Kop, Label, Vlak } from '../ui.tsx';

const ID = 'https://id.indentia.ai/';
/** De pagina in Scholar die bij een adres hoort. */
export function schermVan(iri: string, naam?: string): [string, string] | undefined {
  const m = (re: RegExp) => re.exec(iri.startsWith(ID) ? iri.slice(ID.length) : '')?.slice(1);
  let x: string[] | undefined;
  if ((x = m(/^document\/publication\/_\/([a-z]+)\/(.+)$/))) return [werkHref(`${x[0]}-${x[1]}`), 'Open de publicatie'];
  if ((x = m(/^document\/publication\/[a-z0-9-]+\/ingest\/([0-9a-f]+)$/))) return [werkHref(`${INGEST}${x[0]}`), 'Open het document'];
  if ((x = m(/^document\/section\/_\/scholar\/([^/]+)\/\d+$/))) return [href('/werk', { id: x[0], deel: 'samenhang' }), 'Open de publicatie'];
  if ((x = m(/^scholar\/proposition\/_\/(.+)$/))) return [stellingHref(x[0]!), 'Open de stelling'];
  if ((x = m(/^glossary\/term\/_\/scholar\/(.+)$/))) return [begripHref(x[0]!), 'Open het onderwerp'];
  if ((x = m(/^glossary\/term\/_\/scholar-lexicon\/(.+)$/))) return [termHref(x[0]!), 'Open het begrip'];
  if (m(/^identity\/author-name\//) && naam) return [auteurHref(naam), 'Open de auteur'];
  if (iri.startsWith(`${ID}scholar/`) && /^[A-Z]/.test(iri.slice(ID.length + 8))) return [`${href('/ontologie')}#model`, 'Toon in het model'];
  return undefined;
}
const START: [string, string, LucideIcon][] = [['Een publicatie', `${ID}document/publication/_/nlr/cr-2024-416`, FileText], ['Een stelling met bewijs', `${ID}scholar/proposition/_/saf-eigen-land`, Scale], ['Een onderwerp', `${ID}glossary/term/_/scholar/waterstof`, Tag], ['De klasse uitspraak', `${ID}scholar/Claim`, Box], ['De eigenschap steunt', 'http://purl.org/spar/cito/supports', Link2]];
export function BronPagina() {
  const { query } = useLocation(), iri = query.get('iri') ?? '', [v, zet] = useState(iri);
  useTitel(iri ? 'RDF' : 'RDF-bladeraar');
  return (
    <div className="flex flex-col gap-4">
      <Band icoon={Braces} patroon="digitaal" naam="rdf" titel="RDF-bladeraar" onder={<form key={iri} className="flex max-w-[980px] gap-2" onSubmit={e => { e.preventDefault(); if (v.trim()) navigate(bronHrefVan(v.trim())); }}><label className="sr-only" htmlFor="iri">Adres (IRI)</label><input id="iri" className={`${invoer} font-mono text-[13px]`} defaultValue={iri} onChange={e => zet(e.target.value)} placeholder="https://id.indentia.ai/…" spellCheck={false} /><Btn type="submit" soort="hoofd"><Search aria-hidden="true" />Open</Btn></form>}>Alles in Scholar heeft een adres (IRI). Hier leest u wat de graaf over een adres weet en wat ernaar verwijst, als feiten, als graaf, of als Turtle, JSON-LD en N-Triples.</Band>
      {iri ? <Bron key={iri} iri={iri} /> : <section><Kop>Begin bijvoorbeeld bij</Kop><ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{START.map(([n, i, I]) => <li key={i}><a href={bronHrefVan(i)} className="tegel"><span className="leeg-teken size-10! rounded-[12px]! [&_svg]:size-5!" aria-hidden="true"><I /></span><span className="min-w-0"><b>{n}</b><span className="mt-1 block font-mono text-[12.5px] leading-normal break-all text-cine-fg-3">{i}</span></span></a></li>)}</ul></section>}
    </div>
  );
}
const ntVan = (t: RdfTerm): string => (t.soort === 'iri' ? `<${t.waarde}>` : t.soort === 'leeg' ? `_:${t.waarde}` : t.soort === 'tripel' ? `<<( ${ntVan(t.s)} ${ntVan(t.p)} ${ntVan(t.o)} )>>` : `${JSON.stringify(t.waarde)}${t.taal ? `@${t.taal}` : t.type ? `^^<${t.type}>` : ''}`);
const regelNt = (r: BronRegel) => `${ntVan(r.s)} <${r.p}> ${ntVan(r.o)} .`;
function Bron({ iri }: { iri: string }) {
  const s = useApi<BronAntwoord>(`/bron?${new URLSearchParams({ iri })}`);
  return <Haal staat={s} wat="Graaf lezen">{a => <Gelezen a={a} />}</Haal>;
}
function Gelezen({ a }: { a: BronAntwoord }) {
  const naam = a.namen[a.iri], scherm = schermVan(a.iri, naam), nt = useMemo(() => [...new Set([...a.uit, ...a.genoemd].map(regelNt))].join('\n'), [a]);
  const per = useMemo(() => { const m = new Map<string, BronRegel[]>(); for (const r of a.in) m.set(r.p, [...(m.get(r.p) ?? []), r]); return [...m].sort((x, y) => y[1].length - x[1].length); }, [a]);
  return (
    <div className="flex flex-col gap-4">
      <Vlak><div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"><div className="min-w-0"><p className="mb-1 flex flex-wrap gap-1.5">{a.klassen.map(k => <a key={k} href={bronHrefVan(k)}><Label toon="keus">{a.namen[k] ?? verkort(k) ?? k}</Label></a>)}</p><h2 className="text-[20px]! leading-snug">{naam ?? verkort(a.iri) ?? a.iri}</h2><p className="mt-1 flex flex-wrap items-center gap-x-3 font-mono text-[12.5px] break-all text-cine-fg-3">{a.iri}<Kopieer tekst={a.iri} naam="Kopieer adres" /></p></div>{scherm && <a className="tekstknop" href={scherm[0]}>{scherm[1]}</a>}</div></Vlak>
      {(a.uit.length > 0 || a.genoemd.length > 0) && <Vlak><RdfKijker nt={nt} namen={a.namen} midden={a.iri} download={v => `${basePath}/api/v1/bron?${new URLSearchParams({ iri: a.iri, vorm: v })}`} />{a.afgekapt && <p className="klein-grijs">Over dit adres staat meer in de graaf dan hier past.</p>}</Vlak>}
      {a.in.length > 0 && <Vlak><Kop onder={a.aantalIn > a.in.length ? `De eerste ${a.in.length} van ${getal(a.aantalIn)} feiten waarin dit adres het doel is.` : 'Feiten waarin dit adres het doel is.'}>Wat verwijst hierheen</Kop><div className="rdf-onderwerp"><dl>{per.map(([p, l]) => <Terug key={p} p={p} l={l} namen={a.namen} />)}</dl></div></Vlak>}
      <p className="klein-grijs">Graaf: {[...new Set([...a.uit, ...a.in, ...a.genoemd].map(r => r.graaf))].map((g, i) => <span key={g}>{i > 0 && ', '}<code>{g}</code></span>)}</p>
    </div>
  );
}
function Terug({ p, l, namen }: { p: string; l: BronRegel[]; namen: Record<string, string> }) {
  const [alles, zet] = useState(false), n = alles ? l.length : 10;
  return <div><dt><Adres iri={p} namen={namen} /></dt><dd><ul>{l.slice(0, n).map((r, i) => <li key={i}><Waarde t={r.s} namen={namen} /></li>)}</ul>{l.length > n && <button type="button" className="tekstknop" onClick={() => zet(true)}>Nog {l.length - n}</button>}</dd></div>;
}
