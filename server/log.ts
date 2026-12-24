// Logging, metrieken en traces volgens ADR-030: JSON op stdout (Promtail → Loki), /metrics (Prometheus) en spans via OTLP (Tempo).
// Vaste velden: timestamp, level, service, tenant_id, trace_id, span_id, message. Geen npm-pakketten: het is een handvol regels.
//
// Wat er nooit in staat (ADR-030, addendum 2026-07-11): de tekst van een vraag, een antwoord of een document, namen, e-mailadressen,
// netwerkadressen en cookies. Wie iets deed, staat er als `actor` (bezoeker, gebruiker) en als HMAC met een sleutel van deze
// omgeving. Zo zijn storingen van één persoon te volgen zonder te weten wie het is.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { format } from 'node:util';

export type Niveau = 'debug' | 'info' | 'warning' | 'error' | 'critical';
const RANG: Record<Niveau, number> = { debug: 10, info: 20, warning: 30, error: 40, critical: 50 };
type Waarde = string | number | boolean | undefined | null | readonly (string | number)[];
export type Velden = Record<string, Waarde>;
interface Spoor { trace: string; span: string; velden: Velden }

const spoor = new AsyncLocalStorage<Spoor>();
const env = process.env, hex = (n: number) => randomBytes(n).toString('hex');
export const log = {
  service: 'scholar', tenant: env.TENANT?.trim() || 'demo',
  /** JSON in productie. Op een ontwikkelmachine leesbare regels, tenzij LOG_FORMAT=json. */
  json: env.LOG_FORMAT ? env.LOG_FORMAT === 'json' : env.AUTH_MODE === 'gateway',
  drempel: RANG[(env.LOG_LEVEL?.trim().toLowerCase() as Niveau) ?? 'info'] ?? RANG.info,
  schrijf: (regel: string) => { process.stdout.write(`${regel}\n`); },
};
let geheim: Buffer = randomBytes(32);
/** De sleutel voor schuilnamen; dezelfde na een herstart, anders in elke omgeving. */
export const zetLogGeheim = (g: Buffer) => { geheim = createHmac('sha256', g).update('scholar-log-v1').digest(); };
const schuil = (soort: string, waarde: string) => createHmac('sha256', geheim).update(`${log.tenant}\n${soort}\n${waarde}`).digest('hex').slice(0, 24);
export const actorVelden = (sub: string, gast: boolean): Velden => ({ actor: gast ? 'bezoeker' : 'gebruiker', actor_hmac: schuil('actor', sub), hmac_key_version: 'v1' });
export const vraagHmac = (tekst: string) => schuil('vraag', tekst.normalize('NFKC').trim().toLowerCase());

