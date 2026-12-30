// De persistente tekst- en vectorindex van IndentiaDB voor alle zoekopdrachten van Scholar.
// Scholar schrijft passages (vaste verzameling, plus extra passages voor gelezen en binnengekomen documenten)
// en bibliografische termgewichten als RDF in eigen grafen, en laat IndentiaDB de Tantivy-, HNSW- en
// gewogen BM25-index bijhouden. Alle zoekopdrachten gaan via /rdf-search/query naar IndentiaDB;
// er is geen eigen zoekindex in Node waarop teruggevallen wordt.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Gegevens } from './gegevens.ts';
import { NogNietKlaar } from './http.ts';
import type { Deelvraag, ExtraPassageIndex, Passage, PassageFilter, PassageMeta, PassageZoeker } from './passages.ts';
import type { BibliografieZoeker, IndexDocument, IndexInhoud } from './zoek.ts';
import type { Graaf } from './graaf.ts';
import { GRAAF, ID_VAN } from './rdf-map.ts';
import { NS, getal, iri, q, regel, tekst } from './rdf.ts';
import { WOORDGEWICHT } from './vinder.ts';

export const PASSAGE_INDEX = 'scholar_passages';
/** Eigen index en graaf voor passages die niet in de vaste dataset zitten (haalBij en ingest). */
export const EXTRA_PASSAGE_INDEX = 'scholar_passages_extra';
/** Aantal passages per schrijfblok naar /data. */
const BLOK = 500;
/** Aantal extra passages per INSERT DATA-blok (met een DELETE WHERE per werk). */
const EXTRA_BLOK = 100;
const STEMPEL = '<urn:indentia:scholar:passages-meta>';

export function passageIndexDefinitie(dims: number, extra = false) {
  const p = (naam: string) => `${NS.isch}${naam}`;
  return {
    name: extra ? EXTRA_PASSAGE_INDEX : PASSAGE_INDEX,
    graph: extra ? GRAAF.passagesExtra : GRAAF.passages,
    text_fields: [
      { name: 'text', predicate: p('passageIndexText'), boost_10: 10 },
      // De pure passage zonder kop, voor zin-zoeken en bladzijde-aanduidingen.
      { name: 'tekst', predicate: p('passageText'), boost_10: 10 },
    ],
    vector_fields: [{ name: 'embedding', predicate: p('passageEmbedding'), dims, metric: 'cosine', m: 12, ef_construction: 64, ef_search: 64 }],
    stored_fields: [
      { name: 'work', predicate: p('passageWork') },
      { name: 'page', predicate: p('passagePage') },
      { name: 'body', predicate: p('passageText') },
      { name: 'institute', predicate: p('passageInstitute') },
      { name: 'year', predicate: p('passageYear') },
    ],
    // Zelfde volgorde bij gelijke scores als de eigen passage-index.
    order_field: { predicate: p('passageOrder') },
  };
}

