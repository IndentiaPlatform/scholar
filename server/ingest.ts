// Documenten die via een berichtenbus binnenkomen, in de vorm van `silver-ready`: één JSON-bericht per document, met de tekst als Markdown,
// de rechten en soms een grafsteen. Een los proces in dezelfde pod (ingest/ophalen.py) haalt de berichten op en geeft ze hier één voor één
// af. Pas als het document op schijf staat, antwoordt Scholar, en pas daarna verdwijnt het bericht uit de wachtrij. Zie docs/ingest.md.
//
// Alleen wat voor iedereen is, komt erin: Scholar kent zelf geen rechten per document. Een bericht zonder rechten telt als besloten.
//
// Tekst, metadata en rechten veranderen los van elkaar en komen over verschillende topics. Een wijziging van de rechten haalt het document
// zelf daardoor geregeld in. Elk van de drie heeft daarom zijn eigen versie, en van een document dat er niet is blijft een merkteken staan.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { raadTaal } from '../shared/taal.ts';
import { INGEST, type DocumentMeta, type IngestStatus, type Werk, type Woordindex } from '../shared/types.ts';
import { type Documenten, haalObject, type S3, zonderCodes } from './documenten.ts';
import type { Gegevens } from './gegevens.ts';
import type { Graaf } from './graaf.ts';
import { ID_VAN } from './rdf-map.ts';
import { iri } from './rdf.ts';
import { HttpError, readJson, sendJson } from './http.ts';
import { foutVelden, meld, tel } from './log.ts';
import type { Passages } from './passages.ts';
import { begrippenIn, woorden } from './tekst.ts';

type Los = Record<string, unknown>;
export type Uitkomst = 'nieuw' | 'bijgewerkt' | 'gelijk' | 'ouder' | 'ingetrokken' | 'geweigerd' | 'overgeslagen';
export interface Antwoord { uitkomst: Uitkomst; /** Kort woord voor in het log en de tellers; nooit iets uit het document. */ reden?: string; id?: string }
/** In welke velden van `raw_metadata` (en anders van `_source`) iets staat. De eerste naam die iets bevat telt; hoofdletters niet. */
export const VELDEN = {
  auteurs: ['auteurs', 'authors'], datum: ['publicatiedatum', 'publication_date', 'datum'], samenvatting: ['samenvatting', 'abstract', 'summary', 'description'],
  soort: ['documentsoort', 'document_type'], nummer: ['rapportnummer', 'report_number'], uitgever: ['uitgever', 'publisher'], licentie: ['licentie', 'license'], trefwoorden: ['trefwoorden', 'keywords', 'tags'],
};
export type Velden = typeof VELDEN;
export interface IngestInstelling {
  map: string; /** Zo heet de bron in Scholar, op de plaats van het instituut. */ naam: string; /** Wie deze kenmerken op een document vindt, weet dat iedereen het mag lezen. */ open: ReadonlySet<string>;
  /** Neem alles, ongeacht de rechten. Alleen als iedereen die Scholar opent ook alles mag zien. */ alles: boolean; max: number; velden: Velden; /** Waar te grote teksten staan. */ s3?: S3;
  /** Zoveel besloten documenten blijven uit het zicht op schijf, zodat ze er meteen zijn als ze opengaan. 0: Scholar bewaart er geen. */ dicht: number;
  /** Adres van Scholar, voor een document zonder eigen webadres. */ thuis: string;
}
/** Wat Scholar van de metadata gebruikt, met de namen in kleine letters. De rest van het bericht bewaren we niet: daar kan van alles in staan. */
interface Kern { bron: Record<string, string | string[]>; ruw: Record<string, string | string[]> }
interface Regel {
  v: 2; id: string; op: string; /** Van wanneer de tekst, de metadata en de rechten zijn. */ tekstVan: string; metaVan: string; rechtenVan: string;
  /** De kenmerken uit `open` die op het document staan. Leeg: besloten. */ voor: string[]; hash: string; kern: Kern; werk: Werk; delen: string[];
  /** De tekst kwam met bladzijdenummers. */ bladen?: true; /** De tekst is zonder opmaak; elk volledig bericht heeft een betere. */ plat?: true;
}
interface Levend extends Regel {
  woorden: Woordindex;
  /** De publicatie uit de vaste verzameling waar deze tekst bij hoort. Het bericht is dan geen eigen document in Scholar: anders stond alles er twee keer. */ onder?: string;
}
/** Wat Scholar weet van een document dat niet te lezen is: wanneer het verdween, en van wanneer de rechten zijn. */
interface Merk { id: string; weg?: string; rechten?: string; voor?: string[] }
/** Meer merktekens houdt Scholar niet bij; de oudste vervallen. Ze zijn er voor berichten die elkaar inhalen, en dat scheelt nooit zoveel. */
const MERKEN = 200_000;