/** Eén regel. Een veld zonder waarde blijft weg. */
export function meld(level: Niveau, message: string, velden: Velden = {}): void {
  if (RANG[level] < log.drempel) return;
  const s = spoor.getStore(), v = Object.fromEntries(Object.entries({ ...s?.velden, ...velden }).filter(([, x]) => x !== undefined && x !== null));
  // Een regeleinde of stuurteken uit een foutmelding mag geen tweede regel worden; JSON.stringify regelt dat al, de leesbare vorm niet.
  if (!log.json) { log.schrijf(`${level === 'info' ? '' : `${level.toUpperCase()} `}${message}${Object.keys(velden).length ? ` ${Object.entries(velden).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}=${String(x)}`).join(' ')}` : ''}`.replace(/[\r\n]+\s*/g, ' | ')); return; }
  log.schrijf(JSON.stringify({ timestamp: new Date().toISOString(), level, service: log.service, tenant_id: log.tenant, ...(s ? { trace_id: s.trace, span_id: s.span } : {}), message: message.slice(0, 2000), ...v }));
}
export const foutVelden = (e: unknown): Velden => (e instanceof Error
  ? { 'error.type': e.name, 'error.message': `${e.message}${e.cause instanceof Error ? ` (${e.cause.message})` : ''}`.slice(0, 500), 'error.stack': e.stack?.split('\n').slice(1, 7).map(r => r.trim()).join(' < ') }
  : { 'error.message': String(e).slice(0, 500) });

/** Alles wat nog via console gaat, ook van pakketten, wordt dezelfde JSON-regel. Een Error achteraan krijgt eigen velden. */
export function vangConsole(): void {
  const via = (level: Niveau) => (...a: unknown[]) => { const e = a.at(-1) instanceof Error ? a.pop() as Error : undefined; meld(level, format(...a).replace(/:\s*$/, '') || e?.message || '', e ? foutVelden(e) : {}); };
  console.debug = via('debug'); console.log = console.info = via('info'); console.warn = via('warning'); console.error = via('error');
}

// ---- Metrieken

type Label = Record<string, string>;
const sleutel = (naam: string, l: Label) => { const k = Object.entries(l).map(([n, w]) => `${n}="${w.replace(/[\\"\n]/g, '_')}"`).join(','); return k ? `${naam}{${k}}` : naam; };
const tellers = new Map<string, number>(), standen = new Map<string, () => number>(), uitleg = new Map<string, [string, string]>();
const VAKKEN = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 40, 80];
const metingen = new Map<string, { l: Label; naam: string; som: number; n: number; vak: number[] }>();
const beschrijf = (naam: string, soort: string, wat: string) => { if (!uitleg.has(naam)) uitleg.set(naam, [soort, wat]); };
export function tel(naam: string, wat: string, l: Label = {}, n = 1): void { beschrijf(naam, 'counter', wat); const k = sleutel(naam, l); tellers.set(k, (tellers.get(k) ?? 0) + n); }
export function meet(naam: string, wat: string, seconden: number, l: Label = {}): void {
  beschrijf(naam, 'histogram', wat);
  const k = sleutel(naam, l), m = metingen.get(k) ?? { l, naam, som: 0, n: 0, vak: VAKKEN.map(() => 0) };
  m.som += seconden; m.n++; VAKKEN.forEach((g, i) => { if (seconden <= g) m.vak[i]!++; }); metingen.set(k, m);
}
export function stand(naam: string, wat: string, f: () => number): void { beschrijf(naam, 'gauge', wat); standen.set(naam, f); }
export function metriekTekst(): string {
  const per = new Map<string, string[]>(), zet = (naam: string, r: string) => { const l = per.get(naam); if (l) l.push(r); else per.set(naam, [r]); };
  for (const [k, n] of tellers) zet(k.split('{')[0]!, `${k} ${n}`);
  for (const [naam, f] of standen) zet(naam, `${naam} ${f()}`);
  for (const m of metingen.values()) { m.vak.forEach((n, i) => zet(m.naam, `${sleutel(`${m.naam}_bucket`, { ...m.l, le: String(VAKKEN[i]) })} ${n}`)); zet(m.naam, `${sleutel(`${m.naam}_bucket`, { ...m.l, le: '+Inf' })} ${m.n}`); zet(m.naam, `${sleutel(`${m.naam}_sum`, m.l)} ${m.som.toFixed(4)}`); zet(m.naam, `${sleutel(`${m.naam}_count`, m.l)} ${m.n}`); }
  return `${[...per].map(([n, r]) => { const [s, w] = uitleg.get(n)!; return `# HELP ${n} ${w}\n# TYPE ${n} ${s}\n${r.join('\n')}`; }).join('\n')}\n`;
}
/** Eigen poort naast de server, zoals ADR-030 vraagt. Kong komt hier niet bij; een NetworkPolicy laat alleen het toezicht binnen. */
export function metriekServer(poort: number, bind: string): Server {
  const p = process, t0 = Date.now() / 1000 - p.uptime();
  stand('process_resident_memory_bytes', 'Geheugen van het proces', () => p.memoryUsage.rss());
  stand('process_start_time_seconds', 'Start van het proces', () => Math.round(t0));
  const s = createServer((req, res) => { if (req.url !== '/metrics') { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' }); res.end(metriekTekst()); });
  s.listen(poort, bind); return s;
}

// ---- Traces (W3C Trace Context, OTLP/HTTP met JSON)

interface Span { traceId: string; spanId: string; parentSpanId?: string; name: string; kind: 1 | 2 | 3; startTimeUnixNano: string; endTimeUnixNano: string; attributes: { key: string; value: Record<string, unknown> }[]; status: { code: 0 | 1 | 2 } }
const doel = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim().replace(/\/$/, ''), nano = (ms: number) => `${Math.round(ms * 1000)}000`;
const wacht: Span[] = [];
let klok: NodeJS.Timeout | undefined;
const attr = (v: Velden) => Object.entries(v).flatMap(([key, x]) => (x === undefined || x === null ? [] : [{ key, value: typeof x === 'number' ? (Number.isInteger(x) ? { intValue: String(x) } : { doubleValue: x }) : typeof x === 'boolean' ? { boolValue: x } : { stringValue: Array.isArray(x) ? x.join(',') : String(x) } }]));
async function verstuur(): Promise<void> {
  klok = undefined;
  const spans = wacht.splice(0, 512);
  if (!spans.length || !doel) return;
  const body = JSON.stringify({ resourceSpans: [{ resource: { attributes: attr({ 'service.name': log.service, 'service.version': env.IMAGE_VERSION || 'lokaal', 'service.namespace': 'indentia', 'tenant.id': log.tenant }) }, scopeSpans: [{ scope: { name: 'scholar' }, spans }] }] });
  // Een storing in het toezicht mag de app niet raken en geen eigen logstroom worden: tellen is genoeg.
  await kaleFetch(`${doel}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(5000) }).then(async r => { await r.body?.cancel(); if (!r.ok) throw new Error(String(r.status)); }).catch(() => tel('scholar_trace_export_failed_total', 'Spans die niet bij de collector aankwamen', {}, spans.length));
}
function bewaarSpan(s: Span): void { if (!doel) return; if (wacht.length < 4096) wacht.push(s); klok ??= setTimeout(() => void verstuur(), 3000).unref(); }

/** Voert `f` uit als onderdeel van het lopende spoor, of begint er een. */
export async function span<T>(naam: string, velden: Velden, f: () => Promise<T>, kind: 1 | 2 | 3 = 3): Promise<T> {
  const ouder = spoor.getStore(), s: Spoor = { trace: ouder?.trace ?? hex(16), span: hex(8), velden: ouder?.velden ?? {} }, t0 = Date.now(), p0 = performance.now();
  let code: 1 | 2 = 1;
  try { return await spoor.run(s, f); } catch (e) { code = 2; throw e; } finally { bewaarSpan({ traceId: s.trace, spanId: s.span, ...(ouder ? { parentSpanId: ouder.span } : {}), name: naam, kind, startTimeUnixNano: nano(t0), endTimeUnixNano: nano(t0 + performance.now() - p0), attributes: attr(velden), status: { code } }); }
}
/** Voor een aanroep naar een andere dienst: dan loopt het spoor daar door. */
export const spoorKop = (): Record<string, string> => { const s = spoor.getStore(); return s ? { traceparent: `00-${s.trace}-${s.span}-01` } : {}; };
export const spoorId = () => spoor.getStore()?.trace;
/** Velden die op elke volgende regel van dit verzoek komen te staan. */
export const zetVelden = (v: Velden) => { const s = spoor.getStore(); if (s) Object.assign(s.velden, v); };

/** Elke aanroep naar een andere dienst krijgt een span en een meting: de graaf, AgentGateway, de objectopslag, Lexicon en de wiki. Het
 *  adres staat er zonder vraagdeel in, en de inhoud nooit. */
const kaleFetch = globalThis.fetch;
export function volgFetch(): void {
  globalThis.fetch = async (invoer, init) => {
    const url = new URL(invoer instanceof Request ? invoer.url : String(invoer)), method = init?.method ?? 'GET', dienst = /^(127\.|localhost)/.test(url.hostname) ? (/^\/(sparql|data|health)/.test(url.pathname) ? 'graaf' : 'lokaal') : url.hostname.split('.')[0]!;
    if (url.pathname === '/health') return kaleFetch(invoer, init);
    const h = new Headers(init?.headers ?? (invoer instanceof Request ? invoer.headers : undefined)), p0 = performance.now();
    let status = 0;
    return span(`${method} ${dienst}`, { 'peer.service': dienst, 'http.method': method, 'url.path': dienst === 'graaf' || dienst.startsWith('garage') ? url.pathname.split('/').slice(0, 2).join('/') : url.pathname }, async () => {
      // Het spoor loopt door bij diensten van het platform. Een ondertekend verzoek aan de objectopslag blijft precies zoals het was.
      if (!h.get('authorization')?.startsWith('AWS4')) for (const [k, w] of Object.entries(spoorKop())) h.set(k, w);
      const r = await kaleFetch(invoer, { ...init, headers: h }); status = r.status; return r;
    }).finally(() => meet('scholar_upstream_duration_seconds', 'Tijd tot het eerste antwoord van een andere dienst', (performance.now() - p0) / 1000, { dienst, status: status ? String(status) : 'geen' }));
  };
}

/** De eigen woorden van de wiki. Op de tweede plek staat daar altijd een nummer of de naam van een artikel. */
const WIKI = new Set(['kast', 'okf', 'okf.zip', 'maken', 'geschiedenis', 'voorstellen', 'pagina', 'controleer', 'citaten', 'artikel', 'terug', 'goedkeuren', 'afwijzen', 'intrekken', 'meldingen', 'sluiten', 'bronnen', 'vervalt', 'gezondheid', 'bij', 'persoon']);
/** Een adres zonder wat iemand invulde: nummers en namen worden `:id`, en de zoekvraag blijft weg. */
export function routeVan(pad: string): string {
  const d = pad.split('/').filter(Boolean);
  if (!pad.startsWith('/api/v1/')) return /^\/assets\//.test(pad) ? '/assets/:bestand' : /^\/(healthz|readyz|aanmelden)$/.test(pad) ? pad : '/:pagina';
  if (d[2] === 'wiki') return `/${d.map((x, i) => (i < 3 || (i !== 4 && WIKI.has(x)) ? x : ':id')).join('/')}`;
  const vast = new Set(['stop', 'stroom', 'vraag', 'rdf', 'verwijzing', 'export', 'overnemen', 'gegevens', 'resultaten', 'weergave', 'tekst', 'titel', 'samenhang', 'voorstellen', 'goedkeuren', 'afkeuren']);
  return `/${d.slice(0, 3).join('/')}${d.slice(3).map(x => (vast.has(x) ? `/${x}` : '/:id')).join('')}`;
}
/** Eén verzoek: een span, een regel in het log en twee metrieken. Assets en gezondheidscontroles staan op `debug`. */
export function metLog(f: (req: IncomingMessage, res: ServerResponse) => Promise<void>, basis: string): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return (req, res) => {
    const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(String(req.headers.traceparent ?? '')), geldig = m && !/^0+$/.test(m[1]!) && !/^0+$/.test(m[2]!);
    const s: Spoor = { trace: geldig ? m[1]! : hex(16), span: hex(8), velden: {} }, t0 = Date.now(), p0 = performance.now();
    let pad = (req.url ?? '/').split('?')[0]!; if (basis && pad.startsWith(basis)) pad = pad.slice(basis.length) || '/';
    const route = routeVan(pad), method = /^[A-Z]{3,7}$/.test(req.method ?? '') ? req.method! : 'ANDERS';
    res.setHeader('x-trace-id', s.trace);
    return spoor.run(s, async () => {
      let klaar = false;
      const af = () => {
        if (klaar) return; klaar = true;
        const ms = performance.now() - p0, status = res.writableFinished ? res.statusCode : 499, api = route.startsWith('/api/'), stil = !api && status < 400;
        spoor.run(s, () => meld(status >= 500 ? 'error' : stil ? 'debug' : 'info', `${method} ${route} ${status}`, { event: 'http_request', 'http.method': method, 'http.route': route, 'http.status_code': status, duration_ms: Math.round(ms) }));
        tel('scholar_http_requests_total', 'Verzoeken per route en status', { method, route, status: String(status) });
        if (api && !/stroom|vraag/.test(route)) meet('scholar_http_request_duration_seconds', 'Duur van een verzoek', ms / 1000, { method, route });
        if (api) bewaarSpan({ traceId: s.trace, spanId: s.span, ...(geldig ? { parentSpanId: m[2]! } : {}), name: `${method} ${route}`, kind: 2, startTimeUnixNano: nano(t0), endTimeUnixNano: nano(t0 + ms), attributes: attr({ 'http.method': method, 'http.route': route, 'http.status_code': status, ...s.velden }), status: { code: status >= 500 ? 2 : 1 } });
      };
      res.on('finish', af); res.on('close', af);
      await f(req, res);
    });
  };
}
/** Voor een nette stop: wat er nog aan spans klaarstaat, gaat eerst weg. */
export const leeg = () => verstuur();
