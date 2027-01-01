// De enige plek waar de dataset RDF wordt. Tenant `_` voor openbare gegevens, die van de organisatie voor wat gebruikers invoeren (ADR-121).
import { createHash } from 'node:crypto';
import { INGEST, type Begrip, type Bewijs, type Dataset, type Keten, type KetenMaak, type Stelling, type Term, type Uitgelezen, type Uitspraak, type Veld, type Werk } from '../shared/types.ts';
import { deelVan, type Hoofdstuk } from '../shared/opbouw.ts';
import { datum, datumTijd, dubbel, getal, iri, NS, q, regel, slug, tekst, tripelterm, waarheid } from './rdf.ts';

/** De organisatie die deze Scholar gebruikt. Hij staat in de adressen van wat zij invoert; later veranderen maakt die los. */
export const TENANT = process.env.TENANT?.trim() || 'demo';
if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(TENANT)) throw new Error(`TENANT mag alleen kleine letters, cijfers en streepjes hebben: ${TENANT}`);
const ID = 'https://id.indentia.ai';
export const GRAAF = { corpus: `${ID}/sources/_/scholar`, tbox: `${ID}/sources/_/ontology`, oordelen: `${ID}/sources/${TENANT}/scholar-oordelen`, ingest: `${ID}/sources/${TENANT}/scholar-ingest`, passages: `${ID}/sources/_/scholar-passages`, passagesExtra: `${ID}/sources/_/scholar-passages-extra`, bibliografie: `${ID}/sources/_/scholar-bibliografie` } as const;
export const ID_VAN = {
  /** Wat via de berichtenbus binnenkwam, is van de organisatie zelf. */
  werk: (id: string) => (id.startsWith(INGEST) ? `${ID}/document/publication/${TENANT}/ingest/${id.slice(INGEST.length)}` : `${ID}/document/publication/_/${id.replace('-', '/')}`),
  uitspraak: (id: string) => `${ID}/document/claim/_/scholar/${id}`,
  verwijzing: (van: string, naar: string) => `${ID}/scholar/citation/_/${van}/${naar}`,
  /** Een hoofdstuk van een document; het nummer is de volgorde. */
  deel: (werk: string, nr: number) => `${ID}/document/section/_/scholar/${werk}/${nr}`,
  /** Een passage (stuk van één bladzijde) voor de zoekindex in IndentiaDB. */
  passage: (werk: string, pagina: number, nr: number) => `${ID}/document/passage/_/scholar/${werk}/${pagina}/${nr}`,
  naam: (a: string) => `${ID}/identity/author-name/_/scholar/${slug(a)}`,
  begrip: (id: string) => `${ID}/glossary/term/_/scholar/${id}`,
  schema: `${ID}/glossary/concept-scheme/_/scholar`,
  term: (id: string) => `${ID}/glossary/term/_/scholar-lexicon/${id}`,
  omschrijving: (term: string, werk: string) => `${ID}/glossary/definition/_/scholar-lexicon/${term}/${werk}`,
  termen: `${ID}/glossary/concept-scheme/_/scholar-lexicon`,
  lezing: (werk: string, veld: string) => `${ID}/scholar/metadata-reading/_/${werk}/${slug(veld)}`,
  lexicon: (versie: string, model: string) => `${ID}/scholar/extraction/_/lexicon-${slug(versie)}-${slug(model)}`,
  stelling: (id: string, tenant = '_') => `${ID}/scholar/proposition/${tenant}/${id}`,
  beoordeling: (id: string, tenant = '_') => `${ID}/scholar/assessment/${tenant}/${id}`,
  keten: (id: string, tenant = '_') => `${ID}/scholar/effect-chain/${tenant}/${id}`,
  element: (id: string, tenant = '_') => `${ID}/scholar/chain-element/${tenant}/${id}`,
  /** Het taalmodel dat een keten voorstelde. */
  ketenmaker: (model: string) => `${ID}/scholar/extraction/_/effect-chain-${slug(model)}`,
  redactie: `${ID}/identity/group/_/scholar/redactie`,
  /** Een schuilnaam: dezelfde persoon krijgt steeds hetzelfde adres, maar het nummer van de aanmelding staat er niet in. */
  gebruiker: (sub: string) => `${ID}/identity/person/${TENANT}/scholar/${createHash('sha256').update(`scholar\n${sub}`).digest('hex').slice(0, 24)}`,
};
const A = q('rdf', 'type');
const FABIO: Record<string, string> = { rapport: 'ReportDocument', artikel: 'Article', vakblad: 'MagazineArticle', congresbijdrage: 'ConferencePaper', proefschrift: 'DoctoralThesis', presentatie: 'Presentation', hoofdstuk: 'BookChapter', boek: 'Book', overig: 'Expression' };
const KRACHT = { weak: 1, moderate: 2, strong: 3 } as const;

