// De originele rapporten staan bij de instituten; Scholar geeft er zelf geen PDF van. Voor de pipelines, de assistent en de samenvatting
// is er een kopie: lokaal in een map, in productie in een eigen bucket in de objectopslag (S3, Garage). Alleen lezen, en alleen bestanden
// die in het register staan: een id uit de url wordt nooit zelf een pad. Naar buiten gaat alleen de tekst die Docling
// ervan maakte (Markdown en DocLang), en niet van een document dat zichzelf vertrouwelijk noemt.
import { createHash, createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants as zlib, createBrotliCompress, createGzip } from 'node:zlib';
import type { DocumentMeta } from '../shared/types.ts';
import { HttpError, onbekend, sendJson, VEILIG } from './http.ts';

type Env = Record<string, string | undefined>;
export interface S3 { url: string; bucket: string; regio: string; sleutel: string; geheim: string }
export type Bron = { map: string } | S3;
interface Lading { stroom: Readable; bytes: number }

const VORMEN = { md: ['md', 'text/markdown; charset=utf-8'], 'dclg.xml': ['doclang', 'application/xml; charset=utf-8'] } as const;
/** Rapporten die in hun eigen tekst vertrouwelijk of beperkt verspreidbaar heten, al publiceert het instituut ze zelf, en die het register niet als
 *  besloten merkt (bij nlr-536 las Docling "Distribution: Limited" als "Unlimited"). Scholar haalt hun tekst zelf niet op en geeft haar niet aan een
 *  taalmodel. Komt de tekst via de berichtenbus, dan heeft de eigen organisatie haar erop gezet en is zij te lezen; de ingest eist dan een eigen model. */
export const NIET_OPENBAAR = new Set(['marin-32558-1-dir', 'marin-35853-1-pas', 'nlr-536']);
/** Of de tekst van dit document in Scholar te lezen is: omgezet door Docling, of binnengekomen via de berichtenbus. */
export const tekstHier = (d: Pick<DocumentMeta, 'id' | 'doclang' | 'ingest' | 'besloten'>): boolean => !!d.ingest || (!!d.doclang && !d.besloten && !NIET_OPENBAAR.has(d.id));
const opslagFout = () => new HttpError(503, 'opslag', 'De originele documenten zijn nu niet bereikbaar. Probeer het over een minuut opnieuw.');

export function documentenBron(env: Env): Bron | undefined {
  const v = (n: string) => env[n]?.trim() || undefined;
  const map = v('SCHOLAR_DOCUMENTEN_DIR'), url = v('SCHOLAR_S3_URL'), sleutel = v('SCHOLAR_S3_ACCESS_KEY'), geheim = v('SCHOLAR_S3_SECRET_KEY');
  if (url && sleutel && geheim) return { url: url.replace(/\/$/, ''), bucket: v('SCHOLAR_S3_BUCKET') ?? 'scholar-documenten', regio: v('SCHOLAR_S3_REGION') ?? 'garage', sleutel, geheim };
  return map ? { map } : undefined;
}

/** Docling schrijft `<` en `&` in Markdown als HTML-code. In een citaat hoort het teken zelf. */
export const zonderCodes = (t: string) => t.replace(/&(lt|gt|amp);/g, (_, c: string) => (c === 'lt' ? '<' : c === 'gt' ? '>' : '&'));
const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const mac = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s).digest();
/** AWS Signature V4 voor een GET zonder body. */
export function onderteken(s: S3, naam: string, nu = new Date(), extra: Record<string, string> = {}): { url: string; headers: Record<string, string> } {
  const url = new URL([s.url, ...(s.bucket ? [s.bucket] : []), ...naam.split('/').map(encodeURIComponent)].join('/')), tijd = nu.toISOString().replace(/[-:]|\.\d{3}/g, ''), dag = tijd.slice(0, 8);
  const leeg = hex(''), h: Record<string, string> = { host: url.host, ...extra, 'x-amz-content-sha256': leeg, 'x-amz-date': tijd };
  const namen = Object.keys(h).sort(), lijst = namen.join(';'), bereik = `${dag}/${s.regio}/s3/aws4_request`;
  const vraag = ['GET', url.pathname, '', ...namen.map(n => `${n}:${h[n]}`), '', lijst, leeg].join('\n');
  const teken = mac(mac(mac(mac(mac(`AWS4${s.geheim}`, dag), s.regio), 's3'), 'aws4_request'), ['AWS4-HMAC-SHA256', tijd, bereik, hex(vraag)].join('\n')).toString('hex');
  const { host: _, ...rest } = h;
  return { url: url.href, headers: { ...rest, authorization: `AWS4-HMAC-SHA256 Credential=${s.sleutel}/${bereik}, SignedHeaders=${lijst}, Signature=${teken}` } };
}