const lijstUit = (t: string | undefined) => (t ?? '').split(',').map(x => x.trim()).filter(Boolean);
export function ingestInstelling(env: Record<string, string | undefined>, data: string, thuis: string): IngestInstelling {
  const v = (n: string) => env[n]?.trim() || undefined, url = v('INGEST_S3_URL'), sleutel = v('INGEST_S3_ACCESS_KEY'), geheim = v('INGEST_S3_SECRET_KEY'), rechten = v('INGEST_RECHTEN') ?? 'iedereen', max = Number(v('INGEST_MAX') ?? 100000), dicht = Number(v('INGEST_DICHT') ?? 0);
  if (rechten !== 'iedereen' && rechten !== 'alles') throw new Error(`INGEST_RECHTEN is "iedereen" of "alles", niet "${rechten}"`);
  if (!Number.isInteger(max) || max < 1) throw new Error('INGEST_MAX is een aantal documenten');
  if (!Number.isInteger(dicht) || dicht < 0) throw new Error('INGEST_DICHT is een aantal documenten, of 0');
  const eigen = v('INGEST_VELDEN') ? JSON.parse(v('INGEST_VELDEN')!) as Partial<Velden> : {}, vreemd = Object.keys(eigen).filter(k => !(k in VELDEN));
  if (vreemd.length) throw new Error(`INGEST_VELDEN kent ${vreemd.join(', ')} niet; wel ${Object.keys(VELDEN).join(', ')}`);
  return {
    map: join(data, 'ingest'), naam: (v('INGEST_NAAM') ?? 'Eigen').slice(0, 24), open: new Set(lijstUit(v('INGEST_IEDEREEN') ?? 'rid:513')), alles: rechten === 'alles', max, dicht, velden: { ...VELDEN, ...eigen }, thuis,
    ...(url && sleutel && geheim ? { s3: { url: url.replace(/\/$/, ''), bucket: v('INGEST_S3_BUCKET') ?? 'silver', regio: v('INGEST_S3_REGION') ?? 'us-east-1', sleutel, geheim } } : {}),
  };
}