/** Canonieke JSON (gesorteerde sleutels) om indexdefinities van de server te vergelijken met de gewenste. */
function canon(w: unknown): string {
  if (Array.isArray(w)) return `[${w.map(canon).join(',')}]`;
  if (w && typeof w === 'object') return `{${Object.entries(w as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${JSON.stringify(k)}:${canon(v)}`).join(',')}}`;
  return JSON.stringify(w);
}

export interface ZoekOpties {
  url: string;
  tokenMap: string;
  gegevens: Gegevens;
  graaf: Graaf;
  fetch?: typeof fetch;
}

class HttpFout extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Een zoekresultaatregel van /rdf-search/query. */
interface TrefferRegel { id?: string; score?: number; fields?: Record<string, string> }

export class IndentiaZoeker implements PassageZoeker, ExtraPassageIndex {
  readonly #url: string;
  readonly #tokenMap: string;
  readonly #gegevens: Gegevens;
  readonly #graaf: Graaf;
  readonly #fetch: typeof fetch;
  readonly #cache = new Map<string, Passage>();
  #klaar = false;
  #dims = 0;
  #extraKeten: Promise<unknown> = Promise.resolve();
  readonly #extraWerken = new Set<string>();

  constructor(o: ZoekOpties) {
    this.#url = o.url.replace(/\/$/, '');
    this.#tokenMap = o.tokenMap;
    this.#gegevens = o.gegevens;
    this.#graaf = o.graaf;
    this.#fetch = o.fetch ?? fetch;
  }

  get klaar(): boolean { return this.#klaar; }

  #token(naam: 'admin' | 'lezer'): string | undefined {
    const pad = join(this.#tokenMap, naam);
    if (!existsSync(pad)) return undefined;
    try { return readFileSync(pad, 'utf8').trim(); } catch { return undefined; }
  }

  async #json<T = unknown>(pad: string, token: string, init: RequestInit = {}): Promise<T> {
    const r = await this.#fetch(`${this.#url}${pad}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
      signal: AbortSignal.timeout(120_000),
    });
    const tekstAntwoord = await r.text();
    if (!r.ok) throw new HttpFout(r.status, `${pad}: ${r.status} ${tekstAntwoord.slice(0, 300)}`);
    return (tekstAntwoord ? JSON.parse(tekstAntwoord) : {}) as T;
  }

  /** Is de /rdf-search-API van IndentiaDB bereikbaar? */
  async beschikbaar(): Promise<boolean> {
    const admin = this.#token('admin');
    if (!admin) return false;
    try {
      await this.#json('/rdf-search/indexes', admin);
      return true;
    } catch (e) {
      if (!(e instanceof HttpFout) || e.status !== 404) console.error(`IndentiaDB /rdf-search: ${(e as Error).message.slice(0, 200)}`);
      return false;
    }
  }

  async #sparql<T = string>(vraag: string): Promise<T | undefined> {
    const admin = this.#token('admin');
    if (!admin) return undefined;
    const r = await this.#fetch(`${this.#url}/sparql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/sparql-query', accept: 'application/sparql-results+json' },
      body: vraag,
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`SPARQL ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const v = await r.json() as { results?: { bindings?: Record<string, { value?: string }>[] } };
    const eerste = v.results?.bindings?.[0];
    return (eerste ? Object.values(eerste)[0]?.value : undefined) as T | undefined;
  }

  #passageRdf(p: Passage, i: number, kop: string, dims: number, vector?: Int8Array): string {
    const w = this.#gegevens.werk.get(p.werk), s = iri(ID_VAN.passage(p.werk, p.pagina, i));
    let nt = regel(s, q('rdf', 'type'), q('isch', 'Passage')) +
      regel(s, q('isch', 'passageWork'), tekst(p.werk)) +
      regel(s, q('isch', 'passagePage'), getal(p.pagina)) +
      regel(s, q('isch', 'passageOrder'), getal(i)) +
      regel(s, q('isch', 'passageText'), tekst(p.tekst)) +
      // Zelfde tekst als de gewone zoekindex: passage plus titel, instituut, nummer en jaar.
      regel(s, q('isch', 'passageIndexText'), tekst(`${p.tekst}\n${kop}`));
    if (w) nt += regel(s, q('isch', 'passageInstitute'), tekst(w.instituut)) + regel(s, q('isch', 'passageYear'), getal(w.jaar));
    if (vector) {
      const v = vector.subarray(i * dims, (i + 1) * dims), b64 = Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
      nt += regel(s, q('isch', 'passageEmbedding'), tekst(`i8:${b64}`));
    }
    return nt;
  }

  /** Maakt of herstelt een /rdf-search-index als die ontbreekt, afwijkt of niet alle documenten bevat. */
  async #zorgVoorIndex(definitie: Record<string, unknown>, verwachtAantal: number, forceer = false): Promise<void> {
    const admin = this.#token('admin')!;
    const naam = String(definitie.name);
    let indexes: { definition?: { name?: string }; doc_count?: number }[] = [];
    try { indexes = await this.#json('/rdf-search/indexes', admin); } catch { /* hieronder opnieuw */ }
    const bestaand = indexes.find(i => i.definition?.name === naam);
    const klopt = !!bestaand && canon(bestaand.definition) === canon(definitie);
    if (!forceer && bestaand && klopt && bestaand.doc_count === verwachtAantal) return;
    const maak = async () => {
      try {
        await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
      } catch (e) {
        if (e instanceof HttpFout && e.status === 409) {
          await this.#json(`/rdf-search/indexes/${naam}`, admin, { method: 'DELETE' });
          await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
        } else throw e;
      }
    };
    // Bestaat hij al maar met een andere definitie of een afwijkend aantal, dan schoon opnieuw aanmaken.
    if (bestaand && (!klopt || (verwachtAantal >= 0 && bestaand.doc_count !== verwachtAantal))) {
      await this.#json(`/rdf-search/indexes/${naam}`, admin, { method: 'DELETE' });
      await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
    } else await maak();
    try { await this.#json(`/rdf-search/indexes/${naam}/flush`, admin, { method: 'POST', body: '{}' }); }
    catch (e) { console.error(`zoekindex opslaan mislukt: ${(e as Error).message.slice(0, 200)}`); }
  }

  /** Schrijft de vaste passages in de graaf en zorgt dat beide passage-indexen bestaan en gevuld zijn. */
  async laad(inhoud: { stukken: readonly Passage[]; vectoren: Int8Array }, meta: PassageMeta): Promise<boolean> {
    const admin = this.#token('admin');
    const lezer = this.#token('lezer');
    if (!this.#url || !admin || !lezer) return false;
    if (!(await this.beschikbaar())) return false;
    this.#dims = meta.dims;
    const stempel = `${meta.tekst.sha256}:${meta.vectoren.sha256}:${meta.dims}:${inhoud.stukken.length}:v2`;
    let aantal = -1;
    let huidig: string | undefined;
    try {
      aantal = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.passages}> { ?s a isch:Passage } }`) ?? -1);
      huidig = await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT ?v WHERE { GRAPH <${GRAAF.passages}> { ${STEMPEL} isch:passageDataset ?v } }`);
    } catch (e) { console.error(`passages in de graaf lezen mislukt: ${(e as Error).message.slice(0, 200)}`); }
    const graafKlopt = aantal === inhoud.stukken.length && huidig === stempel;
    if (!graafKlopt) {
      this.#klaar = false;
      const dims = meta.dims, kopVan = (id: string) => { const w = this.#gegevens.werk.get(id); return w ? `${w.titel} ${w.instituut} ${w.nummer ?? ''} ${w.jaar}` : ''; };
      for (let start = 0; start < Math.max(inhoud.stukken.length, 1); start += BLOK) {
        let nt = start === 0 ? regel(STEMPEL, q('isch', 'passageDataset'), tekst(stempel)) : '';
        for (let i = start; i < Math.min(start + BLOK, inhoud.stukken.length); i++) {
          const p = inhoud.stukken[i]!;
          nt += this.#passageRdf(p, i, kopVan(p.werk), dims, inhoud.vectoren.subarray(i * dims, (i + 1) * dims));
        }
        await this.#graaf.schrijf(start === 0 ? 'PUT' : 'POST', GRAAF.passages, nt);
      }
    }
    await this.#zorgVoorIndex(passageIndexDefinitie(meta.dims) as unknown as Record<string, unknown>, inhoud.stukken.length, !graafKlopt);

    // De extra graaf bevat alleen passages van dit proces: leeg maken bij het opstarten en de index gelijkzetten.
    await this.#extraInRij(async () => {
      await this.#graaf.update(`DELETE WHERE { GRAPH <${GRAAF.passagesExtra}> { ?s ?p ?o } }`);
      this.#extraWerken.clear();
      await this.#zorgVoorIndex(passageIndexDefinitie(meta.dims, true) as unknown as Record<string, unknown>, 0);
    });
    this.#cache.clear();
    this.#klaar = true;
    return true;
  }

  #extraInRij<T>(f: () => Promise<T>): Promise<T> {
    const r = this.#extraKeten.then(f, f);
    this.#extraKeten = r.catch(() => undefined);
    return r;
  }

  /** ExtraPassageIndex: zet passages van één document in de extra zoekgraaf van IndentiaDB (vervangt oude passages van dat document). */
  zet(werk: string, stukken: readonly Passage[], kop: string, vectoren?: Int8Array): Promise<void> {
    return this.#extraInRij(async () => {
      const dims = this.#dims || (vectoren ? vectoren.length / Math.max(stukken.length, 1) : 0), verwijder = `DELETE WHERE { GRAPH <${GRAAF.passagesExtra}> { ?s ${q('isch', 'passageWork')} ${tekst(werk)} } }`;
      const delen: string[] = [];
      for (let start = 0; start < Math.max(stukken.length, 1); start += EXTRA_BLOK) {
        let nt = '';
        for (let i = start; i < Math.min(start + EXTRA_BLOK, stukken.length); i++) {
          const vec = vectoren && dims > 0 ? vectoren.subarray(i * dims, (i + 1) * dims) : undefined;
          nt += this.#passageRdf(stukken[i]!, i, kop, dims, vec);
        }
        if (nt) delen.push(`${start === 0 ? `${verwijder};\n` : ''}INSERT DATA { GRAPH <${GRAAF.passagesExtra}> {\n${nt}\n} }`);
      }
      if (!delen.length) delen.push(verwijder);
      await this.#graaf.update(delen.join(';\n'));
      if (stukken.length) this.#extraWerken.add(werk); else this.#extraWerken.delete(werk);
      this.#cache.clear();
    });
  }

  /** ExtraPassageIndex: haalt alle extra passages van een document uit de extra zoekgraaf van IndentiaDB. */
  verwijder(werk: string): Promise<void> {
    return this.#extraInRij(async () => {
      await this.#graaf.update(`DELETE WHERE { GRAPH <${GRAAF.passagesExtra}> { ?s ${q('isch', 'passageWork')} ${tekst(werk)} } }`);
      this.#extraWerken.delete(werk);
      this.#cache.clear();
    });
  }

  #hitNaarPassage(h: TrefferRegel): { p: Passage; score: number } | undefined {
    const velden = h.fields ?? {};
    if (typeof velden.work !== 'string' || typeof velden.body !== 'string') return undefined;
    const pagina = Number(velden.page ?? 0), sleutel = `${velden.work}/${pagina}/${velden.body.length}:${velden.body.slice(0, 32)}`;
    let p = this.#cache.get(sleutel);
    if (!p) { p = { werk: velden.work, pagina, tekst: velden.body }; this.#cache.set(sleutel, p); }
    return { p, score: Number(h.score ?? 0) };
  }

  /** De beste passages per deelvraag uit IndentiaDB (vaste index plus, waar van toepassing, de extra index). */
  async zoekPerDeel(
    delen: readonly Deelvraag[],
    n: number,
    ruim: number,
    f: PassageFilter,
    vectoren: ReadonlyMap<string, ArrayLike<number>>,
  ): Promise<Passage[][]> {
    if (!this.#klaar) throw new NogNietKlaar('De zoekindex van IndentiaDB wordt nog opgebouwd.');
    const lezer = this.#token('lezer');
    if (!lezer) throw new Error('geen leestoken voor IndentiaDB');
    return Promise.all(delen.map(async d => {
      const talen = [...new Set([d.nl, d.en].map(t => t.trim()).filter(Boolean))];
      if (!talen.length) return [];
      const queries = talen.map(t => {
        const v = vectoren.get(t);
        return v ? { text: t, vector: Array.from(v) } : { text: t };
      });
      const filters: Record<string, unknown>[] = [];
      if (f.instituut?.length) filters.push({ field: 'institute', values: f.instituut });
      if (f.van !== undefined) filters.push({ field: 'year', min: f.van });
      if (f.tot !== undefined) filters.push({ field: 'year', max: f.tot });
      if (f.werken?.length) filters.push({ field: 'work', values: f.werken });
      if (f.zonder?.size) filters.push({ field: 'work', not_values: [...f.zonder] });
      const body: Record<string, unknown> = {
        index: PASSAGE_INDEX,
        queries,
        mode: queries.some(q => 'vector' in q) ? 'hybrid' : 'text',
        text_scoring: 'coverage',
        vector_weight: 1.0,
        text_weight: WOORDGEWICHT,
        vector_field: 'embedding',
        fields: ['text'],
        k: ruim,
        filters,
        return_fields: ['work', 'page', 'body'],
        positive_only: true,
        // Bij 11.500 passages is exacte cosine even snel en houdt de rangorde gelijk aan de oude index.
        exact: process.env.SCHOLAR_IG_EXACT !== '0',
      };
      if (!f.werken?.length) {
        body.group_field = 'work';
        body.group_limit = Math.max(3, Math.ceil(n / 3));
      }
      const antwoord = await this.#json<{ hits?: TrefferRegel[] }>('/rdf-search/query', lezer, { method: 'POST', body: JSON.stringify(body) });
      const hoofd = (antwoord.hits ?? []).map(h => this.#hitNaarPassage(h)).filter((x): x is { p: Passage; score: number } => !!x);

      const extraMogelijk = this.#extraWerken.size > 0 && (!f.werken?.length || f.werken.some(w => this.#extraWerken.has(w)));
      if (!extraMogelijk) return hoofd.map(x => x.p);
      let extra: { p: Passage; score: number }[] = [];
      try {
        const eAntwoord = await this.#json<{ hits?: TrefferRegel[] }>('/rdf-search/query', lezer, { method: 'POST', body: JSON.stringify({ ...body, index: EXTRA_PASSAGE_INDEX }) });
        extra = (eAntwoord.hits ?? []).map(h => this.#hitNaarPassage(h)).filter((x): x is { p: Passage; score: number } => !!x);
      } catch (e) { console.error(`extra zoekindex van IndentiaDB niet bevraagd: ${(e as Error).message.slice(0, 200)}`); }
      if (!extra.length) return hoofd.map(x => x.p);

      // Samenvoegen op score, met hetzelfde maximum per werk en dezelfde ruimte als de hoofdindex.
      const samen = new Map<string, { p: Passage; score: number }>(), perGroep = f.werken?.length ? ruim : Math.max(3, Math.ceil(n / 3)), tel = new Map<string, number>();
      for (const x of [...hoofd, ...extra]) { const k = `${x.p.werk}/${x.p.pagina}/${x.p.tekst}`; if (!samen.has(k) || samen.get(k)!.score < x.score) samen.set(k, x); }
      const uit: Passage[] = [];
      for (const x of [...samen.values()].sort((a, b) => b.score - a.score)) {
        if (uit.length >= ruim) break;
        const k = tel.get(x.p.werk) ?? 0;
        if (k >= perGroep) continue;
        tel.set(x.p.werk, k + 1); uit.push(x.p);
      }
      return uit;
    }));
  }

  /** Bladzijden per werk waarop alle stammen samen in de volledige tekst voorkomen, via de passage-index van IndentiaDB. */
  async paginasPerWerk(stammen: readonly string[], werkIds?: readonly string[]): Promise<Map<string, number[]>> {
    const uit = new Map<string, number[]>();
    if (!stammen.length || (werkIds && !werkIds.length)) return uit;
    const lezer = this.#token('lezer');
    if (!lezer) throw new Error('geen leestoken voor IndentiaDB');
    const text = stammen.map(s => `+"${s.replace(/["\\]/g, '')}"`).join(' ');
    const filters = werkIds?.length ? [{ field: 'work', values: [...werkIds] }] : [];
    const k = werkIds?.length ? Math.min(10000, Math.max(200, werkIds.length * 100)) : 10000;
    const vraag = (index: string) => this.#json<{ hits?: TrefferRegel[] }>('/rdf-search/query', lezer, {
      method: 'POST',
      body: JSON.stringify({ index, queries: [{ text }], mode: 'text', text_scoring: 'bm25', fields: ['tekst'], k, filters, return_fields: ['work', 'page'] }),
    });
    const extraNodig = this.#extraWerken.size > 0 && (!werkIds?.length || werkIds.some(w => this.#extraWerken.has(w)));
    const [hoofd, extra] = await Promise.all([
      vraag(PASSAGE_INDEX),
      extraNodig ? vraag(EXTRA_PASSAGE_INDEX).catch(() => ({ hits: [] as TrefferRegel[] })) : Promise.resolve({ hits: [] as TrefferRegel[] }),
    ]);
    const sets = new Map<string, Set<number>>();
    for (const h of [...(hoofd.hits ?? []), ...(extra.hits ?? [])]) {
      const w = h.fields?.work, p = Number(h.fields?.page);
      if (typeof w !== 'string' || !Number.isFinite(p)) continue;
      let s = sets.get(w); if (!s) sets.set(w, (s = new Set())); s.add(p);
    }
    for (const [w, s] of sets) uit.set(w, [...s].sort((a, b) => a - b));
    return uit;
  }
}