export function werkRdf(w: Werk): string {
  const s = iri(ID_VAN.werk(w.id)), i = q;
  let r = regel(s, A, i('isch', 'Publication')) + regel(s, A, i('fabio', FABIO[w.soort] ?? 'Expression')) + regel(s, i('dcterms', 'title'), tekst(w.titel, w.taal)) + regel(s, i('isch', 'institute'), tekst(w.instituut)) +
    regel(s, i('isch', 'year'), getal(w.jaar)) + regel(s, i('dcterms', 'issued'), datum(w.datum)) + regel(s, i('isch', 'kind'), tekst(w.soort)) + regel(s, i('dcterms', 'language'), tekst(w.taal)) +
    regel(s, i('prov', 'hadPrimarySource'), iri(w.url)) + regel(s, i('isch', 'retrievedOn'), datum(w.opgehaald));
  if (w.nummer) r += regel(s, i('isch', 'reportNumber'), tekst(w.nummer));
  if (w.doi) r += regel(s, i('dcterms', 'identifier'), tekst(`doi:${w.doi}`));
  if (w.samenvatting) r += regel(s, i('dcterms', 'abstract'), tekst(w.samenvatting, w.taal));
  if (w.sha256) r += regel(s, i('isch', 'sourceSha256'), tekst(w.sha256));
  if (w.pdfSha256) r += regel(s, i('isch', 'fullTextSha256'), tekst(w.pdfSha256)) + regel(s, i('isch', 'pageCount'), getal(w.paginas ?? 0));
  for (const a of w.auteurs ?? []) { const n = iri(ID_VAN.naam(a)); r += regel(s, i('isch', 'authorName'), n) + regel(n, A, i('isch', 'AuthorName')) + regel(n, i('foaf', 'name'), tekst(a)); }
  for (const b of w.begrippen ?? []) r += regel(s, i('dcterms', 'subject'), iri(ID_VAN.begrip(b)));
  for (const v of w.versies ?? []) r += regel(s, i('dcterms', 'hasVersion'), iri(ID_VAN.werk(v)));
  for (const v of w.verwijst ?? []) {
    const o = iri(ID_VAN.werk(v)), plek = w.verwijstOp?.[v], c = iri(ID_VAN.verwijzing(w.id, v));
    r += regel(s, i('cito', 'cites'), o);
    if (plek) r += regel(c, A, i('isch', 'Citation')) + regel(c, i('rdf', 'reifies'), tripelterm(s, i('cito', 'cites'), o)) + regel(c, i('isch', 'page'), getal(plek[0])) + regel(c, i('isch', 'recognisedBy'), tekst(plek[1]));
  }
  return r;
}

/** De opbouw van een document, en waar elke uitspraak en elk begrip staat. */
export function opbouwRdf(werk: string, delen: readonly Hoofdstuk[], plekken: Iterable<{ iri: string; pagina: number }> = []): string {
  const w = iri(ID_VAN.werk(werk)), hoofd = delen.filter(d => d.n === 1), s = (d: Hoofdstuk) => iri(ID_VAN.deel(werk, hoofd.indexOf(d)));
  let r = '';
  hoofd.forEach((d, i) => { r += regel(w, q('dcterms', 'hasPart'), s(d)) + regel(s(d), A, q('idoc', 'Section')) + regel(s(d), q('dcterms', 'title'), tekst(d.t)) + regel(s(d), q('isch', 'page'), getal(d.p)) + regel(s(d), q('isch', 'position'), getal(i + 1)); });
  for (const p of plekken) { const d = p.pagina > 0 ? deelVan(hoofd, p.pagina) : undefined; if (d) r += regel(iri(p.iri), q('isch', 'inSection'), s(d)); }
  return r;
}

