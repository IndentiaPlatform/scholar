// De eigen IndentiaGraph van Scholar: laden bij de start, controleren, en alleen-lezen vragen voor gebruikers.
// Tokens komen uit bestanden en verlaten dit proces alleen als Authorization-header naar de graaf.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hoofdstuk } from '../shared/opbouw.ts';
import type { Dataset, GraafStatus, Uitgelezen } from '../shared/types.ts';
import { HttpError, NogNietKlaar } from './http.ts';
import { corpusRdf, GRAAF } from './rdf-map.ts';
import { NS, PREFIXEN, tekst } from './rdf.ts';

type Cel = { type: string; value: unknown; 'xml:lang'?: string; datatype?: string };
export interface SparqlUitkomst { soort: 'tabel' | 'ja-nee' | 'graaf'; kolommen: string[]; rijen: Record<string, Cel>[]; antwoord?: boolean; tekst?: string; afgekapt: boolean; ms: number }
export interface GraafOpties { url?: string; tokenMap?: string; fetch?: typeof fetch; /** Een andere toepassing bewaart haar gegevens in dezelfde databank. */ gedeeld?: boolean }
const MAX_RIJEN = 500;

/** Laat alleen leesvragen door. Tekst, IRI's en commentaar tellen niet mee bij het zoeken naar sleutelwoorden. */
export function leesvraag(q: string): 'SELECT' | 'ASK' | 'CONSTRUCT' | 'DESCRIBE' {
  const kaal = q.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, ' "" ').replace(/<[^<>"{}|^`\\\s]*>/g, ' <> ').replace(/#[^\n]*/g, ' ');
  const verboden = /\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|ADD|MOVE|COPY|SERVICE)\b/i.exec(kaal.replace(/[?$:]\w+|\w+:\w*/g, ' '));
  if (verboden) throw new HttpError(400, 'ongeldig', `${verboden[1].toUpperCase()} is hier niet toegestaan; u kunt alleen lezen.`);
  const m = /^\s*(?:(?:PREFIX\s+[\w-]*:\s*<>|BASE\s*<>|VERSION\s+"")\s*)*(SELECT|ASK|CONSTRUCT|DESCRIBE)\b/i.exec(kaal);
  if (!m) throw new HttpError(400, 'ongeldig', 'Begin met SELECT, ASK, CONSTRUCT of DESCRIBE.');
  return m[1].toUpperCase() as 'SELECT';
}

