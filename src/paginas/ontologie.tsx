import { Download, Play, Share2 } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Band } from '../band.tsx';
import { verkort, type Tripel } from '../../shared/rdf-tekst.ts';
import { Adres, RdfKijker } from '../rdf.tsx';
import { basePath, href, useLocation } from '../router.ts';
import { api, useApi } from '../api.ts';
import { getal, Haal, Laden, Uit, useTitel, EXPLAINER } from '../delen.tsx';
import type { GraafStatus } from '../../shared/types.ts';
import { REGEL } from '../../shared/duiding.ts';
import { Duidlabel } from '../duid.tsx';
import { Btn, cn, Kop, LinkKnop, Tabs, Vlak } from '../ui.tsx';

const Tripelbeeld = lazy(() => import('../tripelbeeld.tsx').then(m => ({ default: m.Tripelbeeld })));

const G = 'GRAPH <https://id.indentia.ai/sources/_/scholar>';
const VOORBEELDEN: { naam: string; q: string }[] = [
  { naam: 'Welke stellingen hebben zowel steun als tegenspraak?', q: `SELECT ?stelling (COUNT(DISTINCT ?voor) AS ?steunt) (COUNT(DISTINCT ?tegen) AS ?weerspreekt)\nWHERE { ${G} {\n  ?s a isch:Proposition ; skos:prefLabel ?stelling .\n  ?voor  rdf:reifies <<( ?u1 cito:supports ?s )>> .\n  ?tegen rdf:reifies <<( ?u2 cito:disputes ?s )>> .\n} }\nGROUP BY ?stelling ORDER BY DESC(?weerspreekt)` },
  { naam: 'Op welk rekenmodel leunt het meeste bewijs?', q: `SELECT ?groep (COUNT(?b) AS ?stukken) (COUNT(DISTINCT ?doel) AS ?stellingen)\nWHERE { ${G} {\n  ?b a isch:Assessment ; isch:independenceGroup ?groep ; rdf:reifies <<( ?u ?p ?doel )>> .\n} }\nGROUP BY ?groep ORDER BY DESC(?stukken) LIMIT 10` },
  { naam: 'Welk bewijs is door een nieuwere uitgave vervangen?', q: `SELECT ?oud ?jaarOud ?nieuw ?jaarNieuw\nWHERE { ${G} {\n  ?b dcterms:replaces ?a ; isch:year ?jaarNieuw ; rdf:reifies <<( ?un ?p1 ?s )>> .\n  ?a isch:year ?jaarOud ; rdf:reifies <<( ?uo ?p2 ?s )>> .\n  ?un isch:quotation ?nieuw . ?uo isch:quotation ?oud .\n} }\nORDER BY ?jaarNieuw` },
  { naam: 'Welke aannames dragen meer dan één hypothese?', q: `SELECT ?aanname (COUNT(DISTINCT ?h) AS ?hypothesen)\nWHERE { ${G} {\n  ?h a isch:Hypothesis ; isch:dependsOn ?a . ?a skos:prefLabel ?aanname .\n} }\nGROUP BY ?aanname HAVING (COUNT(DISTINCT ?h) > 1)` },
  { naam: 'Publicaties over windenergie en alles wat daaronder valt', q: `SELECT ?jaar ?instituut ?titel\nWHERE { ${G} {\n  ?b skos:broader* <https://id.indentia.ai/glossary/term/_/scholar/windenergie> .\n  ?w dcterms:subject ?b ; dcterms:title ?titel ; isch:year ?jaar ; isch:institute ?instituut .\n} }\nORDER BY DESC(?jaar) LIMIT 25` },
  { naam: 'Teken: stellingen, bewijs en publicaties over waterstofvliegtuigen (CONSTRUCT)', q: `CONSTRUCT { ?b rdf:reifies <<( ?u ?p ?s )>> . ?u prov:wasQuotedFrom ?w . ?s skos:prefLabel ?t . ?w dcterms:title ?titel }\nWHERE { ${G} {\n  ?s a isch:Proposition ; skos:prefLabel ?t ; dcterms:subject <https://id.indentia.ai/glossary/term/_/scholar/waterstofvliegtuig> .\n  ?b rdf:reifies <<( ?u ?p ?s )>> . ?u prov:wasQuotedFrom ?w . ?w dcterms:title ?titel .\n} }` },
  { naam: 'Wie verwijst naar wie?', q: `SELECT ?van ?naar\nWHERE { ${G} {\n  ?a cito:cites ?b ; dcterms:title ?van . ?b dcterms:title ?naar .\n} }\nORDER BY ?van` },
];
interface Cel { type: string; value: unknown }
interface Uitkomst { soort: 'tabel' | 'ja-nee' | 'graaf'; kolommen: string[]; rijen: Record<string, Cel>[]; antwoord?: boolean; tekst?: string; afgekapt: boolean; ms: number }
const toon = (c?: Cel): string => (!c ? '' : typeof c.value === 'string' ? c.value : JSON.stringify(c.value));