export function uitspraakRdf(u: Pick<Uitspraak, 'id' | 'werk' | 'pagina' | 'citaat' | 'taal'> & Partial<Uitspraak>, door: 'machine' | 'redactie'): string {
  const s = iri(ID_VAN.uitspraak(u.id));
  let r = regel(s, A, q('isch', 'Claim')) + regel(s, q('isch', 'quotation'), tekst(u.citaat, u.taal)) + regel(s, q('isch', 'page'), getal(u.pagina)) + regel(s, q('prov', 'wasQuotedFrom'), iri(ID_VAN.werk(u.werk))) + regel(s, q('isch', 'foundBy'), tekst(door));
  if (u.soort) r += regel(s, q('isch', 'kind'), tekst(u.soort)) + regel(s, q('isch', 'hedged'), waarheid(!u.stellig)) + regel(s, q('isch', 'quantified'), waarheid(!!u.getal));
  for (const b of u.begrippen ?? []) r += regel(s, q('dcterms', 'subject'), iri(ID_VAN.begrip(b)));
  return r;
}

/** De beoordeling reificeert `uitspraak cito:supports|disputes doel`; die tripel zelf staat nergens als feit. */
export function bewijsRdf(b: Bewijs, doel: string, wie: { iri: string; naam: string }, tenant = '_'): string {
  const s = iri(ID_VAN.beoordeling(b.id, tenant)), p = q('cito', b.houding === 'steunt' ? 'supports' : 'disputes');
  let r = regel(s, A, q('isch', 'Assessment')) + regel(s, q('rdf', 'reifies'), tripelterm(iri(ID_VAN.uitspraak(b.uitspraak)), p, iri(doel))) +
    regel(s, q('isch', 'strength'), getal(KRACHT[b.kracht])) + regel(s, q('isch', 'independenceGroup'), tekst(b.groep)) + regel(s, q('isch', 'counts'), waarheid(b.telt !== false)) +
    regel(s, q('isch', 'year'), getal(b.jaar)) + regel(s, q('prov', 'wasAttributedTo'), iri(wie.iri)) + regel(iri(wie.iri), q('foaf', 'name'), tekst(wie.naam));
  if (b.let_op) r += regel(s, q('isch', 'caveat'), tekst(b.let_op, 'nl'));
  if (b.op) r += regel(s, q('prov', 'endedAtTime'), datumTijd(b.op));
  for (const v of b.vervangt ?? []) r += regel(s, q('dcterms', 'replaces'), iri(ID_VAN.beoordeling(v, tenant)));
  return r;
}

const REDACTIE = { iri: ID_VAN.redactie, naam: 'Redactie van Scholar' };
export function stellingRdf(s: Stelling, tenant = '_', wie = REDACTIE): string {
  const i = iri(ID_VAN.stelling(s.id, tenant));
  let r = regel(i, A, q('isch', 'Proposition')) + regel(i, q('skos', 'prefLabel'), tekst(s.tekst, 'nl')) + regel(i, q('isch', 'theme'), tekst(s.thema)) + regel(i, q('prov', 'wasAttributedTo'), iri(wie.iri));
  if (s.kern) r += regel(i, q('isch', 'summary'), tekst(s.kern, 'nl'));
  for (const b of s.begrippen) r += regel(i, q('dcterms', 'subject'), iri(ID_VAN.begrip(b)));
  for (const b of s.bewijs) r += uitspraakRdf({ id: b.uitspraak, werk: b.werk, pagina: b.pagina, citaat: b.citaat, taal: b.taal }, 'redactie') + bewijsRdf(b, ID_VAN.stelling(s.id, tenant), wie, tenant);
  return r;
}

export function begripRdf(b: Begrip): string {
  const s = iri(ID_VAN.begrip(b.id));
  let r = regel(s, A, q('skos', 'Concept')) + regel(s, q('skos', 'inScheme'), iri(ID_VAN.schema)) + regel(s, q('skos', 'prefLabel'), tekst(b.nl, 'nl')) + regel(s, q('skos', 'prefLabel'), tekst(b.en, 'en'));
  for (const o of b.ook) r += regel(s, q('skos', 'altLabel'), tekst(o));
  r += b.ruimer ? regel(s, q('skos', 'broader'), iri(ID_VAN.begrip(b.ruimer))) : regel(s, q('skos', 'topConceptOf'), iri(ID_VAN.schema));
  for (const v of b.verwant) r += regel(s, q('skos', 'related'), iri(ID_VAN.begrip(v)));
  return r;
}