/** De bibliografische index (werken en uitspraken) in de persistente index van IndentiaDB. */
export const BIBLIOGRAFIE_INDEX = { werken: 'scholar_werken', uitspraken: 'scholar_uitspraken' } as const;
/** Aantal documenten per schrijfblok naar /data. */
const BIB_BLOK_TEKENS = 1_000_000;
const BIB_STEMPEL = '<urn:indentia:scholar:bibliografie-meta>';

function bibliografiePredicaten(soort: 'werken' | 'uitspraken') {
  const p = (naam: string) => `${NS.isch}${naam}`;
  const prefix = soort === 'werken' ? 'bibWerk' : 'bibUitspraak';
  return { termen: p(`${prefix}Termen`), lengte: p(`${prefix}Lengte`), item: p(`${prefix}Item`), zin: p(`${prefix}Zin`) };
}

export function bibliografieIndexDefinitie(soort: 'werken' | 'uitspraken') {
  const pred = bibliografiePredicaten(soort);
  return {
    name: BIBLIOGRAFIE_INDEX[soort],
    graph: GRAAF.bibliografie,
    weighted_field: { name: 'tekst', predicate: pred.termen, length_predicate: pred.lengte },
    text_fields: [{ name: 'zin', predicate: pred.zin, boost_10: 10 }],
    stored_fields: [{ name: 'item', predicate: pred.item }],
  };
}

