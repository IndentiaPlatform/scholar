// De wiki. De motor (wiki/, Rust op IndentiaDB) beslist alles: rechten, controles van citaten, besluiten. Deze laag geeft het
// token van de gebruiker door, voegt toe wat Scholar zelf weet, en rekent na wat er aan de wiki ontbreekt. Zij schrijft niets.
//  gateway: Kong zet naast de aanmeldheaders ook `Authorization: Bearer …`, een token met de audience van de wiki-motor.
//  local:   een proefpersoon uit de motor, gekozen in het scherm en bewaard in een cookie.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Begrip } from '../shared/types.ts';
import { kaal, zinnenVan, type Gezondheid, type Punt, type Vermelding, type Wiki, type WikiAntwoord, type WikiClaim } from '../shared/wiki.ts';
import type { Auth } from './auth.ts';
import type { Gegevens } from './gegevens.ts';
import type { Uitslag, WikiArtikel, WikiKijk } from './gereedschap-wiki.ts';
import { HttpError, onbekend, ongeldig, readJson, sendJson, tekstVeld, VEILIG } from './http.ts';
import { plat } from './tekst.ts';

/** Het token van de gebruiker, en de naam die bij een wijziging komt te staan. */
export interface Toegang { token: string; naam?: string }
const COOKIE = 'scholar-wiki-persoon', ID = '[0-9a-zA-Z-]{1,64}';
const LEES = new RegExp(`^/(kast|okf|okf\\.zip|maken/${ID}|geschiedenis/${ID}(/[0-9]{1,5})?|voorstellen/${ID}/pagina)$`);
const SCHRIJF = new RegExp(`^/(controleer|citaten|artikel|pagina|okf|maken|terug|voorstellen|voorstellen/${ID}/(goedkeuren|afwijzen|intrekken)|meldingen|meldingen/${ID}/sluiten|bronnen/${ID}/vervalt)$`);
const CODE: Record<number, string> = { 400: 'ongeldig', 401: 'aanmelden', 403: 'geweigerd', 404: 'onbekend', 413: 'te_groot', 422: 'ongeldig', 429: 'vol' };