/** Een begrip dat Lexicon in rapporten vond. Wat het model schreef, heet `generatedDescription`; alleen een zin die het begrip zelf uitlegt, wordt `skos:definition`. */
export function termRdf(t: Term, u: Pick<Uitgelezen, 'lexicon' | 'model'>): string {
  const s = iri(ID_VAN.term(t.id));
  let r = regel(s, A, q('skos', 'Concept')) + regel(s, q('skos', 'inScheme'), iri(ID_VAN.termen)) + regel(s, q('skos', 'prefLabel'), tekst(t.nl, t.zonderNl ? 'en' : 'nl'));
  if (t.en) r += regel(s, q('skos', 'prefLabel'), tekst(t.en, 'en'));
  if (t.afkorting) r += regel(s, q('isch', 'abbreviation'), tekst(t.afkorting));
  for (const o of t.ook) r += regel(s, q('skos', 'altLabel'), tekst(o));
  if (t.begrip) r += regel(s, q('skos', 'exactMatch'), iri(ID_VAN.begrip(t.begrip)));
  for (const v of t.in) {
    const d = iri(ID_VAN.omschrijving(t.id, v.werk));
    r += regel(s, q('isch', 'describedIn'), d) + regel(d, A, q('isch', 'TermDescription')) + regel(d, q('isch', 'quotation'), tekst(v.citaat)) + regel(d, q('isch', 'page'), getal(v.pagina)) + regel(d, q('prov', 'wasQuotedFrom'), iri(ID_VAN.werk(v.werk))) + regel(d, q('isch', 'defining'), waarheid(v.bepaling)) + regel(d, q('isch', 'occurrences'), getal(v.aantal)) + regel(d, q('prov', 'wasGeneratedBy'), iri(ID_VAN.lexicon(u.lexicon, u.model)));
    if (v.omschrijving) r += regel(d, q('isch', 'generatedDescription'), tekst(v.omschrijving, v.taal));
    if (v.bepaling) r += regel(s, q('skos', 'definition'), tekst(v.citaat));
  }
  return r;
}
/** Een metadataveld zoals Lexicon het in het rapport las, naast wat het instituut op zijn site vermeldt. */
export function veldRdf(werk: string, v: Veld): string {
  const s = iri(ID_VAN.lezing(werk, v.veld));
  let r = regel(s, A, q('isch', 'MetadataReading')) + regel(s, q('prov', 'wasDerivedFrom'), iri(ID_VAN.werk(werk))) + regel(s, q('isch', 'field'), tekst(v.veld)) + regel(s, q('isch', 'reading'), tekst(v.waarde)) + regel(s, q('isch', 'verbatim'), waarheid(v.letterlijk));
  if (v.pagina) r += regel(s, q('isch', 'page'), getal(v.pagina));
  if (v.zekerheid !== undefined) r += regel(s, q('isch', 'selfReportedConfidence'), dubbel(v.zekerheid));
  if (v.oordeel) r += regel(s, q('isch', 'comparedWithCatalogue'), tekst(v.oordeel));
  if (v.catalogus) r += regel(s, q('isch', 'catalogueValue'), tekst(v.catalogus));
  return r;
}
export function lexiconRdf(u: Uitgelezen): string {
  if (!u.termen.length) return '';
  const a = iri(ID_VAN.lexicon(u.lexicon, u.model)), s = iri(ID_VAN.termen);
  return regel(s, A, q('skos', 'ConceptScheme')) + regel(s, q('skos', 'prefLabel'), tekst('Begrippen die Lexicon in de rapporten vond', 'nl')) + regel(a, A, q('prov', 'Activity')) + regel(a, q('rdfs', 'label'), tekst(`Extractie met Indentia Lexicon ${u.lexicon}, model ${u.model}`, 'nl'));
}