function bibliografieRdf(soort: 'werken' | 'uitspraken', doc: IndexDocument, termenGesorteerd: readonly [string, number][]): string {
  const pred = bibliografiePredicaten(soort), p = (uri: string) => q('isch', uri.slice(NS.isch.length));
  const s = iri(soort === 'werken' ? ID_VAN.werk(doc.id) : ID_VAN.uitspraak(doc.id));
  const tekstTermen = termenGesorteerd.map(([t, w]) => `${t}\t${w}`).join('\n');
  return regel(s, p(pred.termen), tekst(tekstTermen)) +
    regel(s, p(pred.lengte), tekst(`${doc.lengte}`)) +
    regel(s, p(pred.item), tekst(doc.id)) +
    regel(s, p(pred.zin), tekst(doc.zinTekst));
}

function docHash(soort: 'werken' | 'uitspraken', doc: IndexDocument): string {
  const h = createHash('sha256').update(`${soort}:${doc.id}\t${doc.lengte}\t${doc.zinTekst}\n`);
  const termen = [...doc.termen].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [t, w] of termen) h.update(`${t}\t${w}\n`);
  return h.digest('hex');
}

/** Combineert de documenthashes orde-onafhankelijk en O(1) bij te werken (256-bits XOR). */
function overallHash(hashes: Iterable<string>): string {
  const uit = Buffer.alloc(32);
  for (const h of hashes) {
    const b = Buffer.from(h, 'hex');
    for (let i = 0; i < 32; i++) uit[i]! ^= b[i]!;
  }
  return uit.toString('hex');
}