const isObject = (x: unknown): x is Los => typeof x === 'object' && x !== null && !Array.isArray(x);
const zin = (x: unknown, max: number): string => (typeof x === 'string' || typeof x === 'number' ? String(x) : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const tijd = (x: unknown): string | undefined => { const n = typeof x === 'string' ? Date.parse(x) : NaN; return Number.isNaN(n) ? undefined : new Date(n).toISOString(); };
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
/** Het nummer in Scholar. Het nummer van de bron kan een pad of een naam bevatten en komt daarom niet in een adres. */
export const ingestId = (docId: string) => `${INGEST}${sha(docId).slice(0, 20)}`;

const DEEL = 3000, HARD = 9000, MAX_DELEN = 3000;
/**
 * Markdown in leesbare delen. Staat er bij de tekst waar elke bladzijde begint, dan zijn dat de delen. Meestal is dat niet zo: dan knipt
 * Scholar bij een kop, of anders bij een lege regel, en nooit midden in een tabel of een stuk code.
 */
export function verdeel(md: string): { delen: string[]; bladen: boolean } {
  const t = md.replace(/\r\n?/g, '\n').replace(/!\[([^\]\n]*)\]\(data:[^)]*\)/g, (_, a: string) => (a ? `![${a}]()` : '')), bladen = t.split(/^<!-- pagina \d+ -->$/m);
  const schoon = (x: string) => zonderCodes(x.replace(/<!--[\s\S]*?-->/g, '')).replace(/\n{3,}/g, '\n\n').trim();
  if (bladen.length > 1) return { delen: bladen.slice(1, MAX_DELEN + 1).map(schoon), bladen: true };
  const uit: string[] = []; let buf: string[] = [], n = 0, code = false;
  const af = () => { const x = buf.join('\n').trim(); if (x) uit.push(x); buf = []; n = 0; };
  for (const r of schoon(t).split('\n')) {
    const kop = !code && /^#{1,6} /.test(r);
    if (kop && n > DEEL * 0.4) af();
    if (/^\s*(```|~~~)/.test(r)) code = !code;
    // Een regel van een half boek (tekst zonder regeleinden) gaat bij een zinseinde door midden.
    if (r.length > HARD) { af(); for (const s of r.match(/[\s\S]{1,3000}(?:[.!?]\s|$)|[\s\S]{1,3000}/g) ?? []) uit.push(s.trim()); continue; }
    buf.push(r); n += r.length + 1;
    if ((n > DEEL && !r.trim() && !code) || n > HARD) af();
  }
  af();
  return { delen: uit.slice(0, MAX_DELEN), bladen: false };
}

export function woordenVan(id: string, delen: readonly string[]): Woordindex {
  const per = new Map<string, number[]>();
  delen.forEach((d, i) => { for (const w of new Set(woorden(d))) { const l = per.get(w); if (l) l.push(i + 1); else per.set(w, [0, i + 1]); } });
  return { documenten: [id], woorden: Object.fromEntries([...per].map(([w, l]) => [w, [l]])) };
}

const SOORT: [string, RegExp][] = [['proefschrift', /proefschrift|thesis|dissertat/i], ['congresbijdrage', /congres|conference|proceeding/i], ['hoofdstuk', /hoofdstuk|chapter/i], ['artikel', /artikel|article|paper/i], ['boek', /boek|book/i], ['presentatie', /presentatie|presentation|slides/i], ['rapport', /rapport|report/i]];
/** De licentie die op de tekst rust, alleen als het bericht haar uitdrukkelijk noemt. */
const licentie = (t: string) => /^CC (?:BY(?:-(?:SA|NC|ND|NC-SA|NC-ND))? \d\.\d|0(?: 1\.0)?)$|^CC0$/.exec(t)?.[0];

export class Ingest {
  readonly #c: IngestInstelling;
  readonly #g: Gegevens; readonly #documenten: Documenten; readonly #passages: Passages; readonly #graaf: Graaf; readonly #rdf: (l: readonly Werk[]) => string;
  readonly #per = new Map<string, Levend>(); /** Vaste publicaties die hun tekst van de bus hebben. */ readonly #onder = new Set<string>(); /** Besloten documenten in de map `dicht`. */ readonly #dicht = new Set<string>(); readonly #merken = new Map<string, Merk>(); #merkRegels = 0;
  readonly #tellers: Partial<Record<Uitkomst, number>> = {}; readonly #redenen: Record<string, number> = {};
  #hartslag = 0; #verbonden = false; #laatst?: string; #rij: Promise<unknown> = Promise.resolve();
  #klok?: NodeJS.Timeout; #straks = 0; #duur = 0; #graafOud = false; #graafKlok?: NodeJS.Timeout; #graafInhoud = new Map<string, string>();

  constructor(c: IngestInstelling, d: { gegevens: Gegevens; documenten: Documenten; passages: Passages; graaf: Graaf; rdf: (l: readonly Werk[]) => string }) {
    this.#c = c; this.#g = d.gegevens; this.#documenten = d.documenten; this.#passages = d.passages; this.#graaf = d.graaf; this.#rdf = d.rdf;
    if (!c.dicht) rmSync(join(c.map, 'dicht'), { recursive: true, force: true });
    mkdirSync(c.dicht ? join(c.map, 'dicht') : c.map, { recursive: true });
    this.#leesMerken();
    let stuk = 0;
    // Een half geschreven bestand is van een bericht dat nog niet bevestigd was: dat komt terug.
    const bestanden = (m: string) => readdirSync(m).filter(f => { if (f.endsWith('.nieuw')) rmSync(join(m, f), { force: true }); return f.endsWith('.json'); }).map(f => f.slice(0, -5));
    for (const id of bestanden(c.map)) {
      const r = this.#leesRegel(this.#pad(id));
      if (!r) { stuk++; continue; }
      // Viel de pod uit tussen het merkteken en het weghalen, dan gebeurt dat laatste nu.
      const m = this.#merken.get(id);
      if ((m?.weg && m.weg >= r.tekstVan) || (m?.rechten && m.rechten >= r.rechtenVan && !this.#magVoor(m.voor!))) { rmSync(this.#pad(id)); continue; }
      // De instelling is veranderd: wat op dit document staat, geldt niet langer als "voor iedereen".
      if (!this.#magVoor(r.voor.filter(x => c.open.has(x)))) { this.#merk({ id, rechten: r.rechtenVan, voor: [] }); if (c.dicht) renameSync(this.#pad(id), this.#pad(id, true)); else rmSync(this.#pad(id)); continue; }
      this.#per.set(id, { ...r, woorden: woordenVan(id, r.delen) }); this.#merken.delete(id);
    }
    if (c.dicht) for (const id of bestanden(join(c.map, 'dicht'))) if (this.#per.has(id) || this.#merken.get(id)?.weg) rmSync(this.#pad(id, true)); else this.#dicht.add(id);
    this.#schrijfMerken();
    if (stuk) meld('error', `ingest: ${stuk} bestanden zijn onleesbaar of van een oudere versie, en overgeslagen`, { event: 'ingest_onleesbaar', aantal: stuk });
    for (const r of this.#per.values()) this.#toonTekst(r);
    if (this.#per.size) this.#ververs();
  }

  get status(): IngestStatus {
    return {
      naam: this.#c.naam, verbonden: this.#verbonden && Date.now() - this.#hartslag < 90_000, aantal: this.#per.size, onder: this.#onder.size, max: this.#c.max, alles: this.#c.alles, ...(this.#laatst ? { laatst: this.#laatst } : {}), tellers: { ...this.#tellers }, redenen: { ...this.#redenen },
      dicht: this.#dicht.size, wacht: [...this.#merken.values()].filter(m => m.voor?.length && !m.weg).length,
      recent: [...this.#per.values()].filter(r => this.#g.werk.has(r.onder ?? r.id)).sort((a, b) => (a.op < b.op ? 1 : a.op > b.op ? -1 : 0)).slice(0, 10).map(r => ({ id: r.onder ?? r.id, titel: r.werk.titel, op: r.op })),
    };
  }
  /** Het proces dat ophaalt laat elke halve minuut weten of het verbinding heeft. */
  leeft(verbonden: boolean): void { if (verbonden !== this.#verbonden) meld(verbonden ? 'info' : 'warning', `ingest: ${verbonden ? 'verbonden met de berichtenbus' : 'geen verbinding met de berichtenbus'}`, { event: 'ingest_verbinding' }); this.#verbonden = verbonden; this.#hartslag = Date.now(); }

  /** Eén bericht tegelijk, in volgorde van binnenkomst. */
  neem(b: Los, gepubliceerd?: string): Promise<Antwoord> {
    const p = this.#rij.then(() => this.#neem(b, tijd(gepubliceerd)));
    this.#rij = p.catch(() => undefined);
    return p.then(a => {
      this.#tellers[a.uitkomst] = (this.#tellers[a.uitkomst] ?? 0) + 1; this.#laatst = new Date().toISOString();
      if (a.uitkomst === 'geweigerd' && a.reden) this.#redenen[a.reden] = (this.#redenen[a.reden] ?? 0) + 1;
      tel('scholar_ingest_messages_total', 'Berichten van de berichtenbus per uitkomst', { uitkomst: a.uitkomst, reden: a.reden ?? '' });
      meld(a.uitkomst === 'geweigerd' && a.reden !== 'rechten' ? 'warning' : 'info', `ingest: ${a.uitkomst}`, { event: 'ingest', uitkomst: a.uitkomst, reden: a.reden, document: a.id });
      return a;
    });
  }

  async #neem(b: Los, gepubliceerd?: string): Promise<Antwoord> {
    const docId = b.doc_id;
    if (typeof docId !== 'string' || !docId.trim() || docId.length > 4000) return { uitkomst: 'geweigerd', reden: 'vorm' };
    const id = ingestId(docId), pm = isObject(b.pulsar_metadata) ? b.pulsar_metadata : {}, van = tijd(pm.silver_row_at) ?? gepubliceerd ?? new Date().toISOString();
    const zicht = this.#per.get(id), merk = this.#merken.get(id); let oud: Regel | undefined = zicht ?? this.#leesDicht(id);
    const bekend = zicht ? { van: zicht.rechtenVan, voor: zicht.voor } : merk?.rechten ? { van: merk.rechten, voor: merk.voor! } : oud ? { van: oud.rechtenVan, voor: oud.voor } : undefined;

    if (b._tombstone === true) {
      if (van < (oud?.tekstVan ?? merk?.weg ?? '')) return { uitkomst: 'ouder', id };
      this.#trekIn(id, { id, weg: van, ...(bekend && bekend.van > van ? { rechten: bekend.van, voor: bekend.voor } : {}) });
      return { uitkomst: zicht ? 'ingetrokken' : 'overgeslagen', reden: 'grafsteen', id };
    }
    // Wat voor bericht is het? Een volledig document heeft tekst, metadata en rechten. De andere soorten hebben er een of twee van.
    const alleenRechten = !!b._acl_update, ververst = !!b._metadata_refresh, s = !alleenRechten && isObject(b._source) ? b._source : undefined, rechtenIn = isObject(b.acl_fields) ? b.acl_fields : undefined;
    const vervang = s ?? (ververst && isObject(b.fields) ? b.fields : undefined), wijzig = !vervang && !alleenRechten && b._metadata_update && isObject(b.metadata_fields) ? b.metadata_fields : undefined, geldt = !!s || alleenRechten || !!rechtenIn;
    if (b._content_reuse !== undefined && !s) return { uitkomst: 'overgeslagen', reden: 'soort', id };
    if (!vervang && !wijzig && !geldt) return { uitkomst: 'geweigerd', reden: 'vorm', id };
    if (!oud && merk?.weg && van <= merk.weg) return { uitkomst: 'ouder', id };

    // De nieuwste rechten gelden. Zijn er twee even oud, dan geldt besloten.
    const voor = geldt ? this.#voor((s ?? rechtenIn)?._allow_access_control) : undefined, wint = !!voor && (!bekend || van > bekend.van || (van === bekend.van && !voor.length && bekend.voor.length > 0)), rechten = wint ? { van, voor } : bekend;
    const metTekst = !!s && (!oud || (!ververst && (van >= oud.tekstVan || !!oud.plat))), metMeta = !!(vervang ?? wijzig) && (oud ? van >= oud.metaVan : !!s);
    if (!wint && !metTekst && !metMeta) return !oud && !alleenRechten ? { uitkomst: 'overgeslagen', reden: 'onbekend', id } : { uitkomst: alleenRechten && van === bekend?.van ? 'gelijk' : 'ouder', id };
    const dicht = !rechten || !this.#magVoor(rechten.voor), bewaar = this.#dicht.has(id) || this.#dicht.size < this.#c.dicht;

    // Besloten gaat voor alles: eerst uit het zicht, dan pas kijken of er iets te bewaren is.
    const besloten: Antwoord = zicht ? { uitkomst: 'ingetrokken', reden: 'rechten', id } : { uitkomst: s ? 'geweigerd' : 'overgeslagen', reden: 'rechten', id };
    if (dicht) {
      const m: Merk = { id, ...(!oud && merk?.weg ? { weg: merk.weg } : {}), rechten: rechten?.van ?? van, voor: [] };
      if (zicht) { oud = { ...zicht, rechtenVan: m.rechten!, voor: [] }; if (bewaar) this.#bewaar(oud, true); this.#trekIn(id, m, bewaar); } else this.#merk(m);
      if (!bewaar || (!s && !oud) || (zicht && !metTekst && !metMeta)) return besloten;
    } else if (!s && !oud) { this.#merk({ id, ...(merk?.weg ? { weg: merk.weg } : {}), rechten: rechten.van, voor: rechten.voor }); return { uitkomst: 'overgeslagen', reden: alleenRechten ? 'wacht' : 'onbekend', id }; }

    let delen = oud?.delen ?? [], bladen = oud?.bladen === true;
    if (metTekst) {
      const tekst = await this.#tekst(s!);
      if (typeof tekst !== 'string') return dicht ? besloten : { uitkomst: 'geweigerd', reden: tekst.reden, id };
      ({ delen, bladen } = verdeel(tekst));
    }
    const tekstVan = metTekst ? van : oud!.tekstVan, plat = metTekst ? ververst : oud!.plat, kern = !metMeta ? oud!.kern : wijzig && oud ? this.#pasAan(oud.kern, wijzig) : this.#kern(vervang!), werk = this.#werk(id, kern, delen, tekstVan);
    if (!werk) return dicht ? besloten : { uitkomst: 'geweigerd', reden: 'titel', id };
    const { opgehaald: _, ...rest } = werk, hash = sha(JSON.stringify([rest, delen])), gelijk = zicht?.hash === hash;
    const r: Regel = { v: 2, id, op: gelijk ? zicht.op : new Date().toISOString(), tekstVan, metaVan: metMeta ? van : oud!.metaVan, rechtenVan: rechten!.van, voor: rechten!.voor, hash, kern, werk: gelijk ? zicht.werk : werk, delen, ...(bladen ? { bladen } : {}), ...(plat ? { plat } : {}) };
    if (dicht) { this.#bewaar(r, true); if (merk?.weg) this.#merk({ id, rechten: r.rechtenVan, voor: [] }); return besloten; }
    if (!zicht && this.#per.size >= this.#c.max) return { uitkomst: 'geweigerd', reden: 'vol', id };
    this.#bewaar(r); this.#merken.delete(id);
    if (this.#dicht.delete(id)) rmSync(this.#pad(id, true), { force: true });
    if (gelijk) { this.#per.set(id, { ...r, woorden: zicht.woorden, ...(zicht.onder ? { onder: zicht.onder } : {}) }); return { uitkomst: 'gelijk', id }; }
    const l: Levend = { ...r, woorden: metTekst || !zicht ? woordenVan(id, delen) : zicht.woorden };
    if (zicht) this.#verberg(zicht);
    this.#per.set(id, l); this.#toonTekst(l); this.#plan(zicht ? 1500 : 4000);
    return { uitkomst: zicht ? 'bijgewerkt' : 'nieuw', ...(metTekst ? {} : { reden: metMeta ? 'metadata' : 'rechten' }), id };
  }

  /** Welke kenmerken voor iedereen op het document staan. Leeg of afwezig is niet hetzelfde als open: dan weten we niet wie het mag lezen. */
  #voor(l: unknown): string[] { return Array.isArray(l) ? [...this.#c.open].filter(x => l.includes(x)) : []; }
  #magVoor(voor: readonly string[]): boolean { return this.#c.alles || voor.length > 0; }

  /** De tekst uit het bericht, of uit de objectopslag als hij te groot was voor een bericht. */
  async #tekst(s: Los): Promise<string | { reden: string }> {
    const bij = [s.body_md, s.body].find((x): x is string => typeof x === 'string' && !!x.trim()), ref = s.text_ref;
    if (ref === undefined || ref === null) return bij ?? '';
    const sleutel = isObject(ref) && typeof ref.key === 'string' && /^(?:text-ref\/[0-9a-f]{32}\.json|silver\/[^/\\]{1,200}\/own\/[0-9a-f]{32,128}\.text\.json)$/.test(ref.key) && !ref.key.includes('..') ? ref.key : undefined;
    if (!sleutel) return bij ?? { reden: 'tekst_verwijzing' };
    if (!this.#c.s3) return bij ?? { reden: 'tekst_elders' };
    const o = await haalObject(this.#c.s3, sleutel, 64 * 1024 * 1024);
    if (!o) return bij ?? { reden: 'tekst_weg' };
    try { const x = JSON.parse(o.toString('utf8')) as Los; return [x.body_md, x.body].find((y): y is string => typeof y === 'string') ?? ''; } catch { return { reden: 'tekst_verwijzing' }; }
  }

  /** Alleen de velden die Scholar gebruikt, en van een persoon of begrip alleen de naam. */
  #kern(s: Los): Kern { return { bron: this.#gebruikt(s, true), ruw: this.#gebruikt(isObject(s.raw_metadata) ? s.raw_metadata : {}) }; }
  #gebruikt(o: Los, bron = false): Kern['bron'] {
    const namen = new Set([...(bron ? ['title', 'url', 'filename', 'created', 'modified', 'raw_fetched_at'] : []), ...Object.values(this.#c.velden).flat().map(x => x.toLowerCase())]);
    const vlak = (x: unknown): string => { const y = isObject(x) ? x.Title ?? x.name : x; return typeof y === 'string' || typeof y === 'number' ? String(y).slice(0, 8000) : ''; };
    return Object.fromEntries(Object.entries(o).map(([k, w]) => [k.toLowerCase(), Array.isArray(w) ? w.slice(0, 200).map(vlak).filter(Boolean) : isObject(w) ? '' : vlak(w)] as const).filter(([k, w]) => namen.has(k) && w.length));
  }
  /** Een veld dat het bericht noemt, vervangt het oude; leeg of `null` haalt het weg. `raw_metadata` gaat er als geheel voor in de plaats. */
  #pasAan(k: Kern, wijzig: Los): Kern {
    const genoemd = new Set(Object.keys(wijzig).map(x => x.toLowerCase())), nieuw = this.#kern(wijzig);
    return { bron: { ...Object.fromEntries(Object.entries(k.bron).filter(([n]) => !genoemd.has(n))), ...nieuw.bron }, ruw: genoemd.has('raw_metadata') ? nieuw.ruw : k.ruw };
  }

  #werk(id: string, kern: Kern, delen: readonly string[], versie: string): Werk | undefined {
    const s = kern.bron, veld = (n: keyof Velden) => { for (const k of this.#c.velden[n]) for (const m of [kern.ruw, s]) { const w = m[k.toLowerCase()]; if (w?.length) return w; } return undefined; };
    const lijst = (x: string | string[] | undefined, scheiding: RegExp, max: number) => (typeof x === 'string' ? x.split(scheiding) : x ?? []).map(y => zin(y, 120)).filter(Boolean).slice(0, max);
    const kop = /^#{1,3} +(.+)$/m.exec(delen[0] ?? '')?.[1], titel = zin(s.title, 400) || zin(kop, 400) || zin(s.filename, 400).replace(/\.\w{1,5}$/, '');
    if (!titel) return undefined;
    const d = veld('datum'), datumRuw = zin(d, 40), datum = (/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.exec(datumRuw)?.[0] ?? [d, s.modified, s.created, s.raw_fetched_at].map(tijd).find(Boolean) ?? versie).slice(0, 10);
    const begin = delen.slice(0, 3).join('\n').replace(/^#{1,6} .*$/gm, '').replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1').replace(/^\s*\|.*$/gm, '').replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ').trim();
    let url = zin(s.url, 2000);
    try { const u = new URL(url); url = u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch { url = ''; }
    const soort = zin(veld('soort'), 80), samen = zin(veld('samenvatting'), 6000), nummer = zin(veld('nummer'), 80), uitgever = zin(veld('uitgever'), 160), lic = licentie(zin(veld('licentie'), 40)), auteurs = lijst(veld('auteurs'), /\s*;\s*/, 60), woord = lijst(veld('trefwoorden'), /\s*[;,]\s*/, 30);
    const zelfde = url ? this.#zelfde(url) : undefined, begrippen = begrippenIn(this.#g.d.begrippen, `${titel}. ${woord.join('. ')}. ${samen || begin.slice(0, 1500)}`);
    return {
      id, instituut: this.#c.naam, titel, ...(auteurs.length ? { auteurs } : {}), datum, jaar: Number(datum.slice(0, 4)), soort: SOORT.find(([, r]) => r.test(soort))?.[0] ?? 'overig', taal: raadTaal(`${titel}. ${samen} ${begin.slice(0, 3000)}`) ?? 'nl',
      ...(samen ? { samenvatting: samen } : begin ? { begin: begin.slice(0, 700) } : {}), ...(nummer ? { nummer } : {}), ...(woord.length ? { trefwoorden: woord } : {}), url: url || `${this.#c.thuis}/werk?id=${id}`, ...(url ? {} : { zonderAdres: true as const }),
      ...(uitgever ? { bron: uitgever } : {}), ...(lic ? { licentie: lic } : {}), opgehaald: versie.slice(0, 10), ...(begrippen.length ? { begrippen } : {}), ...(zelfde ? { versies: [zelfde] } : {}),
    };
  }
  /** Dezelfde publicatie in de vaste verzameling, te herkennen aan het adres. */
  #adressen?: Map<string, string>;
  #zelfde(url: string): string | undefined {
    this.#adressen ??= new Map(this.#g.d.werken.flatMap(w => [w.url, w.pdf].flatMap(u => (u && URL.canParse(u) ? [[new URL(u).href, w.id] as const] : []))));
    return this.#adressen.get(url);
  }

  #pad(id: string, dicht = false): string { return join(this.#c.map, dicht ? 'dicht' : '.', `${id}.json`); }
  #leesRegel(pad: string): Regel | undefined { try { const r = JSON.parse(readFileSync(pad, 'utf8')) as Regel; return r.v === 2 ? r : undefined; } catch { return undefined; } }
  #leesDicht(id: string): Regel | undefined { return this.#dicht.has(id) ? this.#leesRegel(this.#pad(id, true)) : undefined; }
  #schrijf(doel: string, inhoud: string): void {
    const f = openSync(`${doel}.nieuw`, 'w', 0o600);
    try { writeSync(f, inhoud); fsyncSync(f); } finally { closeSync(f); }
    renameSync(`${doel}.nieuw`, doel);
    // De nieuwe naam staat pas vast als ook de map op schijf staat.
    const m = openSync(join(doel, '..'), 'r'); try { fsyncSync(m); } finally { closeSync(m); }
  }
  #bewaar(r: Regel, dicht = false): void { this.#schrijf(this.#pad(r.id, dicht), JSON.stringify({ ...r, woorden: undefined, onder: undefined })); if (dicht) this.#dicht.add(r.id); }
  /** Uit het zicht. Eerst het merkteken, dan pas het bestand: zo brengt een ouder bericht het ook na een storing niet terug. */
  #trekIn(id: string, m: Merk, bewaard = false): void {
    this.#merk(m); rmSync(this.#pad(id), { force: true });
    if (!bewaard && this.#dicht.delete(id)) rmSync(this.#pad(id, true), { force: true });
    const r = this.#per.get(id);
    if (!r) return;
    this.#per.delete(id); this.#verberg(r);
    this.#plan(500);
  }

  // De merktekens staan in één bestand waar alleen regels bij komen; de laatste regel over een document geldt. Er staat geen titel of nummer in.
  get #merkPad(): string { return join(this.#c.map, 'merktekens.jsonl'); }
  #merk(m: Merk): void {
    const oud = this.#merken.get(m.id), regel = JSON.stringify(m);
    if (!oud || JSON.stringify(oud) !== regel) {
      const f = openSync(this.#merkPad, 'a', 0o600);
      // De eerste regelovergang sluit een regel af die bij een volle schijf half bleef.
      try { writeSync(f, `\n${regel}`); fsyncSync(f); } finally { closeSync(f); }
      this.#merkRegels++;
    }
    this.#zetMerk(m);
    if (this.#merkRegels > this.#merken.size * 2 + 10_000) this.#schrijfMerken();
  }
  #zetMerk(m: Merk): void {
    this.#merken.delete(m.id); this.#merken.set(m.id, m); // Achteraan: het nieuwste.
    if (this.#merken.size > MERKEN) this.#merken.delete(this.#merken.keys().next().value!);
  }
  #leesMerken(): void {
    if (!existsSync(this.#merkPad)) return;
    for (const r of readFileSync(this.#merkPad, 'utf8').split('\n')) if (r) try { this.#zetMerk(JSON.parse(r) as Merk); } catch { /* Een halve regel is van een bericht dat niet bevestigd is: dat komt terug. */ }
  }
  #schrijfMerken(): void { this.#schrijf(this.#merkPad, [...this.#merken.values()].map(m => JSON.stringify(m)).join('\n')); this.#merkRegels = this.#merken.size; }

  #verberg(r: Levend): void { const id = r.onder ?? r.id; this.#documenten.haalWeg(id); this.#passages.haalWeg(id); if (r.onder) this.#onder.delete(r.onder); }
  /**
   * Kent Scholar deze publicatie al en staat er bij de tekst waar elke bladzijde begint, dan komt de tekst bij die publicatie. Zonder die
   * nummers blijft het een eigen document: een verwijzing naar een bladzijde zou er dan naast zitten. Had Scholar de tekst al, dan blijft die staan.
   */
  #toonTekst(r: Levend): void {
    const tekst = this.#markdown(r), b = Buffer.from(tekst), z = r.bladen ? r.werk.versies?.[0] : undefined;
    if (z && !this.#onder.has(z)) {
      this.#onder.add(z); r.onder = z;
      if (!this.#documenten.leesbaar(z)) this.#documenten.zet({ id: z, paginas: r.delen.length, ingest: true, ...(r.werk.licentie ? { licentie: r.werk.licentie } : {}), breedte: 595, pdf: { bytes: 0, sha256: '' }, md: { bytes: b.length, sha256: sha(tekst) } }, r.delen, tekst);
      const w = this.#g.werk.get(z)!;
      if (!w.volledig) this.#passages.voegToe(z, r.delen, `${w.titel} ${w.instituut} ${w.nummer ?? ''} ${w.jaar}`);
      return;
    }
    if (!r.delen.length) return;
    const meta: DocumentMeta = { id: r.id, paginas: r.delen.length, ingest: true, ...(r.bladen ? {} : { delen: true as const }), ...(r.werk.zonderAdres ? {} : { url: r.werk.url }), ...(r.werk.licentie ? { licentie: r.werk.licentie } : {}), breedte: 595, pdf: { bytes: 0, sha256: '' }, md: { bytes: b.length, sha256: sha(tekst) } };
    this.#documenten.zet(meta, r.delen, tekst);
    this.#passages.voegToe(r.id, r.delen, `${r.werk.titel} ${r.werk.instituut} ${r.werk.nummer ?? ''} ${r.werk.jaar}`);
  }
  #markdown(r: Levend): string { return r.delen.map((d, i) => `<!-- ${r.bladen ? 'pagina' : 'deel'} ${i + 1} -->\n\n${d}\n`).join('\n'); }

  /** De zoekindex opnieuw opbouwen kost ongeveer een seconde. Bij een lange wachtrij gebeurt dat dus niet per bericht. */
  #plan(ms: number): void {
    const wanneer = Date.now() + Math.max(ms, this.#duur * 6);
    if (this.#klok && this.#straks <= wanneer) return;
    clearTimeout(this.#klok); this.#straks = wanneer;
    this.#klok = setTimeout(() => { this.#klok = undefined; this.#ververs(); }, wanneer - Date.now()).unref();
  }
  /** Maakt wat er binnenkwam vindbaar. Voor een toets ook direct aan te roepen. */
  #ververs(): void {
    const t0 = Date.now();
    this.#g.zetIngest([...this.#per.values()]);
    this.#duur = Date.now() - t0;
    meld('info', `ingest: ${this.#per.size} documenten vindbaar`, { event: 'ingest_index', aantal: this.#per.size, duration_ms: this.#duur });
    this.#graafOud = true; void this.#naarGraaf();
  }
  nu(): void { clearTimeout(this.#klok); this.#klok = undefined; this.#ververs(); }
  stop(): void { clearTimeout(this.#klok); clearTimeout(this.#graafKlok); }

  #schrijft = false;
  /** De graaf is een kopie. Zolang hij nog gevuld wordt of niet antwoordt, probeert Scholar het later opnieuw. */
  async #naarGraaf(): Promise<void> {
    if (this.#schrijft || !this.#graafOud || this.#graaf.status.staat === 'uit') return;
    clearTimeout(this.#graafKlok);
    const later = (ms: number) => { this.#graafKlok = setTimeout(() => void this.#naarGraaf(), ms).unref(); };
    if (this.#graaf.status.staat !== 'gereed') { later(10_000); return; }
    this.#schrijft = true; this.#graafOud = false;
    try {
      const werken = [...this.#per.values()].filter(r => !r.onder).map(r => r.werk);
      const nieuw = new Map<string, string>();
      const verwijder: string[] = [];
      let toevoegen = '';
      for (const w of werken) {
        const rdf = this.#rdf([w]);
        nieuw.set(w.id, rdf);
        const oud = this.#graafInhoud.get(w.id);
        if (oud === rdf) continue;
        if (oud !== undefined) verwijder.push(iri(ID_VAN.werk(w.id)));
        toevoegen += rdf;
      }
      for (const id of this.#graafInhoud.keys()) if (!nieuw.has(id)) verwijder.push(iri(ID_VAN.werk(id)));
      if (!nieuw.size) await this.#graaf.zetIngest('');
      else if (!this.#graafInhoud.size) await this.#graaf.zetIngest([...nieuw.values()].join(''));
      else if (verwijder.length || toevoegen) await this.#graaf.wijzigIngest(verwijder, toevoegen);
      this.#graafInhoud = nieuw;
    }
    catch (e) { this.#graafOud = true; meld('error', 'ingest: de graaf is niet bijgewerkt', { event: 'ingest_graaf', ...foutVelden(e) }); }
    this.#schrijft = false;
    if (this.#graafOud) later(30_000);
  }
}

/** Alleen op loopback: het proces dat ophaalt draait in dezelfde pod. Van buiten is dit adres niet te bereiken. */
export function ingestServer(i: Ingest, poort: number, maxBytes = 32 * 1024 * 1024): Server {
  const f = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') return sendJson(res, { reden: 'POST' }, 405);
    if (req.url === '/stand') { const b = await readJson(req); i.leeft(b.verbonden === true); return sendJson(res, {}); }
    if (req.url !== '/bericht') return sendJson(res, { reden: 'onbekend' }, 404);
    let b: Los;
    // Wat geen document is, wordt het bij een tweede poging ook niet. Het antwoord is dan gewoon 200: het bericht mag weg.
    try { b = await readJson(req, maxBytes); } catch (e) { if (e instanceof HttpError && (e.status === 400 || e.status === 413)) { req.resume(); return sendJson(res, await i.neem({}, undefined)); } throw e; }
    const kop = req.headers['x-gepubliceerd'];
    sendJson(res, await i.neem(b, typeof kop === 'string' ? kop : undefined));
  };
  const s = createServer((req, res) => {
    f(req, res).catch(e => { meld('error', 'ingest: bericht niet verwerkt', { event: 'ingest_fout', ...foutVelden(e) }); if (!res.headersSent) sendJson(res, { reden: 'later' }, e instanceof HttpError && e.status !== 500 ? e.status : isSchijf(e) ? 503 : 500); });
  });
  s.listen(poort, '127.0.0.1');
  return s;
}
const isSchijf = (e: unknown) => /^(?:ENOSPC|EIO|EROFS|EDQUOT|EMFILE|EACCES)$/.test(String((e as NodeJS.ErrnoException)?.code ?? ''));
