// De persistente tekst- en vectorindex van IndentiaDB voor de passages van Scholar.
// Scholar schrijft de passages één keer als RDF in een eigen graaf en laat IndentiaDB
// de Tantivy- en HNSW-index bijhouden. Zoeken gaat via /rdf-search/query; valt dat uit,
// dan gebruikt Passages zijn eigen index zoals voorheen.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Gegevens } from './gegevens.ts';
import type { Deelvraag, Passage, PassageFilter, PassageMeta, PassageZoeker } from './passages.ts';
import type { BibliografieZoeker, IndexDocument, IndexInhoud } from './zoek.ts';
import type { Graaf } from './graaf.ts';
import { GRAAF, ID_VAN } from './rdf-map.ts';
import { NS, getal, iri, q, regel, tekst } from './rdf.ts';
import { WOORDGEWICHT } from './vinder.ts';

export const PASSAGE_INDEX = 'scholar_passages';
/** Aantal passages per schrijfblok naar /data. */
const BLOK = 500;
const STEMPEL = '<urn:indentia:scholar:passages-meta>';

export function passageIndexDefinitie(dims: number) {
  const p = (naam: string) => `${NS.isch}${naam}`;
  return {
    name: PASSAGE_INDEX,
    graph: GRAAF.passages,
    text_fields: [{ name: 'text', predicate: p('passageIndexText'), boost_10: 10 }],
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

export class IndentiaZoeker implements PassageZoeker {
  readonly #url: string;
  readonly #tokenMap: string;
  readonly #gegevens: Gegevens;
  readonly #graaf: Graaf;
  readonly #fetch: typeof fetch;
  readonly #cache = new Map<string, Passage>();
  #klaar = false;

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

  /** Schrijft de passages in de graaf en zorgt dat de index bestaat en gevuld is. */
  async laad(inhoud: { stukken: readonly Passage[]; vectoren: Int8Array }, meta: PassageMeta): Promise<boolean> {
    const admin = this.#token('admin');
    const lezer = this.#token('lezer');
    if (!this.#url || !admin || !lezer) return false;
    if (!(await this.beschikbaar())) return false;
    const stempel = `${meta.tekst.sha256}:${meta.vectoren.sha256}:${meta.dims}:${inhoud.stukken.length}:v2`;
    let aantal = -1;
    let huidig: string | undefined;
    try {
      aantal = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.passages}> { ?s a isch:Passage } }`) ?? -1);
      huidig = await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT ?v WHERE { GRAPH <${GRAAF.passages}> { ${STEMPEL} isch:passageDataset ?v } }`);
    } catch (e) { console.error(`passages in de graaf lezen mislukt: ${(e as Error).message.slice(0, 200)}`); }
    const graafKlopt = aantal === inhoud.stukken.length && huidig === stempel;
    if (!graafKlopt) {
      const dims = meta.dims;
      for (let start = 0; start < inhoud.stukken.length; start += BLOK) {
        let nt = start === 0 ? regel(STEMPEL, q('isch', 'passageDataset'), tekst(stempel)) : '';
        for (let i = start; i < Math.min(start + BLOK, inhoud.stukken.length); i++) {
          const p = inhoud.stukken[i]!;
          const w = this.#gegevens.werk.get(p.werk);
          const s = iri(ID_VAN.passage(p.werk, p.pagina, i));
          nt += regel(s, q('rdf', 'type'), q('isch', 'Passage'));
          nt += regel(s, q('isch', 'passageWork'), tekst(p.werk));
          nt += regel(s, q('isch', 'passagePage'), getal(p.pagina));
          nt += regel(s, q('isch', 'passageOrder'), getal(i));
          nt += regel(s, q('isch', 'passageText'), tekst(p.tekst));
          // Zelfde tekst als de eigen index: passage plus titel, instituut, nummer en jaar.
          const kop = w ? `${w.titel} ${w.instituut} ${w.nummer ?? ''} ${w.jaar}` : '';
          nt += regel(s, q('isch', 'passageIndexText'), tekst(`${p.tekst}\n${kop}`));
          if (w) {
            nt += regel(s, q('isch', 'passageInstitute'), tekst(w.instituut));
            nt += regel(s, q('isch', 'passageYear'), getal(w.jaar));
          }
          const v = inhoud.vectoren.subarray(i * dims, (i + 1) * dims);
          const b64 = Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
          nt += regel(s, q('isch', 'passageEmbedding'), tekst(`i8:${b64}`));
        }
        await this.#graaf.schrijf(start === 0 ? 'PUT' : 'POST', GRAAF.passages, nt);
      }
    }
    let indexes: { definition?: { name?: string }; doc_count?: number }[] = [];
    try { indexes = await this.#json('/rdf-search/indexes', admin); } catch { /* hieronder opnieuw */ }
    const bestaand = indexes.find(i => i.definition?.name === PASSAGE_INDEX);
    const definitie = passageIndexDefinitie(meta.dims);
    if (!graafKlopt || !bestaand || bestaand.doc_count !== inhoud.stukken.length) {
      const maak = async () => {
        try {
          await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
        } catch (e) {
          if (e instanceof HttpFout && e.status === 409) {
            await this.#json(`/rdf-search/indexes/${PASSAGE_INDEX}`, admin, { method: 'DELETE' });
            await this.#json('/rdf-search/indexes', admin, { method: 'POST', body: JSON.stringify(definitie) });
          } else throw e;
        }
      };
      await maak();
      try { await this.#json(`/rdf-search/indexes/${PASSAGE_INDEX}/flush`, admin, { method: 'POST', body: '{}' }); }
      catch (e) { console.error(`zoekindex opslaan mislukt: ${(e as Error).message.slice(0, 200)}`); }
    }
    this.#klaar = true;
    return true;
  }

  /** De beste passages per deelvraag uit IndentiaDB, in dezelfde volgorde als de eigen index. */
  async zoekPerDeel(
    delen: readonly Deelvraag[],
    n: number,
    ruim: number,
    f: PassageFilter,
    vectoren: ReadonlyMap<string, ArrayLike<number>>,
  ): Promise<Passage[][]> {
    const lezer = this.#token('lezer');
    if (!lezer) throw new Error('geen leestoken voor IndentiaDB');
    const uit: Passage[][] = [];
    for (const d of delen) {
      const talen = [...new Set([d.nl, d.en].map(t => t.trim()).filter(Boolean))];
      if (!talen.length) { uit.push([]); continue; }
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
        // Zoals de eigen besten(): alleen passages met een positieve score.
        positive_only: true,
        // Bij 11.500 passages is exacte cosine even snel en houdt de rangorde
        // gelijk aan de eigen index; bij grote verzamelingen mag dit uit.
        exact: process.env.SCHOLAR_IG_EXACT !== '0',
      };
      if (!f.werken?.length) {
        body.group_field = 'work';
        body.group_limit = Math.max(3, Math.ceil(n / 3));
      }
      const antwoord = await this.#json<{ hits?: { fields?: Record<string, string> }[] }>('/rdf-search/query', lezer, { method: 'POST', body: JSON.stringify(body) });
      const lijst: Passage[] = [];
      for (const h of antwoord.hits ?? []) {
        const velden = h.fields ?? {};
        if (typeof velden.work !== 'string' || typeof velden.body !== 'string') continue;
        const pagina = Number(velden.page ?? 0);
        const sleutel = `${velden.work}/${pagina}/${velden.body.length}:${velden.body.slice(0, 32)}`;
        let p = this.#cache.get(sleutel);
        if (!p) { p = { werk: velden.work, pagina, tekst: velden.body }; this.#cache.set(sleutel, p); }
        lijst.push(p);
      }
      uit.push(lijst);
    }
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
  return { termen: p(`${prefix}Termen`), lengte: p(`${prefix}Lengte`), item: p(`${prefix}Item`) };
}

export function bibliografieIndexDefinitie(soort: 'werken' | 'uitspraken') {
  const pred = bibliografiePredicaten(soort);
  return {
    name: BIBLIOGRAFIE_INDEX[soort],
    graph: GRAAF.bibliografie,
    weighted_field: { name: 'tekst', predicate: pred.termen, length_predicate: pred.lengte },
    stored_fields: [{ name: 'item', predicate: pred.item }],
  };
}

function bibliografieRdf(soort: 'werken' | 'uitspraken', doc: IndexDocument, termenGesorteerd: readonly [string, number][]): string {
  const pred = bibliografiePredicaten(soort);
  const s = iri(soort === 'werken' ? ID_VAN.werk(doc.id) : ID_VAN.uitspraak(doc.id));
  const tekstTermen = termenGesorteerd.map(([t, w]) => `${t}\t${w}`).join('\n');
  return regel(s, q('isch', pred.termen.slice(NS.isch.length)), tekst(tekstTermen)) +
    regel(s, q('isch', pred.lengte.slice(NS.isch.length)), tekst(`${doc.lengte}`)) +
    regel(s, q('isch', pred.item.slice(NS.isch.length)), tekst(doc.id));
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
  #hashes = new Map<string, string>();
  #stamp = Buffer.alloc(32);
  #klaar = false;

  constructor(o: { url: string; tokenMap: string; gegevens?: Gegevens; graaf: Graaf; fetch?: typeof fetch }) {
    this.#url = o.url.replace(/\/$/, '');
    this.#tokenMap = o.tokenMap;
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
        const h = createHash('sha256').update(`${soort}:${doc.id}\t${doc.lengte}\n`);
        for (const [t, w] of termen) h.update(`${t}\t${w}\n`);
        hashes.set(`${soort}:${doc.id}`, h.digest('hex'));
      }
    }
    return { hash: overallHash(hashes.values()), gesorteerd, hashes };
  }

  /** Schrijft alle werken en uitspraken als RDF en zorgt dat beide indexen bestaan en gevuld zijn. */
  async laad(inhoud: IndexInhoud): Promise<boolean> {
    const admin = this.#token('admin');
    const lezer = this.#token('lezer');
    if (!this.#url || !admin || !lezer) return false;
    if (!(await this.beschikbaar())) return false;
    this.#cache.clear();
    const { hash, gesorteerd, hashes } = this.#stempel(inhoud);
    let huidig: string | undefined, aantalWerken = -1, aantalUitspraken = -1;
    try {
      huidig = await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT ?v WHERE { GRAPH <${GRAAF.bibliografie}> { ${BIB_STEMPEL} isch:bibDataset ?v } }`);
      aantalWerken = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.bibliografie}> { ?s isch:bibWerkItem ?i } }`) ?? -1);
      aantalUitspraken = Number(await this.#sparql<string>(`PREFIX isch: <${NS.isch}>\nSELECT (COUNT(?s) AS ?n) WHERE { GRAPH <${GRAAF.bibliografie}> { ?s isch:bibUitspraakItem ?i } }`) ?? -1);
    } catch (e) { console.error(`bibliografie in de graaf lezen mislukt: ${(e as Error).message.slice(0, 200)}`); }
    const graafKlopt = huidig === hash && aantalWerken === inhoud.werken.length && aantalUitspraken === inhoud.uitspraken.length;
    if (!graafKlopt) {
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
    let indexes: { definition?: { name?: string; graph?: string; weighted_field?: { name?: string; predicate?: string; length_predicate?: string }; stored_fields?: { name?: string; predicate?: string }[] }; doc_count?: number }[] = [];
    try { indexes = await this.#json('/rdf-search/indexes', admin); } catch { /* hieronder opnieuw */ }
    for (const soort of ['werken', 'uitspraken'] as const) {
      const verwacht = inhoud[soort].length, definitie = bibliografieIndexDefinitie(soort);
      const bestaand = indexes.find(i => i.definition?.name === definitie.name);
      const klopt = !!bestaand && bestaand.definition?.graph === definitie.graph &&
        bestaand.definition?.weighted_field?.name === definitie.weighted_field.name &&
        bestaand.definition?.weighted_field?.predicate === definitie.weighted_field.predicate &&
        bestaand.definition?.weighted_field?.length_predicate === definitie.weighted_field.length_predicate &&
        (bestaand.definition?.stored_fields ?? []).some(f => f.name === 'item' && f.predicate === definitie.stored_fields[0]!.predicate);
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
        await maak();
        try { await this.#json(`/rdf-search/indexes/${definitie.name}/flush`, admin, { method: 'POST', body: '{}' }); }
        catch (e) { console.error(`zoekindex opslaan mislukt: ${(e as Error).message.slice(0, 200)}`); }
      }
    }
    this.#hashes = hashes;
    this.#stamp = Buffer.from(overallHash(hashes.values()), 'hex');
    this.#klaar = true;
    return true;
  }

  /** Werkt nieuwe of gewijzigde werken per document bij in de graaf en de index. */
  async werkBij(documenten: readonly IndexDocument[]): Promise<boolean> {
    const admin = this.#token('admin');
    const lezer = this.#token('lezer');
    if (!this.#url || !admin || !lezer) return false;
    if (!this.#klaar) return false;
    if (!documenten.length) return true;
    const gesorteerd = new Map<IndexDocument, [string, number][]>();
    for (const doc of documenten) {
      const termen = [...doc.termen].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      gesorteerd.set(doc, termen);
      const h = createHash('sha256').update(`werken:${doc.id}\t${doc.lengte}\n`);
      for (const [t, w] of termen) h.update(`${t}\t${w}\n`);
      const sleutel = `werken:${doc.id}`, nieuw = h.digest('hex'), oud = this.#hashes.get(sleutel);
      if (oud) { const b = Buffer.from(oud, 'hex'); for (let i = 0; i < 32; i++) this.#stamp[i]! ^= b[i]!; }
      { const b = Buffer.from(nieuw, 'hex'); for (let i = 0; i < 32; i++) this.#stamp[i]! ^= b[i]!; }
      this.#hashes.set(sleutel, nieuw);
    }
    const hash = this.#stamp.toString('hex');
    const nt = regel(BIB_STEMPEL, q('isch', 'bibDataset'), tekst(hash)) + documenten.map(d => bibliografieRdf('werken', d, gesorteerd.get(d)!)).join('');
    await this.#graaf.wijzig(GRAAF.bibliografie, [BIB_STEMPEL, ...documenten.map(d => iri(ID_VAN.werk(d.id)))], nt);
    this.#cache.clear();
    return true;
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
      const item = h.fields?.item;
      const score = Number(h.score);
      if (typeof item === 'string' && Number.isFinite(score)) uit.set(item, score);
    }
    if (this.#cache.size >= 200) this.#cache.delete(this.#cache.keys().next().value!);
    this.#cache.set(sleutel, uit);
    return uit;
  }
}