export class IndentiaBibliografie implements BibliografieZoeker {
  readonly #url: string;
  readonly #tokenMap: string;
  readonly #graaf: Graaf;
  readonly #fetch: typeof fetch;
  readonly #cache = new Map<string, Map<string, number>>();
  readonly #zinCache = new Map<string, Set<string>>();
  #hashes = new Map<string, string>();
  #stamp = Buffer.alloc(32);
  #klaar = false;
  #wachtrij: Promise<unknown> = Promise.resolve();
  /** De passage-index van IndentiaDB, voor bladzijden waarop alle zoekwoorden staan. */
  passages?: IndentiaZoeker;

  constructor(o: { url: string; tokenMap: string; gegevens?: Gegevens; graaf: Graaf; fetch?: typeof fetch }) {
    this.#url = o.url.replace(/\/$/, '');
    this.#tokenMap = o.tokenMap;
    this.#graaf = o.graaf;
    this.#fetch = o.fetch ?? fetch;
  }

  get klaar(): boolean { return this.#klaar; }

  #inRij<T>(f: () => Promise<T>): Promise<T> {
    const r = this.#wachtrij.then(f, f);
    this.#wachtrij = r.catch(() => undefined);
    return r;
  }

  #token(naam: 'admin' | 'lezer'): string | undefined {
    const pad = join(this.#tokenMap, naam);
    if (!existsSync(pad)) return undefined;
    try { return readFileSync(pad, 'utf8').trim(); } catch { return undefined; }
  }