export class WikiPoort {
  readonly #url: string; readonly #auth: Auth; readonly #g: Gegevens; readonly #pad: string;
  constructor(o: { url: string; auth: Auth; gegevens: Gegevens; basis: string }) {
    if (!/^https?:\/\/[^/]+\/?$/.test(o.url)) throw new Error('WIKI_URL moet een adres zonder pad zijn.');
    this.#url = o.url.replace(/\/$/, ''); this.#auth = o.auth; this.#g = o.gegevens; this.#pad = `${o.basis}/`;
  }
  async route(req: IncomingMessage, res: ServerResponse, pad: string, url: URL): Promise<void> {
    const schrijft = req.method !== 'GET' && req.method !== 'HEAD';
    if (this.#auth.mode === 'local' && pad === '/persoon' && schrijft) return this.#kies(req, res);
    const token = await this.#token(req);
    if (schrijft) {
      if (req.method !== 'POST' || !SCHRIJF.test(pad)) throw onbekend('Deze route bestaat niet.');
      return sendJson(res, await this.#json(pad, token, await readJson(req, pad === '/okf' || pad === '/pagina' ? 1024 * 1024 : 256 * 1024)));
    }
    if (pad === '' || pad === '/') return sendJson(res, await this.#alles(token));
    if (pad === '/gezondheid') return sendJson(res, await gezondheid(await this.lees(token), this.#g));
    if (pad === '/bij') {
      const w = await this.lees(token), b = url.searchParams.get('begrip'), werk = url.searchParams.get('werk'), begrip = b ? this.#g.begrip.get(b) : undefined;
      if (!werk && !begrip) throw ongeldig('Noem een publicatie of een begrip.');
      return sendJson(res, werk ? bijWerk(w, werk) : bijBegrip(w, begrip!));
    }
    if (!LEES.test(pad)) throw onbekend('Deze route bestaat niet.');
    if (pad !== '/okf.zip') return sendJson(res, await this.#json(pad, token));
    const r = await this.#haal(pad, token), b = Buffer.from(await r.arrayBuffer());
    res.writeHead(200, { ...VEILIG, 'content-type': 'application/zip', 'content-length': String(b.byteLength), 'content-disposition': 'attachment; filename="scholar-wiki-okf.zip"', 'cache-control': 'no-store' });
    res.end(b);
  }
  /** Voor de assistent: lezen en nakijken met het token van de gebruiker. Niets hiervan schrijft. Leeg zonder toegang. */
  async kijk(req: IncomingMessage): Promise<WikiKijk | undefined> {
    const token = await this.#token(req).catch(() => null);
    return token === null ? undefined : { lees: () => this.lees(token), proef: a => this.#json<Uitslag>('/artikel', token, { ...a, proef: true }), teruggegeven: 0 };
  }
  /** Legt een artikel voor, op de klik en met het token van de gebruiker. De motor bepaalt of dat mag. */
  async dienIn(req: IncomingMessage, a: WikiArtikel): Promise<Uitslag & { id: string }> { return this.#json('/artikel', await this.#token(req), a); }
  lees(token: Toegang): Promise<Wiki> { return this.#json<Wiki>('/wiki', token); }

  async #alles(token: Toegang): Promise<WikiAntwoord> {
    const w = await this.lees(token), personen = this.#auth.mode === 'local' ? await this.#json<WikiAntwoord['personen']>('/proeflogin/personen') : undefined;
    for (const v of Object.values(w.werken)) if (this.#g.documenten.has(v.id)) { const k = this.#g.kort(v.id); v.document = true; if (k.vrij) v.vrij = true; if (k.pdf) v.pdf = k.pdf; }
    return { ...w, begrippen: begrippenBij(w, this.#g.d.begrippen), stellingen: stellingenBij(w, this.#g), ...(personen ? { personen } : {}) };
  }
  async #kies(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const wie = tekstVeld(await readJson(req), 'id', { min: 1, max: 20 }), l = await this.#json<{ id: string }[]>('/proeflogin/personen');
    if (!l.some(p => p.id === wie)) throw ongeldig('Deze proefpersoon bestaat niet.');
    sendJson(res, { ok: true }, 200, { 'set-cookie': `${COOKIE}=${wie}; Path=${this.#pad}; HttpOnly; SameSite=Strict` });
  }
  async #token(req: IncomingMessage): Promise<Toegang> {
    if (this.#auth.mode === 'gateway') {
      const t = /^Bearer ([\w.~+/-]+=*)$/i.exec(req.headers.authorization ?? '')?.[1];
      if (!t) throw new HttpError(403, 'geweigerd', 'Uw account heeft geen toegang tot de wiki.');
      // Zoals Kong de naam zet; Node leest een kop byte voor byte, dus zo gaat zij ook weer door.
      const naam = [req.headers['x-auth-request-user'], req.headers['x-auth-request-email']].find(n => typeof n === 'string' && n.trim());
      return { token: t, ...(typeof naam === 'string' ? { naam: naam.trim().slice(0, 320) } : {}) };
    }
    const wie = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z]{1,20})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1] ?? 'lot';
    return this.#json<{ token: string }>(`/proeflogin/token/${wie}`);
  }
  async #haal(pad: string, wie?: Toegang, body?: unknown): Promise<Response> {
    let r: Response;
    try {
      // Een voorstel wacht op de keurder; die leest elke zin naast zijn citaat.
      r = await fetch(`${this.#url}/api${pad}`, { method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(body === undefined ? 20_000 : 55_000), headers: { ...(wie ? { authorization: `Bearer ${wie.token}`, ...(wie.naam ? { 'x-wiki-naam': wie.naam } : {}) } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch (e) {
      const traag = e instanceof DOMException && e.name === 'TimeoutError';
      throw new HttpError(traag ? 504 : 503, 'wiki', traag ? 'De wiki deed er te lang over. Kijk bij Beoordelen of het voorstel er al staat.' : 'De wiki is nu niet bereikbaar. Probeer het straks opnieuw.');
    }
    if (r.ok) return r;
    const f = (await r.json().catch(() => null)) as { fout?: unknown } | null;
    throw new HttpError(r.status, CODE[r.status] ?? 'wiki', typeof f?.fout === 'string' ? f.fout : 'De wiki kon dit niet verwerken. Controleer wat u invulde en probeer het opnieuw.');
  }
  async #json<T = unknown>(pad: string, wie?: Toegang, body?: unknown): Promise<T> { return (await (await this.#haal(pad, wie, body)).json()) as T; }
}

// ---- Wat Scholar erbij weet
const woord = (vormen: string[]): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${vormen.map(v => plat(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`, 'u');
const vormen = (b: Begrip) => [b.nl, b.en, ...b.ook].filter(v => v.length > 2);
const zelfde = (b: Begrip, titel: string) => vormen(b).some(v => plat(v) === plat(titel));

/** Begrippen uit de vaste lijst die een artikel noemt, het begrip waar het over gaat voorop. */
export function begrippenBij(w: Wiki, begrippen: Begrip[]): Record<string, { id: string; nl: string }[]> {
  const tekst = w.paginas.map(a => [a, plat(`${a.titel} ${a.beschrijving} ${zinnenVan(a).map(z => kaal(z.tekst)).join(' ')}`)] as const), uit: Record<string, { id: string; nl: string }[]> = {};
  const re = begrippen.map(b => [b, woord(vormen(b))] as const);
  for (const [a, t] of tekst) uit[a.id] = re.filter(([, r]) => r.test(t)).sort(([x], [y]) => Number(zelfde(y, a.titel)) - Number(zelfde(x, a.titel))).slice(0, 8).map(([b]) => ({ id: b.id, nl: b.nl }));
  return uit;
}
/** Uitspraak van Scholar achter een citaat: de motor geeft beide hetzelfde nummer als de tekst gelijk is. */
const uitspraakVan = (c: WikiClaim) => c.iri.split('/').at(-1)!;
const raakt = (c: WikiClaim, b: { werk: string; pagina: number; citaat: string; uitspraak: string }) => b.uitspraak === uitspraakVan(c) || (b.werk === c.werk && b.pagina === c.pagina && (b.citaat.includes(c.citaat) || c.citaat.includes(b.citaat)));

/** Stellingen die op hetzelfde citaat rusten als een zin in de wiki. */
export function stellingenBij(w: Wiki, G: Gegevens): Record<string, { id: string; tekst: string }[]> {
  const uit: Record<string, { id: string; tekst: string }[]> = {};
  for (const c of Object.values(w.claims)) {
    const l = [...(G.inStelling.get(c.werk) ?? [])].map(id => G.stelling.get(id)!).filter(s => s.bewijs.some(b => raakt(c, b)));
    if (l.length) uit[c.id] = l.map(s => ({ id: s.id, tekst: s.tekst }));
  }
  return uit;
}
const vermelding = (w: Wiki, telt: (z: { claims: string[]; tekst: string }) => boolean): Vermelding[] => w.paginas.map(a => ({ artikel: a.id, titel: a.titel, zinnen: zinnenVan(a).filter(telt).map(z => ({ id: z.id, tekst: kaal(z.tekst) })) }));
export const bijWerk = (w: Wiki, werk: string): Vermelding[] => vermelding(w, z => z.claims.some(c => w.claims[c]?.werk === werk)).filter(v => v.zinnen.length);
export function bijBegrip(w: Wiki, b: Begrip): Vermelding[] {
  const r = woord(vormen(b));
  return vermelding(w, z => r.test(plat(kaal(z.tekst)))).filter(v => v.zinnen.length || zelfde(b, v.titel)).sort((x, y) => Number(zelfde(b, y.titel)) - Number(zelfde(b, x.titel)) || y.zinnen.length - x.zinnen.length);
}

/** Kopregels en tabelresten uit een PDF zijn geen bevinding. */
const leesbaar = (t: string) => t.length < 420 && !/\b[A-Z]{3,}\s+[A-Z]{3,}\b/.test(t) && /^[\p{Lu}\d“"'(]/u.test(t);

/** Wat er aan de wiki schort of ontbreekt. Alles volgt uit tellen en vergelijken; hier komt geen taalmodel aan te pas. */
export async function gezondheid(w: Wiki, G: Gegevens, nu = new Date().getFullYear()): Promise<Gezondheid> {
  const p: Punt[] = [], alle = w.paginas.flatMap(a => zinnenVan(a).map(z => ({ a, z }))), gebruikt = new Set(alle.flatMap(x => x.z.claims)), claims = [...gebruikt].flatMap(c => w.claims[c] ?? []);
  const naam = (id: string) => { const x = G.werk.get(id) ?? w.werken[id]; return x ? `${x.instituut} ${x.jaar}, ${x.titel}` : id; };
  for (const t of w.tegenspraken) if (t.stand === 'open') p.push({ soort: 'open', titel: t.vraag, uitleg: t.uitleg, artikel: alle.find(x => x.z.claims.some(c => t.voor.includes(c) || t.tegen.includes(c)))?.a.id });
  for (const { a, z } of alle) {
    if (z.stand === 'deels') p.push({ soort: 'deels', titel: kaal(z.tekst), uitleg: z.toelichting || 'De keurder vond dat het citaat niet alles zegt wat de zin zegt.', artikel: a.id, zin: z.id });
    // Een zin over een jaar dat bij het verschijnen van het rapport nog moest komen, en dat nu voorbij is.
    const jaren = [...kaal(z.tekst).matchAll(/\b(?:19|20)\d\d\b/g)].map(m => Number(m[0])), uitgave = Math.max(0, ...z.claims.map(c => G.werk.get(w.claims[c]?.werk)?.jaar ?? 0));
    if (jaren.length && uitgave && jaren.every(j => j < nu) && jaren.some(j => j > uitgave)) p.push({ soort: 'verlopen', titel: kaal(z.tekst), uitleg: `Het rapport is uit ${uitgave} en keek vooruit naar ${jaren.filter(j => j > uitgave).join(' en ')}. Dat jaar is voorbij: kwam het uit?`, artikel: a.id, zin: z.id });
  }
  const nieuwer = new Map<string, { werk: string; a: string; zin: string; n: number }>();
  for (const { a, z } of alle) for (const c of z.claims) {
    const oud = G.werk.get(w.claims[c]?.werk), l = (oud?.versies ?? []).map(v => G.werk.get(v)!).filter(v => v && v.jaar > oud!.jaar).sort((x, y) => y.jaar - x.jaar)[0];
    if (l) { const x = nieuwer.get(oud!.id); if (x) x.n++; else nieuwer.set(oud!.id, { werk: l.id, a: a.id, zin: z.id, n: 1 }); }
  }
  for (const [oud, x] of nieuwer) p.push({ soort: 'nieuwer', titel: naam(oud), uitleg: `Er is een uitgave uit ${G.werk.get(x.werk)!.jaar}. ${x.n === 1 ? 'Eén citaat komt' : `${x.n} citaten komen`} nog uit de oude.`, artikel: x.a, zin: x.zin, werk: x.werk });
  for (const a of w.paginas) {
    const eigen = zinnenVan(a).filter(z => !z.eigen), cs = new Set(eigen.flatMap(z => z.claims)), groepen = new Set([...cs].map(c => w.claims[c]?.groep));
    if (cs.size && groepen.size === 1) p.push({ soort: 'een-bron', titel: a.titel, uitleg: `${eigen.length === 1 ? 'De enige zin met een bron steunt' : `Alle ${eigen.length} zinnen met een bron steunen`} op één onafhankelijke bron: ${[...groepen][0]}.`, artikel: a.id });
    if (w.paginas.length > 1 && !w.relaties.some(r => r.van === a.id || r.naar === a.id)) p.push({ soort: 'los', titel: a.titel, uitleg: 'Dit artikel heeft nog geen verband met een ander artikel.', artikel: a.id });
    // Wat zeggen de aangehaalde rapporten over dit onderwerp dat hier niet staat?
    const werken = new Set([...cs].map(c => w.claims[c]?.werk));
    const gemist = (await G.zoeker.zoekUitspraken(a.titel, { max: 200 })).treffers.map(t => t.uitspraak).filter(u => werken.has(u.werk) && u.pagina > 0 && u.soort !== 'aanname' && leesbaar(u.citaat) && !claims.some(c => raakt(c, { ...u, uitspraak: u.id })));
    for (const u of gemist.slice(0, 3)) p.push({ soort: 'gemist', titel: a.titel, uitleg: `${naam(u.werk)}, pagina ${u.pagina}`, artikel: a.id, citaat: { werk: u.werk, pagina: u.pagina, tekst: u.citaat, taal: u.taal, uitspraak: u.id, bron: naam(u.werk) } });
  }
  const start = async (onderwerp: string, begrip?: string) => {
    const l = (begrip ? G.zoeker.werkenMet(begrip) : (await G.zoeker.zoek({ q: onderwerp, volledig: true, perPagina: 12 })).treffers.map(t => t.werk.id)).map(id => G.werk.get(id)!).filter(x => x.volledig && x.tekstlaag !== false);
    return { onderwerp, werken: l.sort((x, y) => y.jaar - x.jaar).slice(0, 8).map(x => x.id) };
  };
  for (const g of w.gewenst) p.push({ soort: 'gewenst', titel: g.titel, uitleg: 'Een zin of verband verwijst ernaar, maar het artikel is er nog niet.', maak: await start(g.titel, G.d.begrippen.find(b => zelfde(b, g.titel))?.id) });
  const heeft = (b: Begrip) => [...w.paginas, ...w.gewenst].some(a => zelfde(b, a.titel));
  const kans = [];
  for (const b of G.d.begrippen.filter(b => !heeft(b) && !G.d.begrippen.some(x => x.ruimer === b.id))) { const m = await start(b.nl, b.id); if (m.werken.length >= 3) kans.push({ b, m }); }
  kans.sort((x, y) => y.m.werken.length - x.m.werken.length || x.b.nl.localeCompare(y.b.nl));
  for (const { b, m } of kans.slice(0, 8)) p.push({ soort: 'begrip', titel: b.nl, uitleg: `${m.werken.length === 8 ? 'Minstens 8' : m.werken.length} volledig gelezen rapporten gaan hierover.`, maak: m });
  return { punten: p, keuring: w.keuring, zinnen: alle.length, citaten: claims.length, bronnen: new Set(claims.map(c => c.werk)).size, onafhankelijk: new Set(claims.map(c => c.groep)).size };
}
