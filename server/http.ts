// HTTP-hulpmiddelen: problem+json, JSON-body's en antwoorden. Patroon van indentia/ils server/http.ts.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createGzip } from 'node:zlib';
import type { ProblemDetails } from '../shared/types.ts';
import { foutVelden, meld, spoorId } from './log.ts';

const TITEL: Record<string, string> = {
  ongeldig: 'Ongeldige aanvraag', aanmelden: 'Niet aangemeld', geweigerd: 'Niet toegestaan', onbekend: 'Niet gevonden', te_groot: 'Te groot', graaf: 'Graaf niet beschikbaar', intern: 'Interne fout', vol: 'Grens bereikt', opslag: 'Documenten niet bereikbaar', wiki: 'Wiki niet beschikbaar', bron: 'Te lezen bij de bron',
};
export class HttpError extends Error {
  status: number; code: string;
  constructor(status: number, code: string, detail: string) { super(detail); this.status = status; this.code = code; }
}
/** Vlak na een herstart: het lukt zo wel. De app probeert het dan zelf opnieuw (src/api.ts). */
export class NogNietKlaar extends HttpError { constructor(detail: string) { super(503, 'graaf', detail); } }
export const ongeldig = (d: string) => new HttpError(400, 'ongeldig', d);
export const onbekend = (d = 'Deze pagina of dit gegeven bestaat niet.') => new HttpError(404, 'onbekend', d);

export const VEILIG: Record<string, string> = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN',
};
export function sendJson(res: ServerResponse, body: unknown, status = 200, headers: Record<string, string> = {}): void {
  const b = Buffer.from(JSON.stringify(body));
  const h = { ...VEILIG, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding', ...headers };
  // Een lang antwoord gaat ingepakt over de lijn; het inpakken gebeurt buiten de hoofdlus.
  if (b.byteLength > 16_384 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] ?? ''))) { res.writeHead(status, { ...h, 'content-encoding': 'gzip' }); const z = createGzip({ level: 5 }); z.on('error', () => res.destroy()); z.pipe(res); z.end(b); return; }
  res.writeHead(status, { ...h, 'content-length': String(b.byteLength) });
  res.end(b);
}
export function sendText(res: ServerResponse, body: string, type: string, headers: Record<string, string> = {}): void {
  const b = Buffer.from(body);
  res.writeHead(200, { ...VEILIG, 'content-type': `${type}; charset=utf-8`, 'content-length': String(b.byteLength), 'cache-control': 'no-store', ...headers });
  res.end(b);
}
export function sendProblem(res: ServerResponse, e: unknown): void {
  const h = e instanceof HttpError ? e : new HttpError(500, 'intern', 'Er ging iets mis op de server. Probeer het opnieuw.');
  const p: ProblemDetails = { type: 'about:blank', title: TITEL[h.code] ?? 'Fout', status: h.status, detail: h.message, code: h.code, ...((h.status === 500 || h.status === 502) && spoorId() ? { trace_id: spoorId() } : {}) };
  if (!(e instanceof HttpError)) meld('error', 'onverwachte fout', foutVelden(e));
  if (res.headersSent) { res.end(); return; }
  sendJson(res, p, h.status, { 'content-type': 'application/problem+json; charset=utf-8', ...(h instanceof NogNietKlaar ? { 'retry-after': '2' } : {}) });
}
export async function readJson(req: IncomingMessage, limiet = 64 * 1024): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'ongeldig', 'Stuur de gegevens als application/json.');
  const teGroot = () => new HttpError(413, 'te_groot', 'De aanvraag is te groot.');
  // Vooraf weigeren laat de verbinding heel, zodat de browser dit antwoord ook leest.
  if (Number(req.headers['content-length']) > limiet) throw teGroot();
  const stukken: Buffer[] = [];
  let n = 0;
  for await (const s of req as AsyncIterable<Buffer>) {
    n += s.length;
    if (n > limiet) throw teGroot();
    stukken.push(s);
  }
  let v: unknown;
  try { v = JSON.parse(Buffer.concat(stukken).toString('utf8')); } catch { throw ongeldig('De aanvraag is geen geldige JSON.'); }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw ongeldig('De aanvraag moet een JSON-object zijn.');
  return v as Record<string, unknown>;
}
/** Verplichte tekst, ontdaan van witruimte en stuurtekens. */
export function tekstVeld(b: Record<string, unknown>, naam: string, { min = 0, max = 500 }: { min?: number; max?: number } = {}): string {
  const v = b[naam];
  const t = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (typeof v !== 'string' && min > 0) throw ongeldig(`Het veld "${naam}" ontbreekt.`);
  if (t.length < min) throw ongeldig(`Het veld "${naam}" is te kort (minstens ${min} tekens).`);
  if (t.length > max) throw ongeldig(`Het veld "${naam}" is te lang (hoogstens ${max} tekens).`);
  return t;
}
export function keuze<T extends string>(b: Record<string, unknown>, naam: string, uit: readonly T[]): T {
  if (!uit.includes(b[naam] as T)) throw ongeldig(`Het veld "${naam}" moet een van deze waarden zijn: ${uit.join(', ')}.`);
  return b[naam] as T;
}