interface ModelGegevens { klassen: { iri: string; naam: string; en?: string; uitleg?: string; onder: string[]; aantal: number }[]; eigenschappen: { iri: string; naam: string; van: string[]; naar: string[]; aantal: number; object: boolean }[]; gebruik: { van: string; p: string; naar: string; n: number }[] }
interface VormAntwoord { op: string; vormen: { klasse: string; aantal: number; regels: { pad: string; min?: number; max?: number; type?: string; klasse?: string; uit?: string[]; vanaf?: number; tot?: number; bericht?: string; fouten: number; voorbeelden?: string[] }[] }[] }

export function Ontologie() {
  useTitel('Ontologie');
  const { query } = useLocation(), deel = query.get('deel') ?? 'model', h = useApi<{ graaf: GraafStatus }>('/herkomst');
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Share2} patroon="ruimte" titel="De graaf onder Scholar">Publicaties, begrippen, uitspraken, stellingen en ketens staan als verbonden feiten in een IndentiaGraph (RDF 1.2). Hier ziet u het model, toetst u de gegevens aan de regels, en stelt u er vragen aan. <Haal staat={h} wat="Graaf controleren">{d => (d.graaf.staat === 'gereed' ? <span>{getal(d.graaf.triples)} feiten, waaronder {getal(d.graaf.bewijs)} beoordelingen.</span> : <span className="text-cine-negative">{d.graaf.melding}</span>)}</Haal></Band>
      <Tabs label="Onderdeel" items={[['model', 'Model'], ['klassen', 'Klassen en eigenschappen'], ['regels', 'Regels (SHACL)'], ['sparql', 'SPARQL'], ['bestanden', 'Bestanden']].map(([id, naam]) => ({ naam, href: href('/ontologie', { deel: id === 'model' ? undefined : id }), nu: deel === id }))} />
      {deel === 'klassen' ? <Klassen /> : deel === 'regels' ? <Regels /> : deel === 'sparql' ? <Sparql /> : deel === 'bestanden' ? <Bestanden /> : <ModelDeel />}
    </div>
  );
}

function ModelDeel() {
  const m = useApi<ModelGegevens>('/model');
  return <>
    <Vlak id="model"><Kop onder="Een beoordeling zegt: deze uitspraak steunt of weerspreekt die stelling, volgens deze persoon, met deze kracht. Dat verband staat er als bewering van de beoordelaar en niet als feit. Zo staat ook een omschrijving van een taalmodel los van een definitie uit het rapport.">Het model in één tekening</Kop><Model /><p className="klein-grijs mt-3">Een beoordeling is technisch een RDF 1.2-tripelterm. Wat een taalmodel schreef, heeft een eigen eigenschap (<code>isch:generatedDescription</code>) en vervangt nooit een citaat. Hergebruikte vocabulaires: SKOS, PROV-O, CiTO, FaBiO, Dublin Core en FOAF. <Uit naar={`${EXPLAINER}/claimboek/`}>Uitleg over het claimboek</Uit></p></Vlak>
    <Vlak><Kop onder="Getekend uit de graaf zelf: een lijn staat er alleen als die klassen echt zo verbonden zijn, met het aantal keer.">Het model zoals het gevuld is</Kop><Haal staat={m} wat="Model lezen">{d => <Suspense fallback={<Laden />}><Tripelbeeld l={modelTripels(d)} namen={modelNamen(d)} hoog="min(74dvh, 780px)" /></Suspense>}</Haal></Vlak>
  </>;
}
const iriT = (waarde: string) => ({ soort: 'iri', waarde }) as const, RDFT = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const modelTripels = (d: ModelGegevens): Tripel[] => [...d.klassen.filter(k => k.aantal > 0).map(k => ({ s: iriT(k.iri), p: iriT(RDFT), o: iriT('http://www.w3.org/2002/07/owl#Class') })), ...d.gebruik.filter(g => !g.van.includes('/fabio/') && !g.naar.includes('/fabio/')).map(g => ({ s: iriT(g.van), p: iriT(`${g.p}#n=${g.n}`), o: iriT(g.naar) }))];
const modelNamen = (d: ModelGegevens): Record<string, string> => ({ ...Object.fromEntries(d.klassen.map(k => [k.iri, `${k.naam} (${getal(k.aantal)})`])), ...Object.fromEntries(d.gebruik.map(g => [`${g.p}#n=${g.n}`, `${d.eigenschappen.find(e => e.iri === g.p)?.naam ?? verkort(g.p) ?? g.p} ${getal(g.n)}`])) });