/** `model`: een taalmodel maakte de keten op verzoek. Dan staat hij onder tenant `demo`, met het model als maker, en is hij te onderscheiden van die van de redactie. */
export function ketenRdf(k: Keten, model?: string, tenant = model ? TENANT : '_'): string {
  const wie = model ? { iri: ID_VAN.ketenmaker(model), naam: `Taalmodel ${model}` } : REDACTIE;
  const ki = iri(ID_VAN.keten(k.id, tenant)), e = (id: string) => iri(ID_VAN.element(id, tenant));
  let r = regel(ki, A, q('isch', 'EffectChain')) + regel(ki, q('skos', 'prefLabel'), tekst(k.titel, 'nl')) + regel(ki, q('dcterms', 'description'), tekst(k.doel, 'nl')) + (k.kern ? regel(ki, q('isch', 'summary'), tekst(k.kern, 'nl')) : '') + (model ? regel(ki, q('prov', 'wasAttributedTo'), iri(wie.iri)) : '');
  const el = (id: string, klasse: string, label: string) => { r += regel(e(id), A, q('isch', klasse)) + regel(e(id), q('skos', 'prefLabel'), tekst(label, 'nl')) + regel(e(id), q('isch', 'partOf'), ki); };
  const bew = (id: string, l: Bewijs[] = []) => { for (const b of l) r += uitspraakRdf({ id: b.uitspraak, werk: b.werk, pagina: b.pagina, citaat: b.citaat, taal: b.taal }, model ? 'machine' : 'redactie') + bewijsRdf(b, ID_VAN.element(id, tenant), wie, tenant); };
  for (const x of k.effecten) el(x.id, 'Effect', x.tekst);
  for (const x of k.activiteiten) { el(x.id, 'Measure', x.tekst); if (x.jaar) r += regel(e(x.id), q('isch', 'year'), getal(x.jaar)); }
  for (const x of k.aannames) { el(x.id, 'Assumption', x.tekst); if (x.stelling) r += regel(e(x.id), q('isch', 'testedBy'), iri(ID_VAN.stelling(x.stelling))); bew(x.id, x.bewijs); }
  for (const x of k.hypothesen) {
    el(x.id, 'Hypothesis', x.tekst);
    r += regel(e(x.id), q('isch', 'cause'), e(x.oorzaak)) + regel(e(x.id), q('isch', 'effect'), e(x.effect)) + regel(e(x.id), q('isch', 'rival'), waarheid(x.soort === 'alternatief'));
    if (x.stelling) r += regel(e(x.id), q('isch', 'testedBy'), iri(ID_VAN.stelling(x.stelling)));
    for (const a of x.aannames) r += regel(e(x.id), q('isch', 'dependsOn'), e(a));
    bew(x.id, x.bewijs);
  }
  for (const i of k.indicatoren) for (const w of i.waarden) {
    el(w.id, 'Observation', `${i.tekst}: ${w.label}`);
    r += regel(e(w.id), q('isch', 'value'), dubbel(w.waarde)) + regel(e(w.id), q('isch', 'modelled'), waarheid(i.soort === 'model')) + regel(e(w.id), q('isch', 'effect'), e(i.effect)) + regel(e(w.id), q('prov', 'wasQuotedFrom'), iri(ID_VAN.werk(w.werk))) + regel(e(w.id), q('isch', 'page'), getal(w.pagina));
  }
  for (const x of k.besluiten) { el(x.id, 'Decision', x.tekst); for (const o of x.op) r += regel(e(x.id), q('isch', 'dependsOn'), e(o)); if (x.bron) r += regel(e(x.id), q('prov', 'wasQuotedFrom'), iri(ID_VAN.werk(x.bron.werk))) + regel(e(x.id), q('isch', 'page'), getal(x.bron.pagina)) + regel(e(x.id), q('isch', 'quotation'), tekst(x.bron.citaat, x.bron.taal)); }
  for (const x of k.lessen) { el(x.id, 'Lesson', x.tekst); for (const o of x.op) r += regel(e(x.id), q('isch', 'dependsOn'), e(o)); }
  return r;
}