export class Graaf {
  readonly #url?: string;
  readonly #map?: string;
  readonly #fetch: typeof fetch;
  readonly #gedeeld: boolean;
  /** Het model verandert niet zolang het proces draait. */
  model?: Promise<unknown>; vormen?: Promise<unknown>;
  status: GraafStatus = { staat: 'uit', melding: 'Er is geen graaf ingesteld.', triples: 0, werken: 0, stellingen: 0, bewijs: 0 };
  constructor(o: GraafOpties) {
    this.#url = o.url?.replace(/\/$/, ''); this.#map = o.tokenMap; this.#fetch = o.fetch ?? fetch; this.#gedeeld = o.gedeeld === true;
    if (this.#url) this.status = { ...this.status, staat: 'laden', melding: 'De graaf wordt gevuld.' };
  }
  #token(naam: 'admin' | 'lezer'): string { return readFileSync(join(this.#map ?? '', naam), 'utf8').trim(); }

  async #vraag(pad: string, init: RequestInit & { token: 'admin' | 'lezer'; ms?: number }): Promise<Response> {
    if (!this.#url) throw new HttpError(503, 'graaf', 'Er is geen graaf ingesteld.');
    for (let poging = 0; ; poging++) {
      let r: Response;
      try {
        r = await this.#fetch(`${this.#url}${pad}`, { ...init, headers: { authorization: `Bearer ${this.#token(init.token)}`, ...init.headers }, redirect: 'manual', signal: AbortSignal.timeout(init.ms ?? 60_000) });
      } catch (e) {
        throw new HttpError(503, 'graaf', e instanceof Error && e.name === 'TimeoutError' ? 'De graaf antwoordde niet op tijd. Maak de vraag kleiner.' : 'De graaf is niet bereikbaar.');
      }
      if (r.ok) return r;
      const t = await r.text().catch(() => '');
      // De engine breekt een verzoek af als er tegelijk een graaf wordt aangemaakt; er is dan niets gebeurd.
      if (poging < 6 && r.status >= 500 && /projection changed/i.test(t)) { await new Promise(k => setTimeout(k, 150 * (poging + 1))); continue; }
      let melding = t.slice(0, 400);
      try { const j = JSON.parse(t) as { message?: string }; if (j.message) melding = j.message.slice(0, 400); } catch { /* geen JSON */ }
      throw new HttpError(r.status >= 500 ? 503 : 400, r.status >= 500 ? 'graaf' : 'ongeldig', `De graaf meldt: ${melding || `HTTP ${r.status}`}`);
    }
  }
  async gezond(): Promise<boolean> {
    if (!this.#url) return false;
    try { const r = await this.#fetch(`${this.#url}/health`, { signal: AbortSignal.timeout(3000) }); await r.body?.cancel(); return r.ok; } catch { return false; }
  }
  async schrijf(methode: 'PUT' | 'POST', graaf: string, body: string, type = 'application/n-triples'): Promise<void> {
    if (!body) { // de engine weigert een lege body; een lege graaf is een verwijderde graaf
      await this.#vraag(`/data?graph=${encodeURIComponent(graaf)}`, { method: 'DELETE', token: 'admin' }).then(r => r.body?.cancel(), e => { if (!/not found|404|does not exist/i.test(String((e as Error).message))) throw e; });
      return;
    }
    const r = await this.#vraag(`/data?graph=${encodeURIComponent(graaf)}`, { method: methode, token: 'admin', ms: 180_000, headers: { 'content-type': type }, body });
    await r.body?.cancel();
  }
  async rijen(q: string, token: 'admin' | 'lezer' = 'admin'): Promise<Record<string, Cel>[]> {
    const r = await this.#vraag('/sparql', { method: 'POST', token, headers: { 'content-type': 'application/sparql-query', accept: 'application/sparql-results+json' }, body: q });
    return ((await r.json()) as { results?: { bindings?: Record<string, Cel>[] } }).results?.bindings ?? [];
  }

  /** Vult de graaf en controleert daarna de aantallen tegen de dataset. Een verschil is een storing, geen detail. */
  async laad(d: Dataset, u: Uitgelezen, tbox: string, oordelen: string, opbouw: Record<string, Hoofdstuk[]> = {}): Promise<GraafStatus> {
    if (!this.#url) return this.status;
    const t0 = Date.now();
    try {
      for (let i = 0; !(await this.gezond()); i++) { if (i >= 150) throw new Error('de graaf kwam niet op tijd op'); await new Promise(k => setTimeout(k, 1000)); }
      await this.schrijf('POST', GRAAF.tbox, tbox, 'text/turtle');
      const n = async (waar: string) => Number((await this.rijen(`${PREFIXEN}\nSELECT (COUNT(*) AS ?n) WHERE { GRAPH <${GRAAF.corpus}> { ${waar} } }`))[0]?.n?.value ?? 0);
      const verwacht = { werken: d.werken.length, stellingen: d.stellingen.stellingen.length, bewijs: aantalBewijs(d), begrippen: u.termen.reduce((m, t) => m + t.in.length, 0), velden: u.werken.reduce((m, w) => m + w.velden.length, 0) };
      const stempel = `v1:${d.versie}:${d.werken.length}:${d.uitspraken.length}:${d.begrippen.length}:${d.stellingen.stellingen.length}:${d.ketens.ketens.length}:${u.termen.length}:${u.werken.length}:${Object.keys(opbouw).length}`;
      // Een eerder gevulde graaf op een blijvend volume hoeft niet opnieuw: de stempel en de tellingen zeggen of hij nog bij de dataset hoort.
      const alGevuld = await (async () => {
        try {
          const st = await this.rijen(`${PREFIXEN}\nSELECT ?v WHERE { GRAPH <${GRAAF.corpus}> { <urn:indentia:scholar:dataset> isch:datasetVersion ?v } }`);
          if (st[0]?.v?.value !== stempel) return false;
          const [werken, stellingen, bewijs, termen, begrippen, velden] = [await n('?s a isch:Publication'), await n('?s a isch:Proposition'), await n('?s a isch:Assessment'), await n('?a rdf:reifies ?t FILTER(isTRIPLE(?t))'), await n('?s a isch:TermDescription'), await n('?s a isch:MetadataReading')];
          return werken === verwacht.werken && stellingen === verwacht.stellingen && bewijs === verwacht.bewijs && termen === verwacht.bewijs && begrippen === verwacht.begrippen && velden === verwacht.velden;
        } catch { return false; }
      })();
      if (!alGevuld) {
        const stempelRegel = `<urn:indentia:scholar:dataset> <${NS.isch}datasetVersion> ${tekst(stempel)} .\n`;
        let eerste = true;
        for (const blok of corpusRdf(d, u, opbouw)) { await this.schrijf(eerste ? 'PUT' : 'POST', GRAAF.corpus, (eerste ? stempelRegel : '') + blok); eerste = false; }
        if (eerste) await this.schrijf('PUT', GRAAF.corpus, stempelRegel);
      }
      await this.schrijf('PUT', GRAAF.oordelen, oordelen);
      const [triples, werken, stellingen, bewijs, termen, begrippen, velden] = [await n('?s ?p ?o'), await n('?s a isch:Publication'), await n('?s a isch:Proposition'), await n('?s a isch:Assessment'), await n('?a rdf:reifies ?t FILTER(isTRIPLE(?t))'), await n('?s a isch:TermDescription'), await n('?s a isch:MetadataReading')];
      const klopt = werken === verwacht.werken && stellingen === verwacht.stellingen && bewijs === verwacht.bewijs && termen === verwacht.bewijs && begrippen === verwacht.begrippen && velden === verwacht.velden;
      this.status = {
        staat: klopt ? 'gereed' : 'storing', triples, werken, stellingen, bewijs, geladenOp: new Date().toISOString(),
        melding: klopt ? `Gevuld in ${Math.round((Date.now() - t0) / 1000)} seconden; de aantallen kloppen met de dataset.` : `De aantallen in de graaf kloppen niet met de dataset (${JSON.stringify({ werken, stellingen, bewijs, termen, begrippen, velden, verwacht })}).`,
      };
    } catch (e) {
      this.status = { ...this.status, staat: 'storing', melding: `De graaf kon niet worden gevuld: ${e instanceof Error ? e.message : String(e)}` };
    }
    console.log(`graaf: ${this.status.staat} - ${this.status.melding}`);
    return this.status;
  }

  /** Wat via de berichtenbus binnenkwam, in een eigen named graph. Zonder documenten verdwijnt die. */
  zetIngest(nt: string): Promise<void> { return this.schrijf('PUT', GRAAF.ingest, nt); }
  /** Voert een SPARQL Update uit als beheerder (alleen voor de zoekindexgrafen van Scholar). */
  async update(sparql: string): Promise<void> {
    const r = await this.#vraag('/update', { method: 'POST', token: 'admin', ms: 180_000, headers: { 'content-type': 'application/sparql-update' }, body: sparql });
    await r.body?.cancel();
  }
  /** Werkt een graaf per gewijzigd subject bij, zonder de hele graaf te vervangen. */
  async wijzig(graaf: string, verwijder: readonly string[], nt: string): Promise<void> {
    const delen: string[] = [];
    for (const s of verwijder) delen.push(`DELETE WHERE { GRAPH <${graaf}> { ${s} ?p ?o } }`);
    if (nt) delen.push(`INSERT DATA { GRAPH <${graaf}> {\n${nt}\n} }`);
    if (!delen.length) return;
    await this.update(delen.join(';\n'));
  }
  /** Werkt de ingest-graaf per gewijzigd document bij, zonder de hele graaf te vervangen. */
  wijzigIngest(verwijder: readonly string[], nt: string): Promise<void> { return this.wijzig(GRAAF.ingest, verwijder, nt); }
  /** Voor een installatie zonder ingest. Eerst kijken: waar nooit een ingest liep, mag de app in die graaf niet eens schrijven. */
  async ruimIngest(): Promise<void> { if ((await this.rijen(`SELECT ?s WHERE { GRAPH <${GRAAF.ingest}> { ?s ?p ?o } } LIMIT 1`)).length) await this.zetIngest(''); }

  #nietGereed(): HttpError { return this.status.staat === 'laden' ? new NogNietKlaar(this.status.melding) : new HttpError(503, 'graaf', this.status.melding); }

  /** Een vraag van de app zelf, met de leestoken: die ziet precies wat een gebruiker ook mag zien. */
  async lees(q: string): Promise<Record<string, Cel>[]> {
    if (this.status.staat !== 'gereed') throw this.#nietGereed();
    return this.rijen(`${PREFIXEN}\n${q}`, 'lezer');
  }

  async sparql(q: string): Promise<SparqlUitkomst> {
    // De leesrol ziet alle grafen, en de databank kan dat niet per graaf afschermen. Een vrije vraag zou bij de ander meelezen.
    if (this.#gedeeld) throw new HttpError(403, 'geweigerd', 'Vrije vragen aan de graaf staan hier uit: de databank wordt gedeeld met een andere toepassing.');
    const soort = leesvraag(q), t0 = Date.now();
    if (this.status.staat !== 'gereed') throw this.#nietGereed();
    const ontbreekt = Object.entries(NS).filter(([p]) => new RegExp(`(?<![\\w<])${p}:`).test(q) && !new RegExp(`PREFIX\\s+${p}:`, 'i').test(q)).map(([p, i]) => `PREFIX ${p}: <${i}>`).join('\n');
    const graaf = soort === 'CONSTRUCT' || soort === 'DESCRIBE';
    const r = await this.#vraag('/sparql', { method: 'POST', token: 'lezer', ms: 20_000, headers: { 'content-type': 'application/sparql-query', accept: graaf ? 'application/n-triples' : 'application/sparql-results+json' }, body: `${ontbreekt}\n${q}` });
    if (graaf) { const t = await r.text(); return { soort: 'graaf', kolommen: [], rijen: [], tekst: t.slice(0, 200_000), afgekapt: t.length > 200_000, ms: Date.now() - t0 }; }
    const j = (await r.json()) as { boolean?: boolean; head?: { vars?: string[] }; results?: { bindings?: Record<string, Cel>[] } };
    if (soort === 'ASK') return { soort: 'ja-nee', kolommen: [], rijen: [], antwoord: j.boolean === true, afgekapt: false, ms: Date.now() - t0 };
    const rijen = j.results?.bindings ?? [];
    return { soort: 'tabel', kolommen: j.head?.vars ?? [], rijen: rijen.slice(0, MAX_RIJEN), afgekapt: rijen.length > MAX_RIJEN, ms: Date.now() - t0 };
  }
}

export const aantalBewijs = (d: Dataset) => d.stellingen.stellingen.reduce((n, s) => n + s.bewijs.length, 0) + d.ketens.ketens.reduce((n, k) => n + [...k.hypothesen, ...k.aannames].reduce((m, h) => m + (h.bewijs?.length ?? 0), 0), 0);