/** Eén object uit een bucket, bijvoorbeeld de tekst die te groot was voor een bericht. `undefined` als het er niet is. */
export async function haalObject(s: S3, sleutel: string, max: number): Promise<Buffer | undefined> {
  const { url, headers } = onderteken(s, sleutel), r = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60_000) }).catch(() => { throw opslagFout(); });
  if (r.status === 404) { await r.body?.cancel(); return undefined; }
  if (r.status !== 200 || !r.body || Number(r.headers.get('content-length')) > max) { await r.body?.cancel(); console.error(`objectopslag gaf ${r.status} voor de tekst van een bericht`); throw opslagFout(); }
  const b = Buffer.from(await r.arrayBuffer());
  return b.length > max ? undefined : b;
}
/** Wachttijd in ms; de test maakt hem korter. */
export const WACHT = { ververs: 60_000 };

export class Documenten {
  readonly per: Map<string, DocumentMeta>;
  #bron?: Bron;
  /** De tekst van wat via de berichtenbus binnenkwam (server/ingest.ts). */
  readonly #ingest = new Map<string, { delen: string[]; md: Buffer }>();
  readonly #teksten = new Map<string, Promise<string[]>>();
  constructor(lijst: readonly DocumentMeta[], bron?: Bron) { this.#bron = bron; this.per = new Map(bron ? lijst.map(d => [d.id, d]) : []); }
  /** Docling zet documenten na elkaar om. Wat er sinds de laatste versie bij kwam, staat in `omgezet.json` naast de documenten; zo is
   *  daar geen nieuwe versie van Scholar voor nodig. Alleen als de PDF dezelfde is. */
  async vulAan(kent: (id: string) => boolean): Promise<number> {
    if (!this.#bron) return 0;
    this.#kent = kent; this.#gelezen = Date.now();
    const l = await this.#haal('omgezet.json').catch(() => undefined), delen: Buffer[] = [];
    if (!l) return 0;
    for await (const d of l.stroom) delen.push(d as Buffer);
    let n = 0;
    for (const x of (JSON.parse(Buffer.concat(delen).toString('utf8')) as { documenten: DocumentMeta[] }).documenten) {
      const oud = this.per.get(x.id);
      // Een PDF die er na deze versie bij kwam. Welke publicaties er zijn, staat in de dataset; een onbekend nummer telt niet.
      if (!oud) { if (kent(x.id)) { this.per.set(x.id, x); n++; } continue; }
      if (oud.pdf.sha256 !== x.pdf.sha256) continue;
      const omgezet = x.md && x.doclang && oud.doclang?.sha256 !== x.doclang.sha256, tekst = x.tekst && oud.tekst?.sha256 !== x.tekst.sha256, recht = x.url !== oud.url || x.licentie !== oud.licentie;
      if (!omgezet && !tekst && !recht && !!oud.besloten === !!x.besloten) continue;
      this.per.set(x.id, { ...oud, url: x.url, licentie: x.licentie, ...(x.besloten ? { besloten: true } : {}), ...(tekst ? { tekst: x.tekst } : {}), ...(omgezet ? { md: x.md, doclang: x.doclang, ...(x.docling ? { docling: x.docling } : {}), ...(x.blokken ? { blokken: x.blokken } : {}), ...(x.ocr ? { ocr: true } : {}), ...(x.opnieuw ? { opnieuw: x.opnieuw } : {}), ...(x.kaal ? { kaal: x.kaal } : {}), ...(x.formules ? { formules: x.formules } : {}) } : {}) }); n++;
    }
    return n;
  }
  #kent?: (id: string) => boolean; #gelezen = 0; #leest?: Promise<unknown>;
  /** Past een bestand niet bij het register, dan staat er net een nieuwe versie. Lees het register opnieuw, hooguit eens per minuut. Wie er
   *  tegelijk achter komt, wacht op dezelfde keer. Waar als er sinds `oud` een nieuwe versie van dit document bekend is. */
  async #ververs(oud: DocumentMeta): Promise<boolean> {
    if (this.#kent && !this.#leest && this.per.get(oud.id) === oud && Date.now() - this.#gelezen > WACHT.ververs) this.#leest = this.vulAan(this.#kent).catch(() => 0).finally(() => { this.#leest = undefined; });
    await this.#leest;
    return this.per.get(oud.id) !== oud;
  }
  /** Wat er al over een publicatie bekend was voor haar tekst van de bus kwam. */ readonly #eerder = new Map<string, DocumentMeta>();
  zet(meta: DocumentMeta, delen: string[], md: string): void {
    const oud = this.per.get(meta.id);
    if (oud && !oud.ingest) this.#eerder.set(oud.id, oud);
    this.per.set(meta.id, meta); this.#ingest.set(meta.id, { delen, md: Buffer.from(md) });
  }
  haalWeg(id: string): void { const oud = this.#eerder.get(id); if (!this.#ingest.delete(id)) return; if (oud) { this.per.set(id, oud); this.#eerder.delete(id); } else this.per.delete(id); }
  get waar(): string { return !this.#bron ? 'uit' : 'map' in this.#bron ? 'map' : 'objectopslag'; }

  async #haal(naam: string): Promise<Lading> {
    const b = this.#bron, eigen = this.#ingest.get(naam.replace(/\.md$/, ''))?.md;
    if (eigen) return { stroom: Readable.from([eigen]), bytes: eigen.length };
    if (!b) throw onbekend();
    if ('map' in b) {
      const f = join(b.map, naam), n = await stat(f).then(s => s.size, () => { throw opslagFout(); });
      return { stroom: createReadStream(f), bytes: n };
    }
    const { url, headers } = onderteken(b, naam);
    // De tijdslimiet geldt tot het antwoord begint; een groot bestand over een trage lijn mag daarna langer duren.
    const stop = new AbortController(), klok = setTimeout(() => stop.abort(new Error('geen antwoord binnen 15 seconden')), 15_000);
    const r = await fetch(url, { headers, redirect: 'error', signal: stop.signal }).catch(e => { console.error('objectopslag onbereikbaar:', (e as Error).message, (e as Error).cause ?? ''); throw opslagFout(); }).finally(() => clearTimeout(klok));
    if (r.status !== 200 || !r.body) { console.error(`objectopslag gaf ${r.status} voor ${naam}`); await r.body?.cancel(); throw opslagFout(); }
    return { stroom: Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]), bytes: Number(r.headers.get('content-length')) };
  }

  /** Een heel bestand uit de opslag, alleen als het precies het verwachte bestand is. */
  async bestand(b: { naam: string; bytes: number; sha256: string }): Promise<Buffer> {
    const l = await this.#haal(b.naam), delen: Buffer[] = [];
    for await (const d of l.stroom) delen.push(d as Buffer);
    const uit = Buffer.concat(delen);
    if (uit.length !== b.bytes || createHash('sha256').update(uit).digest('hex') !== b.sha256) throw new Error(`${b.naam} is niet het verwachte bestand (${uit.length} bytes)`);
    return uit;
  }

  /** Of er tekst is om te lezen en samen te vatten. */
  leesbaar(id: string): boolean { const d = this.per.get(id); return !!d && (!!d.ingest || (!d.besloten && !NIET_OPENBAAR.has(id))) && !!(d.md ?? d.tekst); }
  /** De tekst per bladzijde: uit de Markdown van Docling als die er is, anders de tekstlaag van de PDF. */
  async tekst(id: string): Promise<string[] | undefined> {
    if (!this.leesbaar(id)) return undefined;
    const eigen = this.#ingest.get(id);
    if (eigen) return eigen.delen;
    const d = this.per.get(id)!, sleutel = (d.md ?? d.tekst)!.sha256, t = this.#teksten;
    let l = t.get(sleutel);
    if (l) t.delete(sleutel);
    else {
      l = d.md ? this.bestand({ naam: `${id}.md`, ...d.md }).then(b => b.toString('utf8').split(/<!-- pagina \d+ -->/).slice(1).map(p => zonderCodes(p.replace(/<!-- [\w-]+ -->/g, '')).trim())) : this.bestand({ naam: `${id}.txt`, ...d.tekst! }).then(b => b.toString('utf8').split('\f'));
      l.catch(() => t.delete(sleutel));
    }
    t.set(sleutel, l);
    if (t.size > 60) t.delete(t.keys().next().value!);
    return l.catch(async e => { if (await this.#ververs(d)) return this.tekst(id); throw e; });
  }

  async route(req: IncomingMessage, res: ServerResponse, pad: string, url: URL): Promise<void> {
    const m = /^\/documenten\/([a-z0-9-]{1,200})(?:\.(pdf|md|dclg\.xml))?$/.exec(pad), d = m && this.per.get(m[1]!);
    if (!d) throw onbekend('Van deze publicatie kent Scholar geen document.');
    if (!m[2]) return sendJson(res, { ...d, ...(NIET_OPENBAAR.has(d.id) && !d.ingest ? { besloten: true } : {}), leesbaar: this.leesbaar(d.id) });
    // Oude links naar de PDF blijven werken: ze gaan naar het instituut.
    if (m[2] === 'pdf') { if (!d.url || !/^https:\/\//.test(d.url)) throw onbekend('De PDF staat bij het instituut.'); res.writeHead(302, { ...VEILIG, location: d.url, 'cache-control': 'no-store', 'content-length': '0' }); res.end(); return; }
    if (!d.ingest && (d.besloten || NIET_OPENBAAR.has(d.id))) throw new HttpError(403, 'bron', 'Dit document noemt zichzelf vertrouwelijk. De tekst staat alleen bij het instituut.');
    const vorm = m[2] as keyof typeof VORMEN, [veld, type] = VORMEN[vorm], b = d[veld];
    if (!b) throw onbekend('Dit document is nog niet omgezet naar DocLang en Markdown.');
    const naam = `${d.id}.${vorm}`, etag = `"${b.sha256}"`, wil = String(req.headers['accept-encoding'] ?? ''), pak = /\bbr\b/.test(wil) ? 'br' : /\bgzip\b/.test(wil) ? 'gzip' : undefined;
    const h: Record<string, string> = {
      ...VEILIG, 'content-type': type, etag: pak ? `W/${etag}` : etag, 'cache-control': 'private, no-cache', vary: 'accept-encoding', ...(pak ? { 'content-encoding': pak } : { 'content-length': String(b.bytes) }),
      'content-disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${naam}"`,
      // XML van een ander kan geen script draaien of iets ophalen als iemand hem los opent.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    };
    if (String(req.headers['if-none-match'] ?? '').includes(etag)) { res.writeHead(304, h); res.end(); return; }
    if (req.method === 'HEAD') { res.writeHead(200, h); res.end(); return; }
    const l = await this.#haal(naam);
    if (l.bytes !== b.bytes) { l.stroom.destroy(); if (await this.#ververs(d)) return this.route(req, res, pad, url); console.error(`${naam}: ${l.bytes} bytes in de opslag, ${b.bytes} verwacht`); throw opslagFout(); }
    res.writeHead(200, h);
    // Sluit de lezer het tabblad, dan breekt de stroom af; dat is geen fout van de server.
    const klaar = pak === 'br' ? pipeline(l.stroom, createBrotliCompress({ params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } }), res) : pak ? pipeline(l.stroom, createGzip({ level: 6 }), res) : pipeline(l.stroom, res);
    await klaar.catch(e => { if (!res.destroyed) res.destroy(); if ((e as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`${naam}: afgebroken (${(e as Error).message})`); });
  }
}