/** Een bevinding uit een gelezen rapport, met wat andere rapporten erover zeggen (pipeline/kruisbewijs.ts bevindingen). `tekst` schreef het taalmodel. */
export type Bevinding = Pick<Uitspraak, 'id' | 'werk' | 'pagina' | 'citaat' | 'taal'> & { tekst: string; bewijs: Bewijs[] };
/** Wat een taalmodel vooraf voorstelde: een effectketen per gelezen rapport, met bewijs uit andere rapporten erbij (pipeline/kruisbewijs.ts). Hoort in een
 *  eigen graaf (`GRAAF.voorstellen`), zodat het nooit tussen het werk van de redactie staat. */
export function voorstellenRdf(ketens: readonly KetenMaak[], kruis: { model: string; bewijs: Record<string, Bewijs[]> }, bevindingen: readonly Bevinding[] = []): string {
  const wie = { iri: ID_VAN.ketenmaker(kruis.model), naam: `Taalmodel ${kruis.model}` }, uit = new Set<string>();
  const erbij = (r: string) => { for (const l of r.split('\n')) if (l) uit.add(l); };
  const bewijs = (b: Bewijs, doel: string) => erbij(uitspraakRdf({ id: b.uitspraak, werk: b.werk, pagina: b.pagina, citaat: b.citaat, taal: b.taal }, 'machine') + bewijsRdf(b, doel, wie));
  for (const { keten, model, werken } of ketens) if (keten) {
    erbij(ketenRdf(keten, model, '_') + werken.map(w => regel(iri(ID_VAN.keten(keten.id)), q('prov', 'wasDerivedFrom'), iri(ID_VAN.werk(w)))).join(''));
    for (const h of keten.hypothesen) for (const b of kruis.bewijs[h.id] ?? []) bewijs(b, ID_VAN.element(h.id));
  }
  for (const { bewijs: l, tekst: t, ...u } of bevindingen) { erbij(uitspraakRdf(u, 'machine') + regel(iri(ID_VAN.uitspraak(u.id)), q('isch', 'generatedDescription'), tekst(t, 'nl'))); for (const b of l) bewijs(b, ID_VAN.uitspraak(u.id)); }
  return `${[...uit].join('\n')}\n`;
}

/** Het hele corpus in blokken, dubbele regels eruit. */
export function* corpusRdf(d: Dataset, u: Uitgelezen, opbouw: Record<string, Hoofdstuk[]> = {}, blok = 1_500_000): Generator<string> {
  let buf = '';
  const gezien = new Set<string>();
  const voeg = function* (r: string): Generator<string> {
    for (const l of r.split('\n')) if (l && !gezien.has(l)) { gezien.add(l); buf += `${l}\n`; }
    if (buf.length > blok) { yield buf; buf = ''; }
  };
  yield* voeg(regel(iri(ID_VAN.schema), A, q('skos', 'ConceptScheme')) + regel(iri(ID_VAN.schema), q('skos', 'prefLabel'), tekst('Begrippen van Scholar', 'nl')));
  for (const b of d.begrippen) yield* voeg(begripRdf(b));
  for (const w of d.werken) yield* voeg(werkRdf(w));
  for (const u of d.uitspraken) yield* voeg(uitspraakRdf(u, 'machine'));
  for (const s of d.stellingen.stellingen) yield* voeg(stellingRdf(s));
  for (const k of d.ketens.ketens) yield* voeg(ketenRdf(k));
  yield* voeg(lexiconRdf(u));
  for (const t of u.termen) yield* voeg(termRdf(t, u));
  for (const w of u.werken) for (const v of w.velden) yield* voeg(veldRdf(w.id, v));
  const plekken = new Map<string, { iri: string; pagina: number }[]>(), plus = (w: string, x: { iri: string; pagina: number }) => { const l = plekken.get(w); if (l) l.push(x); else plekken.set(w, [x]); };
  for (const x of d.uitspraken) plus(x.werk, { iri: ID_VAN.uitspraak(x.id), pagina: x.pagina });
  for (const t of u.termen) for (const v of t.in) plus(v.werk, { iri: ID_VAN.omschrijving(t.id, v.werk), pagina: v.pagina });
  for (const [w, delen] of Object.entries(opbouw)) yield* voeg(opbouwRdf(w, delen, plekken.get(w)));
  if (buf) yield buf;
}
export { NS };