  async #json<T = unknown>(pad: string, token: string, init: RequestInit = {}): Promise<T> {
    const r = await this.#fetch(`${this.#url}${pad}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
      signal: AbortSignal.timeout(120_000),
    });
    const tekstAntwoord = await r.text();
    if (!r.ok) throw new HttpFout(r.status, `${pad}: ${r.status} ${tekstAntwoord.slice(0, 300)}`);
    return (tekstAntwoord ? JSON.parse(tekstAntwoord) : {}) as T;
  }

  async beschikbaar(): Promise<boolean> {
    const admin = this.#token('admin');
    if (!admin) return false;
    try { await this.#json('/rdf-search/indexes', admin); return true; }
    catch (e) {
      if (!(e instanceof HttpFout) || e.status !== 404) console.error(`IndentiaDB /rdf-search: ${(e as Error).message.slice(0, 200)}`);
      return false;
    }
  }

  async #sparql<T = string>(vraag: string): Promise<T | undefined> {
    const admin = this.#token('admin');
    if (!admin) return undefined;
    const r = await this.#fetch(`${this.#url}/sparql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/sparql-query', accept: 'application/sparql-results+json' },
      body: vraag,
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`SPARQL ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const v = await r.json() as { results?: { bindings?: Record<string, { value?: string }>[] } };
    const eerste = v.results?.bindings?.[0];
    return (eerste ? Object.values(eerste)[0]?.value : undefined) as T | undefined;
  }

  #stempel(inhoud: IndexInhoud): { hash: string; gesorteerd: Map<IndexDocument, [string, number][]>; hashes: Map<string, string> } {
    const gesorteerd = new Map<IndexDocument, [string, number][]>(), hashes = new Map<string, string>();
    for (const soort of ['werken', 'uitspraken'] as const) {
      for (const doc of inhoud[soort]) {
        const termen = [...doc.termen].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        gesorteerd.set(doc, termen);
        hashes.set(`${soort}:${doc.id}`, docHash(soort, doc));
      }
    }
    return { hash: overallHash(hashes.values()), gesorteerd, hashes };
  }

  /** Schrijft alle werken en uitspraken als RDF en zorgt dat beide indexen bestaan en gevuld zijn. */
  laad(inhoud: IndexInhoud): Promise<boolean> {
    return this.#inRij(async () => {
      const admin = this.#token('admin'), lezer = this.#token('lezer');
      if (!this.#url || !admin || !lezer) return false;
      if (!(await this.beschikbaar())) return false;
      const { hash, gesorteerd, hashes } = this.#stempel(inhoud);
      let huidig: string | undefined, aantalWerken = -1, aantalUitspraken = -1;
      try {
        huidig = await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT ?v WHERE { GRAPH <${GRAAF.bibliografie}> { ${BIB_STEMPEL} isch:bibDataset ?v } }`);
        aantalWerken = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.bibliografie}> { ?s isch:bibWerkItem ?i } }`) ?? -1);
        aantalUitspraken = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.bibliografie}> { ?s isch:bibUitspraakItem ?i } }`) ?? -1);
      } catch (e) { console.error(`bibliografie in de graaf lezen mislukt: ${(e as Error).message.slice(0, 200)}`); }
      const graafKlopt = huidig === hash && aantalWerken === inhoud.werken.length && aantalUitspraken === inhoud.uitspraken.length;
      if (!graafKlopt) {
        // Tijdens een volledige vervanging zoekt Scholar liever even niet dan half: Zoeker ziet `klaar === false` en vraagt het opnieuw.
        this.#klaar = false;
        this.#cache.clear(); this.#zinCache.clear();
        let blok = regel(BIB_STEMPEL, q('isch', 'bibDataset'), tekst(hash));
        let eerste = true;
        const stuur = async () => {
          if (!blok) return;
          await this.#graaf.schrijf(eerste ? 'PUT' : 'POST', GRAAF.bibliografie, blok);
          eerste = false; blok = '';
        };
        for (const soort of ['werken', 'uitspraken'] as const) {
          for (const doc of inhoud[soort]) {
            const r = bibliografieRdf(soort, doc, gesorteerd.get(doc)!);
            if (blok.length + r.length > BIB_BLOK_TEKENS) await stuur();
            blok += r;
          }
        }
        await stuur();
      }
      for (const soort of ['werken', 'uitspraken'] as const) {
        const verwacht = inhoud[soort].length, definitie = bibliografieIndexDefinitie(soort), adminToken = admin;
        let indexes: { definition?: { name?: string }; doc_count?: number }[] = [];
        try { indexes = await this.#json('/rdf-search/indexes', adminToken); } catch { /* opnieuw bij maken */ }
        const bestaand = indexes.find(i => i.definition?.name === definitie.name);
        const klopt = !!bestaand && canon(bestaand.definition) === canon(definitie);
        if (!graafKlopt || !bestaand || !klopt || bestaand.doc_count !== verwacht) {
          const maak = async () => {
            try { await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) }); }
            catch (e) {
              if (e instanceof HttpFout && e.status === 409) {
                await this.#json(`/rdf-search/indexes/${definitie.name}`, admin, { method: 'DELETE' });
                await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
              } else throw e;
            }
          };
          if (bestaand && (!klopt || bestaand.doc_count !== verwacht)) {
            await this.#json(`/rdf-search/indexes/${definitie.name}`, admin, { method: 'DELETE' });
            await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
          } else await maak();
          try { await this.#json(`/rdf-search/indexes/${definitie.name}/flush`, admin, { method: 'POST', body: '{}' }); }
          catch (e) { console.error(`zoekindex opslaan mislukt: ${(e as Error).message.slice(0, 200)}`); }
        }
      }
      this.#hashes = hashes;
      this.#stamp = Buffer.from(overallHash(hashes.values()), 'hex');
      this.#cache.clear(); this.#zinCache.clear();
      this.#klaar = true;
      return true;
    });
  }

  /** Werkt nieuwe of gewijzigde werken per document bij in de graaf en de index. */
  werkBij(documenten: readonly IndexDocument[]): Promise<boolean> {
    return this.#inRij(async () => {
      if (!this.#url || !this.#token('admin') || !this.#token('lezer')) return false;
      if (!this.#klaar) return false;
      if (!documenten.length) return true;
      const rijen: { id: string; nt: string }[] = [];
      for (const doc of documenten) {
        const termen = [...doc.termen].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)), h = docHash('werken', doc), sleutel = `werken:${doc.id}`, oud = this.#hashes.get(sleutel);
        if (oud) { const b = Buffer.from(oud, 'hex'); for (let i = 0; i < 32; i++) this.#stamp[i]! ^= b[i]!; }
        { const b = Buffer.from(h, 'hex'); for (let i = 0; i < 32; i++) this.#stamp[i]! ^= b[i]!; }
        this.#hashes.set(sleutel, h);
        rijen.push({ id: doc.id, nt: bibliografieRdf('werken', doc, termen) });
      }
      const stempelNt = regel(BIB_STEMPEL, q('isch', 'bibDataset'), tekst(this.#stamp.toString('hex')));
      let blok = stempelNt, onderwerpen: string[] = [BIB_STEMPEL];
      for (const r of rijen) {
        if (blok.length + r.nt.length > BIB_BLOK_TEKENS) { await this.#graaf.wijzig(GRAAF.bibliografie, onderwerpen, blok); blok = ''; onderwerpen = []; }
        blok += r.nt; onderwerpen.push(iri(ID_VAN.werk(r.id)));
      }
      await this.#graaf.wijzig(GRAAF.bibliografie, onderwerpen, blok);
      this.#cache.clear(); this.#zinCache.clear();
      return true;
    });
  }

  async zoekWoorden(soort: 'werken' | 'uitspraken', stammen: readonly string[]): Promise<Map<string, number>> {
    const lezer = this.#token('lezer');
    if (!lezer) throw new Error('geen leestoken voor IndentiaDB');
    if (!stammen.length) return new Map();
    const sleutel = `${soort}\0${stammen.join(' ')}`;
    const eerder = this.#cache.get(sleutel);
    if (eerder) return eerder;
    const antwoord = await this.#json<{ hits?: { score?: number; fields?: Record<string, string> }[] }>('/rdf-search/query', lezer, {
      method: 'POST',
      body: JSON.stringify({
        index: BIBLIOGRAFIE_INDEX[soort],
        queries: [{ terms: [...stammen] }],
        mode: 'text',
        text_scoring: 'weighted',
        k: 10000,
        return_fields: ['item'],
      }),
    });
    const uit = new Map<string, number>();
    for (const h of antwoord.hits ?? []) {
      const item = h.fields?.item, score = Number(h.score);
      if (typeof item === 'string' && Number.isFinite(score)) uit.set(item, score);
    }
    if (this.#cache.size >= 2000) this.#cache.delete(this.#cache.keys().next().value!);
    this.#cache.set(sleutel, uit);
    return uit;
  }

  /** Exacte woordgroep in titel, samenvatting en citaten via het Tantivy-zinveld van IndentiaDB. */
  async zoekZin(soort: 'werken' | 'uitspraken', zin: string): Promise<Set<string>> {
    const lezer = this.#token('lezer');
    if (!lezer) throw new Error('geen leestoken voor IndentiaDB');
    const p = zin.trim();
    if (!p) return new Set();
    const sleutel = `${soort}\0${p}`, eerder = this.#zinCache.get(sleutel);
    if (eerder) return eerder;
    const queryText = `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    const antwoord = await this.#json<{ hits?: { fields?: Record<string, string> }[] }>('/rdf-search/query', lezer, {
      method: 'POST',
      body: JSON.stringify({
        index: BIBLIOGRAFIE_INDEX[soort],
        queries: [{ text: queryText }],
        mode: 'text',
        text_scoring: 'bm25',
        fields: ['zin'],
        k: 10000,
        return_fields: ['item'],
      }),
    });
    const uit = new Set<string>();
    for (const h of antwoord.hits ?? []) if (typeof h.fields?.item === 'string') uit.add(h.fields.item);
    if (this.#zinCache.size >= 500) this.#zinCache.delete(this.#zinCache.keys().next().value!);
    this.#zinCache.set(sleutel, uit);
    return uit;
  }

  paginasPerWerk(stammen: readonly string[], werkIds?: readonly string[]): Promise<Map<string, number[]>> {
    if (!this.passages) return Promise.resolve(new Map());
    return this.passages.paginasPerWerk(stammen, werkIds);
  }
}