function Klassen() {
  const m = useApi<ModelGegevens>('/model');
  return <Haal staat={m} wat="Model lezen">{d => { const namen = Object.fromEntries([...d.klassen, ...d.eigenschappen].map(k => [k.iri, k.naam])); return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Vlak><Kop onder="Met het aantal in de graaf. Klik om de klasse in de bladeraar te openen.">Klassen</Kop><div className="tabel-rol"><table><thead><tr><th>Klasse</th><th>Betekenis</th><th className="num">Aantal</th></tr></thead><tbody>{[...d.klassen].sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam)).map(k => <tr key={k.iri}><td><Adres iri={k.iri} namen={namen} /></td><td className="text-[13.5px]">{k.uitleg}{k.onder.length > 0 && <span className="block text-cine-fg-3">soort van {k.onder.map((o, i) => <span key={o}>{i > 0 && ', '}<Adres iri={o} namen={namen} kort /></span>)}</span>}</td><td className="num">{getal(k.aantal)}</td></tr>)}</tbody></table></div></Vlak>
      <Vlak><Kop onder="Van welke klasse naar welke klasse of welk soort waarde.">Eigenschappen</Kop><div className="tabel-rol"><table><thead><tr><th>Eigenschap</th><th>Van</th><th>Naar</th><th className="num">Verbanden</th></tr></thead><tbody>{[...d.eigenschappen].sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam)).map(e => <tr key={e.iri}><td><Adres iri={e.iri} namen={namen} /></td><td>{e.van.map(v => <Adres key={v} iri={v} namen={namen} kort />)}</td><td>{e.naar.map(v => <Adres key={v} iri={v} namen={namen} kort />)}</td><td className="num">{e.object ? getal(e.aantal) : ''}</td></tr>)}</tbody></table></div></Vlak>
    </div>); }}</Haal>;
}
function Regels() {
  const v = useApi<VormAntwoord>('/vormen'), kort = (i?: string) => (i ? verkort(i) ?? i : '');
  return <Haal staat={v} wat="Alle feiten nalopen">{d => { const fouten = d.vormen.reduce((n, x) => n + x.regels.reduce((m, r) => m + r.fouten, 0), 0); return (
    <Vlak><Kop onder={`Elke regel is zojuist op de hele graaf toegepast. ${fouten === 0 ? 'Alles voldoet.' : `${getal(fouten)} feiten voldoen niet.`}`} rechts={<LinkKnop href={`${basePath}/api/v1/vormen.ttl`} download><Download aria-hidden="true" />shapes.ttl</LinkKnop>}>Regels waar de gegevens aan voldoen</Kop>
      <div className="tabel-rol"><table><thead><tr><th>Klasse</th><th>Eigenschap</th><th>Regel</th><th>Uitkomst</th></tr></thead><tbody>{d.vormen.flatMap(x => x.regels.map((r, i) => <tr key={x.klasse + r.pad}><td>{i === 0 && <><Adres iri={x.klasse} /><span className="block text-[12.5px] text-cine-fg-3">{getal(x.aantal)} stuks</span></>}</td><td><Adres iri={r.pad} /></td>
        <td className="text-[13.5px]">{r.bericht ?? [r.min === 1 && r.max === 1 ? 'precies één' : r.min ? `minstens ${r.min}` : r.max ? `hoogstens ${r.max}` : '', r.type && `van het type ${kort(r.type)}`, r.klasse && `een ${kort(r.klasse)}`, r.uit && `uit ${r.uit.join(', ')}`, r.vanaf !== undefined && r.tot !== undefined ? `van ${r.vanaf} tot en met ${r.tot}` : r.vanaf !== undefined && `vanaf ${r.vanaf}`].filter(Boolean).join(', ')}</td>
        <td>{r.fouten === 0 ? <Duidlabel d={REGEL.voldoet} toon="goed">voldoet</Duidlabel> : <><Duidlabel d={REGEL.fout} toon="nee">{getal(r.fouten)} fout</Duidlabel>{r.voorbeelden?.map(b => <span key={b} className="block text-[12.5px]"><Adres iri={b} /></span>)}</>}</td></tr>))}</tbody></table></div></Vlak>); }}</Haal>;
}
function Bestanden() {
  const l: [string, string, string][] = [['graaf.nt.gz', 'De hele graaf', 'Alle openbare feiten als N-Triples (RDF 1.2), ingepakt met gzip.'], ['ontologie.ttl', 'De ontologie', 'Klassen en eigenschappen van Scholar in Turtle.'], ['vormen.ttl', 'De regels', 'SHACL-vormen waar de gegevens aan voldoen, in Turtle.']];
  return <Vlak><Kop onder="Om zelf mee verder te werken, bijvoorbeeld in Protégé, Python (rdflib) of een eigen triplestore.">Downloaden</Kop><ul className="flex flex-col">{l.map(([b, n, u]) => <li key={b} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-cine-line py-3 first:border-0"><span><strong className="font-medium text-cine-fg">{n}</strong><span className="block text-[13.5px] text-cine-fg-3">{u}</span></span><LinkKnop href={`${basePath}/api/v1/${b}`} download><Download aria-hidden="true" />{b}</LinkKnop></li>)}</ul>
    <p className="klein-grijs mt-3">Eén publicatie, stelling of begrip als RDF vindt u bij het onderdeel zelf, onder RDF. De tripelterm (<code>&lt;&lt;( … )&gt;&gt;</code>) is nieuw in RDF 1.2; oudere programma's kennen hem nog niet.</p></Vlak>;
}
function Sparql() {
  const { query } = useLocation(), [q, zet] = useState(query.get('q') ?? VOORBEELDEN[0].q), [r, zetR] = useState<Uitkomst | null>(null), [fout, zetF] = useState(''), [bezig, zetB] = useState(false);
  const vraag = (v = q) => { zetB(true); zetF(''); api<Uitkomst>('/sparql', { body: { vraag: v } }).then(x => { zetR(x); zetB(false); }, e => { zetF((e as Error).message); zetR(null); zetB(false); }); };
  const csv = () => { if (!r) return; const cel = (t: string) => (/[",\n;]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t), t = [r.kolommen.join(','), ...r.rijen.map(x => r.kolommen.map(k => cel(toon(x[k]))).join(','))].join('\n'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`\ufeff${t}`], { type: 'text/csv' })); a.download = 'scholar-sparql.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  return (
    <Vlak><Kop onder="U kunt alleen lezen. Voorvoegsels hoeft u niet te schrijven. Met CONSTRUCT of DESCRIBE krijgt u RDF terug, ook als graaf.">Stel een vraag in SPARQL</Kop>
      <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
        <ul className="flex flex-col gap-0.5">{VOORBEELDEN.map(v => <li key={v.naam}><button type="button" aria-pressed={q === v.q} onClick={() => { zet(v.q); vraag(v.q); }} className={cn('w-full cursor-pointer rounded-[8px] px-3 py-2 text-left text-[13.5px] leading-snug text-cine-fg-2 hover:bg-cine-surface-2 hover:text-cine-fg', q === v.q && 'bg-cine-surface-3 font-medium text-cine-fg')}>{v.naam}</button></li>)}</ul>
        <form className="flex min-w-0 flex-col gap-3" onSubmit={e => { e.preventDefault(); vraag(); }}><label className="sr-only" htmlFor="sparql">SPARQL-vraag</label><textarea id="sparql" className="w-full resize-y rounded-[10px] border border-cine-line-strong bg-cine-bg p-3.5 font-mono text-[13px] leading-[1.6] text-cine-fg outline-none focus-visible:border-cine-accent" value={q} spellCheck={false} rows={12} onChange={e => zet(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); vraag(); } }} /><p className="flex flex-wrap items-center gap-x-4 gap-y-2"><Btn type="submit" soort="hoofd" disabled={bezig}><Play aria-hidden="true" />Vraag uitvoeren</Btn><span className="text-[13px] text-cine-fg-3">of Cmd/Ctrl + Enter</span></p></form>
      </div>
      {bezig && <Laden wat="De graaf zoekt" />}
      {fout && <p className="mt-4 text-[14px] text-cine-negative" role="alert">{fout}</p>}
      {r && !bezig && <div className="mt-5 flex flex-col gap-2 border-t border-cine-line pt-4"><div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-[13px] text-cine-fg-3">{r.soort === 'tabel' ? `${r.rijen.length} ${r.rijen.length === 1 ? 'rij' : 'rijen'}${r.afgekapt ? ' (de rest is weggelaten)' : ''}` : r.soort === 'ja-nee' ? (r.antwoord ? 'Ja' : 'Nee') : 'RDF'} in {r.ms} ms</p>{r.soort === 'tabel' && r.rijen.length > 0 && <button type="button" className="tekstknop" onClick={csv}><Download size={14} aria-hidden="true" />CSV</button>}</div>
        {r.soort === 'tabel' && r.rijen.length > 0 && <div className="tabel-rol"><table><thead><tr>{r.kolommen.map(k => <th key={k}>{k}</th>)}</tr></thead><tbody>{r.rijen.map((x, i) => <tr key={i}>{r.kolommen.map(k => <td key={k} className={/^-?\d+(\.\d+)?$/.test(toon(x[k])) ? 'num' : undefined}>{x[k]?.type === 'uri' ? <Adres iri={String(x[k]!.value)} /> : toon(x[k])}</td>)}</tr>)}</tbody></table></div>}
        {r.soort === 'graaf' && r.tekst && <RdfKijker nt={heleRegels(r.tekst)} vorm="graaf" />}</div>}
    </Vlak>
  );
}
/** Een afgekapt antwoord kan midden in een regel eindigen. */
const heleRegels = (t: string) => t.split('\n').filter(x => /\.\s*$/.test(x)).join('\n');

/** Klassen en hun verbanden, als SVG met echte tekst. */
function Model() {
  const vak = (x: number, y: number, t: string, sub: string, kl = '') => <g className={`vak ${kl}`} transform={`translate(${x} ${y})`}><rect width="150" height="50" rx="7" /><text x="75" y="21">{t}</text><text x="75" y="38" className="sub">{sub}</text></g>;
  const lijn = (d: string, t: string, tx: number, ty: number, anker: 'middle' | 'start' | 'end' = 'middle') => <g className="lijn"><path d={d} markerEnd="url(#pijl)" /><text x={tx} y={ty} style={{ textAnchor: anker }}>{t}</text></g>;
  return (
    <div className="tabel-rol"><svg viewBox="0 0 1000 402" className="model" role="img" aria-label="Een uitspraak is geciteerd uit een publicatie. Een beoordeling verbindt een uitspraak met een stelling. Een hypothese wordt getoetst met een stelling, heeft een maatregel als oorzaak en een effect als gevolg, en rust op aannames. Een besluit rust op een hypothese. Een begrip wordt beschreven in een rapport, en een veld is gelezen uit een rapport.">
      <defs><marker id="pijl" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" /></marker></defs>
      {vak(2, 14, 'Begrip', 'skos:Concept')}{vak(2, 138, 'Publicatie', 'isch:Publication', 'bron')}{vak(2, 262, 'Auteursnaam', 'isch:AuthorName')}{vak(250, 14, 'Begrip in rapport', 'TermDescription', 'lees')}{vak(250, 344, 'Gelezen veld', 'MetadataReading', 'lees')}
      {vak(250, 138, 'Uitspraak', 'isch:Claim', 'bron')}{vak(415, 14, 'Beoordeling', 'isch:Assessment', 'kern')}{vak(580, 138, 'Stelling', 'isch:Proposition', 'kern')}
      {vak(580, 262, 'Hypothese', 'isch:Hypothesis')}{vak(250, 262, 'Aanname', 'isch:Assumption')}{vak(848, 14, 'Besluit', 'isch:Decision')}{vak(848, 180, 'Effect', 'isch:Effect')}{vak(848, 262, 'Maatregel', 'isch:Measure')}
      {lijn('M152 39H244', 'beschreven in', 199, 31)}{lijn('M300 64C296 112 230 122 158 146', 'staat in', 292, 108, 'start')}{lijn('M250 369H202V180H158', 'gelezen uit', 210, 336, 'start')}{lijn('M77 138V70', 'gaat over', 85, 105, 'start')}{lijn('M77 188V256', 'geschreven door', 85, 226, 'start')}{lijn('M250 163H158', 'komt uit', 203, 155)}
      {lijn('M400 163H574', 'steunt of weerspreekt', 487, 180)}{lijn('M490 64V157', 'noemt dit verband', 498, 105, 'start')}{lijn('M655 262V194', 'getoetst met', 647, 232, 'end')}
      {lijn('M580 287H406', 'rust op', 493, 279)}{lijn('M730 276C790 270 790 212 842 206', 'leidt tot', 796, 250, 'start')}{lijn('M730 292H842', 'heeft als oorzaak', 786, 310)}{lijn('M848 40C768 54 790 214 706 257', 'rust op', 772, 105, 'end')}
    </svg></div>
  );
}
