// Routes. Lezen onder /api/v1/…, schrijven alleen voor oordelen, eigen stellingen en de eigen bibliotheek.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlib, gzip } from 'node:zlib';
import { apa, bibtex, ris } from '../shared/citeer.ts';
import { MAX_REEKS, type Bewijs, type Stelling, type WerkKort } from '../shared/types.ts';
import { Assistent, type AssistentConfig, type VoerUit } from './assistent.ts';
import type { Auth, Gebruiker } from './auth.ts';
import { bronNt, leesBron, leesIri, leesModel } from './bron.ts';
import { leesTripels, naarJsonLd, naarTurtle } from '../shared/rdf-tekst.ts';
import { leesOpbouw } from '../shared/opbouw.ts';
import { binnen, rondom, tussen } from './samenhang.ts';
import { toetsVormen } from './vormen.ts';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { eerstAanmelden, type Grenzen } from './bezoeker.ts';
import { actorVelden, metLog, zetVelden } from './log.ts';
import type { Documenten } from './documenten.ts';
import type { Ingest } from './ingest.ts';
import type { Gegevens } from './gegevens.ts';
import { verwijzing } from './gereedschap.ts';
import type { Graaf } from './graaf.ts';
import { HttpError, keuze, onbekend, ongeldig, readJson, sendJson, sendProblem, sendText, tekstVeld, VEILIG } from './http.ts';
import { alsStelling, type Bibliotheken, type Logboek, type OordeelRegel } from './opslag.ts';
import { bewijsRdf, begripRdf, GRAAF, ID_VAN, corpusRdf, ketenRdf, opbouwRdf, stellingRdf, TENANT, termRdf, uitspraakRdf, veldRdf, werkRdf } from './rdf-map.ts';
import { begrippenIn, plat, tokens } from './tekst.ts';
import { buren, kortTerm, termCijfers, zoekTermen, type TermVraag } from './termen.ts';
import { werkenIn, type Ketenmaker } from './ketens.ts';
import type { Samenvatter } from './samenvatten.ts';
import type { Passages } from './passages.ts';
import type { Uitlezer } from './uitlezen.ts';
import type { Vertaler } from './vertaal.ts';
import type { WikiPoort } from './wiki.ts';
import type { Filters } from './zoek.ts';

export interface Deps { gegevens: Gegevens; graaf: Graaf; auth: Auth; logboek: Logboek; bieb: Bibliotheken; assistent: Assistent; uitlezer: Uitlezer; vertaler: Vertaler; samenvatter: Samenvatter; ketenmaker: Ketenmaker; documenten: Documenten; passages: Passages; /** Documenten van een berichtenbus; alleen als de beheerder die instelde. */ ingest?: Ingest; /** De ontologie en de SHACL-vormen, zoals ze in de repo staan. */ vocabulaire: { ontologie: string; vormen: string }; iss: string; grenzen: Grenzen; basis: string; /** Ook zonder het pad ervoor, bovenaan een eigen adres. */ bovenaan?: boolean; dist?: string; versie: string; /** Ontbreekt als er geen WIKI_URL is; de wiki staat dan uit. */ wiki?: WikiPoort }

const lijst = (u: URL, n: string): string[] | undefined => { const v = u.searchParams.getAll(n).flatMap(x => x.split(',')).map(x => x.trim()).filter(Boolean).slice(0, 20); return v.length ? v : undefined; };
const heel = (u: URL, n: string, min: number, max: number): number | undefined => {
  const v = u.searchParams.get(n);
  if (v === null || v === '') return undefined;
  if (!/^\d{1,5}$/.test(v)) throw ongeldig(`"${n}" moet een geheel getal zijn.`);
  return Math.min(Math.max(Number(v), min), max);
};

/** Zoveel seconden wacht de uitrol hooguit op de graaf en de passages. */
const STARTGEDULD = 150;
export const startklaar = (d: { graaf: { status: { staat: string } }; passages: { klaar: boolean; zoekKlaar?: boolean }; documenten: { waar: string } }, uptime: number): boolean => uptime > STARTGEDULD || (d.graaf.status.staat !== 'laden' && (d.passages.klaar || d.documenten.waar === 'uit') && (d.passages.zoekKlaar ?? true));

export function maakHandler(deps: Deps) {
  return metLog(async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      let pad = url.pathname;
      if (pad === '/healthz') return sendJson(res, { ok: true });
      if (pad === '/readyz') return sendJson(res, { ok: true, graaf: deps.graaf.status.staat });
      // Bij een uitrol neemt de nieuwe pod het pas over als ook de graaf en het zoeken op betekenis er zijn. Lukt een van beide niet, dan houdt dat de uitrol niet tegen.
      if (pad === '/startz') { const ok = startklaar(deps, process.uptime()) && (deps.gegevens.zoeker.zoekKlaar || process.uptime() > STARTGEDULD); return sendJson(res, { ok, graaf: deps.graaf.status.staat, passages: deps.passages.klaar, zoeken: deps.gegevens.zoeker.zoekKlaar && deps.passages.zoekKlaar }, ok ? 200 : 503); }
      if (deps.basis) {
        if (pad === deps.basis) { res.writeHead(308, { location: `${deps.basis}/${url.search}` }); res.end(); return; }
        if (pad.startsWith(`${deps.basis}/`)) pad = pad.slice(deps.basis.length);
        // Bij een antwoord zonder pagina eromheen, zoals een tekstbestand, zoekt de browser het pictogram bovenaan de host.
        else if (!deps.bovenaan && pad !== '/favicon.ico') throw onbekend();
      }
      // De gateway vraagt op dit ene adres altijd om aanmelden. Wie hier aankomt is dat dus, en gaat terug naar waar hij was.
      if (pad === '/aanmelden') { const t = url.searchParams.get('terug') ?? ''; res.writeHead(302, { ...VEILIG, location: `${deps.bovenaan ? '' : deps.basis}${/^\/(?![/\\])[^\s\\]*$/.test(t) ? t : '/'}`, 'cache-control': 'no-store' }); res.end(); return; }
      if (pad.startsWith('/api/')) {
        const g = deps.auth.lees(req);
        zetVelden(actorVelden(g.sub, !!g.gast));
        res.setHeader('x-robots-tag', 'noindex');
        if (g.gast) { res.setHeader('x-scholar-bezoeker', '1'); deps.grenzen.neem('verzoek', g.gast.adres); }
        if (/^\/api\/v1\/wiki(\/|$)/.test(pad)) {
          if (!deps.wiki) throw onbekend('De wiki staat hier niet aan.');
          if (g.gast) throw eerstAanmelden('De wiki lezen');
          if (req.method !== 'GET' && req.method !== 'HEAD') deps.auth.controleer(req, g);
          return await deps.wiki.route(req, res, decodeURI(pad).slice('/api/v1/wiki'.length), url);
        }
        if (/^\/api\/v1\/(assistent|gesprekken)(\/|$)/.test(pad)) {
          if (req.method !== 'GET' && req.method !== 'HEAD') deps.auth.controleer(req, g);
          return await deps.assistent.route(req, res, decodeURI(pad).slice('/api/v1'.length), url, g, () => readJson(req));
        }
        if (pad.startsWith('/api/v1/documenten/') && (req.method === 'GET' || req.method === 'HEAD')) return await deps.documenten.route(req, res, pad.slice('/api/v1'.length), url);
        if (req.method === 'GET' || req.method === 'HEAD') return await leesRoute(deps, decodeURI(pad), url, res, g);
        // SPARQL is een leesvraag die alleen vanwege de lengte met POST komt; hij krijgt wel dezelfde controle.
        deps.auth.controleer(req, g);
        return await schrijfRoute(deps, req.method ?? '', decodeURI(pad), await readJson(req, pad === '/api/v1/uitlezen' ? 2 * 1024 * 1024 : pad === '/api/v1/vertaal' ? 256 * 1024 : undefined), res, g);
      }
      // Onderdelen van het platform die alleen op de host zelf bestaan. Zonder dit antwoord kregen ze onze pagina terug.
      if (/^\/(session|logout|embed|shell)(\/|$)/.test(pad)) throw onbekend();
      if (deps.auth.mode === 'gateway' && !pad.startsWith('/assets/') && pad !== '/favicon.ico') deps.auth.lees(req);
      await statisch(deps.dist, pad, req, res);
    } catch (e) { sendProblem(res, e instanceof URIError ? ongeldig('Ongeldig adres.') : e); }
  }, deps.basis);
}

/** Oordelen van gebruikers als bewijs, zodat dezelfde weegregels gelden. */
function gebruikersBewijs(d: Deps, r: OordeelRegel, sub: string, naam = r.door.naam): Bewijs | undefined {
  if (r.houding === 'niet-relevant') return undefined;
  const u = r.bron, w = d.gegevens.werk.get(u.werk);
  if (!w) return undefined;
  return {
    id: r.id, werk: u.werk, pagina: u.pagina, citaat: u.citaat, houding: r.houding, kracht: r.kracht, groep: r.groep, jaar: w.jaar, taal: u.taal, uitspraak: r.uitspraak,
    door: naam, op: r.op, eigen: r.door.sub === sub, ...(r.toelichting ? { let_op: r.toelichting } : {}),
  };
}
/** Alle rapporten uit dezelfde reeks of hetzelfde rekenmodel tellen als één bron; zonder die kennis is het rapport zelf de groep. */
export function groepVan(d: Pick<Deps, 'gegevens'>, werk: string): string {
  const g = new Map<string, number>();
  for (const s of d.gegevens.d.stellingen.stellingen) for (const b of s.bewijs) if (b.werk === werk) g.set(b.groep, (g.get(b.groep) ?? 0) + 1);
  return [...g].sort((a, b) => b[1] - a[1])[0]?.[0] ?? d.gegevens.werk.get(werk)?.nummer ?? werk;
}
/** Wie niet is aangemeld, ziet de bijdragen van gebruikers wel, maar hun namen niet. */
const IEMAND = 'een gebruiker';
function stellingen(d: Deps, sub: string, gast = false): { redactie: Stelling[]; eigen: Stelling[]; oordelen: Record<string, Bewijs[]>; afgewezen: Record<string, string[]> } {
  const { oordelen, stellingen: eigen } = d.logboek.actief;
  const per: Record<string, Bewijs[]> = {}, afgewezen: Record<string, string[]> = {};
  for (const r of oordelen) {
    const b = gebruikersBewijs(d, r, sub, gast ? IEMAND : undefined);
    if (b) (per[r.stelling] ??= []).push(b);
    else if (r.door.sub === sub) (afgewezen[r.stelling] ??= []).push(r.uitspraak);
  }
  return { redactie: d.gegevens.d.stellingen.stellingen, eigen: eigen.map(s => ({ ...alsStelling(s, per[s.id] ?? [], sub), ...(gast ? { door: IEMAND } : {}) })), oordelen: per, afgewezen };
}
/** De assistent ziet dezelfde stellingen als de gebruiker, maar geen namen van anderen. */
export function maakAssistent(d: Omit<Deps, 'assistent'>, map: string, config: AssistentConfig, voerUit?: VoerUit): Assistent {
  const deps = d as Deps;
  return new Assistent({
    config, gegevens: d.gegevens, graaf: d.graaf, passages: d.passages, map, voerUit, wiki: d.wiki, grenzen: d.grenzen, kern: id => d.samenvatter.punten(id), groep: w => groepVan(deps, w), keten: (...a) => d.ketenmaker.geef(...a), bieb: sub => d.bieb.lees(sub),
    stellingen: sub => { const s = stellingen(deps, sub); return [...s.redactie, ...s.eigen]; },
    neemOver: async (c, g) => {
      const door = { sub: g.sub, naam: g.naam }, s = d.logboek.stelling({ tekst: c.tekst, begrippen: begrippenIn(d.gegevens.d.begrippen, c.tekst), door });
      for (const b of c.bewijs) d.logboek.oordeel({ stelling: s.id, uitspraak: b.uitspraak, houding: b.houding, kracht: b.kracht, groep: b.groep, bron: { werk: b.werk, pagina: b.pagina, citaat: b.citaat, taal: b.taal }, door, toelichting: `Voorstel van de assistent, door mij overgenomen.${b.let_op ? ` ${b.let_op}` : ''}`.slice(0, 500) });
      await kopieerNaarGraaf(d);
      return s.id;
    },
    namen: () => { const { oordelen, stellingen: eigen } = d.logboek.actief; return [...oordelen, ...eigen].map(r => r.door.naam); },
  });
}
/** De graafkopie van alles wat gebruikers invoerden. Iedereen kan die bevragen, dus zonder naam en met een schuilnaam als adres. */
export function oordelenRdf(d: Pick<Deps, 'logboek' | 'gegevens'>): string {
  const { oordelen, stellingen: eigen } = d.logboek.actief;
  let r = '';
  for (const s of eigen) r += stellingRdf({ ...alsStelling(s, [], ''), bewijs: [] }, TENANT, wieRdf(s.door.sub));
  for (const o of oordelen) {
    const b = gebruikersBewijs(d as Deps, o, '');
    if (b) r += bewijsRdf(b, ID_VAN.stelling(o.stelling, d.gegevens.stelling.has(o.stelling) ? '_' : TENANT), wieRdf(o.door.sub), TENANT);
  }
  return r;
}

const wieRdf = (sub: string) => ({ iri: ID_VAN.gebruiker(sub), naam: 'Gebruiker van Scholar' });

/** Alle openbare feiten in één bestand. Het wordt één keer gemaakt en daarna uit het geheugen gegeven. */
let graafBestand: Promise<Buffer> | undefined;
async function stuurGraaf(d: Deps, res: ServerResponse): Promise<void> {
  graafBestand ??= (async () => { const z = createGzip({ level: 6 }), uit: Buffer[] = []; z.on('data', (b: Buffer) => uit.push(b)); const af = finished(z); for (const blok of corpusRdf(d.gegevens.d, d.gegevens.u, d.gegevens.opbouw)) { if (!z.write(blok)) await once(z, 'drain'); await new Promise(k => setImmediate(k)); } z.end(); await af; return Buffer.concat(uit); })();
  graafBestand.catch(() => { graafBestand = undefined; });
  const b = await graafBestand;
  res.writeHead(200, { ...VEILIG, 'content-type': 'application/gzip', 'content-length': String(b.length), 'content-disposition': 'attachment; filename="scholar-graaf.nt.gz"', 'cache-control': 'public, max-age=3600' }); res.end(b);
}
/** De hoofdstukken van een document dat na deze versie is omgezet, staan nog niet in de dataset. Dan leest de server ze zelf uit de DocLang. */
async function leesDelen(d: Deps, id: string): Promise<void> {
  const x = d.documenten.per.get(id);
  if (d.gegevens.opbouw[id] || !x?.doclang) return;
  try { d.gegevens.opbouw[id] = leesOpbouw((await d.documenten.bestand({ naam: `${id}.dclg.xml`, ...x.doclang })).toString('utf8')); } catch (e) { console.error('opbouw niet gelezen:', e); }
}
/** Dezelfde feiten als N-Triples, Turtle of JSON-LD. */
function stuurRdf(res: ServerResponse, nt: string, vorm: string, naam: string, download = false): void {
  const v = ({ nt: ['application/n-triples', 'nt', () => nt], ttl: ['text/turtle', 'ttl', () => naarTurtle(leesTripels(nt))], jsonld: ['application/ld+json', 'jsonld', () => naarJsonLd(leesTripels(nt)).tekst] } as const)[vorm as 'nt'];
  if (!v) throw ongeldig('Kies nt, ttl of jsonld.');
  return sendText(res, v[2](), v[0], { 'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${naam.replace(/[^\w.-]+/g, '-').slice(0, 80)}.${v[1]}"` });
}

const TEKST: Record<string, { maak: (w: Parameters<typeof apa>[0]) => string; type: string; ext: string }> = {
  apa: { maak: apa, type: 'text/plain', ext: 'txt' }, bibtex: { maak: bibtex, type: 'application/x-bibtex', ext: 'bib' }, ris: { maak: ris, type: 'application/x-research-info-systems', ext: 'ris' },
};

async function leesRoute(d: Deps, pad: string, url: URL, res: ServerResponse, g: Gebruiker): Promise<void> {
  const { gegevens: G } = d, r = pad.replace(/^\/api\/v1/, ''), q = (url.searchParams.get('q') ?? '').slice(0, 400);
  const deel = r.split('/').filter(Boolean).map(decodeURIComponent);
  const filters = (): Filters => ({ gebied: lijst(url, 'gebied'), instituut: lijst(url, 'instituut'), soort: lijst(url, 'soort'), taal: lijst(url, 'taal'), begrip: lijst(url, 'begrip'), van: heel(url, 'van', 1900, 2100), tot: heel(url, 'tot', 1900, 2100), volledig: url.searchParams.get('volledig') === '1' });

  // Alleen hier krijgt een bezoeker zijn cookie, en bij elk bezoek opnieuw, zodat de bewaartijd vanaf nu loopt.
  if (r === '/sessie') return sendJson(res, { ...d.auth.sessie(g), vertalen: d.vertaler.beschikbaar, samenvatten: d.samenvatter.beschikbaar, wiki: !!d.wiki }, 200, g.gast ? { 'set-cookie': g.gast.cookie } : {});
  if (r === '/zoeken') { const z = await G.zoeker.zoek({ q, ...filters(), sorteer: url.searchParams.get('sorteer') === 'datum' ? 'datum' : 'relevantie', pagina: heel(url, 'pagina', 1, 500), perPagina: heel(url, 'per', 1, 100), uitbreiden: url.searchParams.get('uitbreiden') !== '0' }); return sendJson(res, { ...z, treffers: z.treffers.map(t => ({ ...t, lexicon: G.lexicon(t.werk.id) })) }); }
  if (r === '/uitspraken') return sendJson(res, await G.zoeker.zoekUitspraken(q, { soort: lijst(url, 'soort'), instituut: lijst(url, 'instituut'), max: heel(url, 'max', 1, 100) }));
  if (deel[0] === 'uitspraken' && deel[1]) { const u = G.uitspraak.get(deel[1]); if (!u) throw onbekend('Deze uitspraak bestaat niet.'); return sendJson(res, u); }
  if (r === '/verwijzingen') { const s = stellingen(d, g.sub, !!g.gast), alle = [...s.redactie, ...s.eigen]; return sendJson(res, (url.searchParams.get('s') ?? '').split(',').slice(0, 300).flatMap(x => verwijzing(G, alle, x) ?? [])); }
  if (r === '/suggesties') {
    const p = plat(q).trim();
    if (p.length < 2) return sendJson(res, []);
    const begin = (s: string) => plat(s).startsWith(p) || plat(s).includes(` ${p}`);
    return sendJson(res, [
      ...G.d.begrippen.filter(b => [b.nl, b.en, ...b.ook].some(begin)).slice(0, 4).map(b => ({ soort: 'begrip', id: b.id, tekst: b.nl, extra: b.en })),
      ...zoekTermen(G, { q, per: 12 }).termen.filter(t => !t.begrip && [t.nl, t.en ?? '', t.afkorting ?? ''].some(begin)).slice(0, 5).map(t => ({ soort: 'term', id: t.id, tekst: t.nl, extra: t.afkorting ?? t.en })),
      ...[...G.auteur.values()].filter(a => a.sleutel.startsWith(p) && a.werken.length > 1).sort((a, b) => b.werken.length - a.werken.length).slice(0, 3).map(a => ({ soort: 'auteur', id: a.sleutel, tekst: a.naam, extra: `${a.werken.length} publicaties` })),
    ]);
  }
  if (r === '/bron') {
    const adres = leesIri(url.searchParams.get('iri')), a = await leesBron(d.graaf, adres), vorm = url.searchParams.get('vorm');
    if (!a.uit.length && !a.in.length && !a.genoemd.length) throw onbekend('De graaf van Scholar weet niets over dit adres.');
    return vorm ? stuurRdf(res, bronNt(a), vorm, adres.split('/').filter(Boolean).slice(-2).join('-')) : sendJson(res, a);
  }
  if (r === '/ontologie.ttl' || r === '/vormen.ttl') return sendText(res, d.vocabulaire[r === '/ontologie.ttl' ? 'ontologie' : 'vormen'], 'text/turtle', { 'content-disposition': `attachment; filename="scholar-${r.slice(1)}"` });
  if (r === '/vormen') return sendJson(res, await (d.graaf.vormen ??= toetsVormen(d.graaf, d.vocabulaire.vormen).catch(e => { d.graaf.vormen = undefined; throw e; })));
  if (r === '/graaf.nt.gz') return await stuurGraaf(d, res);
  if (r === '/model') return sendJson(res, await (d.graaf.model ??= leesModel(d.graaf).catch(e => { d.graaf.model = undefined; throw e; })));
  if (r === '/samenhang') {
    // Zonder vraag: alle stellingen, met de publicaties die ze steunen of weerspreken.
    if (!q.trim()) { const l = [...G.inStelling.keys()]; return sendJson(res, { ...tussen(G, l, l.length, true), totaal: l.length }); }
    const z = await G.zoeker.zoek({ q, ...filters(), sorteer: 'relevantie', perPagina: Math.min(heel(url, 'per', 5, 40) ?? 18, 40), uitbreiden: true });
    return sendJson(res, { ...tussen(G, z.treffers.map(t => t.werk.id), z.totaal), totaal: z.totaal });
  }
  if (deel[0] === 'werken' && deel[1]) {
    const w = G.werk.get(deel[1]);
    if (!w) throw onbekend('Deze publicatie staat niet in Scholar.');
    if (deel[2] === 'verwijzing') {
      const f = TEKST[url.searchParams.get('vorm') ?? 'apa'];
      if (!f) throw ongeldig('Kies apa, bibtex of ris.');
      return sendText(res, f.maak(w), f.type, { 'content-disposition': `attachment; filename="${w.id}.${f.ext}"` });
    }
    if (deel[2] === 'rdf') {
      const uitspraken = G.uitsprakenVan.get(w.id) ?? [];
      return stuurRdf(res, werkRdf(w) + opbouwRdf(w.id, G.opbouw[w.id] ?? [], uitspraken.map(u => ({ iri: ID_VAN.uitspraak(u.id), pagina: u.pagina }))) + uitspraken.map(u => uitspraakRdf(u, 'machine')).join('') + (G.gelezen.get(w.id)?.velden ?? []).map(v => veldRdf(w.id, v)).join(''), url.searchParams.get('vorm') ?? 'nt', w.id, url.searchParams.get('download') === '1');
    }
    if (deel[2] === 'samenhang') await leesDelen(d, w.id);
    if (deel[2] === 'samenhang') return sendJson(res, url.searchParams.get('laag') === 'binnen' ? binnen(G, w.id, url.searchParams.get('ruim') === '1') : await rondom(G, w.id, url.searchParams.get('ruim') === '1' ? 40 : 14));
    if (deel.length > 2) throw onbekend();
    const gelezen = G.gelezen.get(w.id);
    await leesDelen(d, w.id);
    return sendJson(res, {
      hoofdstukken: G.opbouw[w.id] ?? [],
      uitgelezen: gelezen ? { velden: gelezen.velden, ...(gelezen.bron ? { bron: gelezen.bron } : {}), termen: gelezen.termen, letterlijk: (G.termenVan.get(w.id) ?? []).filter(t => t.in.some(v => v.werk === w.id && v.bepaling)).length, lexicon: G.u.lexicon, model: G.u.model } : null, samengevat: d.samenvatter.bestaand([w.id]) ?? null,
      werk: w, kort: G.kort(w.id), verwijzing: { apa: apa(w), bibtex: bibtex(w), ris: ris(w) }, iri: ID_VAN.werk(w.id),
      uitspraken: G.uitsprakenVan.get(w.id) ?? [], begrippen: (w.begrippen ?? []).map(b => ({ id: b, nl: G.begrip.get(b)!.nl, en: G.begrip.get(b)!.en })),
      versies: G.versies(w.id).map(id => G.kort(id)), verwijst: (w.verwijst ?? []).map(id => G.kort(id)), geciteerdDoor: (G.geciteerdDoor.get(w.id) ?? []).map(id => G.kort(id)),
      verwant: (await G.zoeker.verwant(w.id)).map(id => G.kort(id)), stellingen: [...(G.inStelling.get(w.id) ?? [])].map(id => ({ id, tekst: G.stelling.get(id)!.tekst, bewijs: G.stelling.get(id)!.bewijs.filter(b => b.werk === w.id) })),
    });
  }
  if (r === '/stellingen') {
    const s = stellingen(d, g.sub, !!g.gast);
    const nodig = new Set([...s.redactie, ...s.eigen].flatMap(x => x.bewijs.map(b => b.werk)).concat(Object.values(s.oordelen).flat().map(b => b.werk)));
    return sendJson(res, { toelichting: G.d.stellingen.toelichting, ...s, werken: Object.fromEntries([...nodig].map(id => [id, G.kort(id)])) });
  }
  if (deel[0] === 'stellingen' && deel[1]) {
    const s = stellingen(d, g.sub, !!g.gast), x = [...s.redactie, ...s.eigen].find(y => y.id === deel[1]);
    if (!x) throw onbekend('Deze stelling bestaat niet (meer).');
    const eigenStelling = x.thema === 'eigen';
    if (deel[2] === 'rdf') return sendText(res, stellingRdf(x, eigenStelling ? TENANT : '_', eigenStelling ? wieRdf(d.logboek.actief.stellingen.find(y => y.id === x.id)?.door.sub ?? '') : undefined), 'application/n-triples');
    const oordelen = eigenStelling ? [] : s.oordelen[x.id] ?? [], beoordeeld = new Set([...x.bewijs, ...oordelen].map(b => b.uitspraak).concat(s.afgewezen[x.id] ?? []));
    const werken = Object.fromEntries([...new Set([...x.bewijs, ...oordelen].map(b => b.werk))].map(id => [id, { ...G.kort(id), bronWerk: G.werk.get(id) }]));
    const kandidaten = (await G.zoeker.zoekUitspraken(x.tekst, { max: 40 })).treffers.filter(t => !beoordeeld.has(t.uitspraak.id)).slice(0, 12);
    return sendJson(res, {
      stelling: x, oordelen, werken, kandidaten, afgewezen: s.afgewezen[x.id]?.length ?? 0, iri: ID_VAN.stelling(x.id, eigenStelling ? TENANT : '_'),
      ketens: G.d.ketens.ketens.filter(k => [...k.hypothesen, ...k.aannames].some(h => h.stelling === x.id)).map(k => ({ id: k.id, titel: k.titel })),
      begrippen: x.begrippen.map(b => ({ id: b, nl: G.begrip.get(b)!.nl })),
    });
  }
  if (r === '/ketens') {
    const ids = new Set(G.d.ketens.ketens.flatMap(k => [...k.hypothesen, ...k.aannames].flatMap(h => [h.stelling, ...(h.bewijs ?? []).map(() => undefined)]).filter((x): x is string => !!x)));
    const bew = G.d.ketens.ketens.flatMap(k => [...k.hypothesen, ...k.aannames].flatMap(h => (h.bewijs ?? []).map(b => b.werk)).concat(k.indicatoren.flatMap(i => i.waarden.map(w => w.werk))));
    const st = [...ids].map(id => G.stelling.get(id)!);
    return sendJson(res, { ...G.d.ketens, klaar: d.ketenmaker.klaar, stellingen: st, werken: Object.fromEntries([...new Set([...bew, ...st.flatMap(s => s.bewijs.map(b => b.werk))])].map(id => [id, G.kort(id)])) });
  }
  // Alleen een keten die er al is. Maken gaat met een POST.
  if (r === '/effectketen/rdf') {
    const x = d.ketenmaker.bestaand((url.searchParams.get('werken') ?? '').split(',').filter(Boolean).slice(0, MAX_REEKS), (url.searchParams.get('let') ?? '').trim().slice(0, 200));
    if (!x?.keten) throw onbekend('Deze effectketen is niet meer op de server. Maak hem opnieuw.');
    return stuurRdf(res, ketenRdf(x.keten, x.model) + [...werkenIn(x.keten)].map(id => werkRdf(G.werk.get(id)!)).join(''), url.searchParams.get('vorm') ?? 'nt', `effectketen-${x.keten.titel}`, url.searchParams.has('download'));
  }
  if (deel[0] === 'ketens' && deel[1] && deel[2] === 'rdf') { const k = G.d.ketens.ketens.find(x => x.id === deel[1]); if (!k) throw onbekend(); return sendText(res, ketenRdf(k), 'application/n-triples'); }
  if (r === '/begrippen') return sendJson(res, G.d.begrippen.map(b => ({ ...b, aantal: G.zoeker.werkenMet(b.id).length })));
  if (deel[0] === 'begrippen' && deel[1]) {
    const b = G.begrip.get(deel[1]);
    if (!b) throw onbekend('Dit begrip bestaat niet.');
    if (deel[2] === 'rdf') return sendText(res, begripRdf(b), 'application/n-triples');
    const ids = G.zoeker.werkenMet(b.id), jaren = new Map<number, number>();
    for (const id of ids) { const j = G.werk.get(id)!.jaar; jaren.set(j, (jaren.get(j) ?? 0) + 1); }
    const kort = (id: string) => ({ id, nl: G.begrip.get(id)!.nl });
    return sendJson(res, {
      begrip: b, iri: ID_VAN.begrip(b.id), aantal: ids.length, ruimer: b.ruimer ? kort(b.ruimer) : null, smaller: G.d.begrippen.filter(x => x.ruimer === b.id).map(x => kort(x.id)), verwant: b.verwant.map(kort),
      jaren: [...jaren].map(([jaar, aantal]) => ({ jaar, aantal })).sort((x, y) => x.jaar - y.jaar),
      perInstituut: [...new Set(['TNO', 'MARIN', 'NLR', ...ids.map(id => G.werk.get(id)!.instituut)])].map(i => ({ instituut: i, aantal: ids.filter(id => G.werk.get(id)!.instituut === i).length })),
      termen: G.u.termen.filter(t => t.begrip === b.id).map(t => kortTerm(t)), nieuwste: ids.map(id => G.werk.get(id)!).sort((x, y) => (x.datum < y.datum ? 1 : -1)).slice(0, 10).map(w => G.kort(w.id)), stellingen: G.d.stellingen.stellingen.filter(s => s.begrippen.includes(b.id)).map(s => ({ id: s.id, tekst: s.tekst })),
    });
  }
  if (r === '/termen') {
    const alleen = url.searchParams.get('alleen'), letter = url.searchParams.get('letter') ?? '';
    const z = zoekTermen(G, { q, alles: url.searchParams.get('alles') === '1', werk: url.searchParams.get('werk') || undefined, letter: /^[A-Z#]$/.test(letter) ? letter : undefined, alleen: alleen === 'letterlijk' || alleen === 'meer' || alleen === 'afkorting' ? alleen : undefined, volgorde: url.searchParams.get('volgorde') === 'rapporten' ? 'rapporten' : 'naam', pagina: heel(url, 'pagina', 1, 500), per: heel(url, 'per', 1, 200) } satisfies TermVraag);
    return sendJson(res, { cijfers: termCijfers(G), ...z, werken: Object.fromEntries([...new Set(z.termen.map(t => t.werk))].map(id => [id, G.kort(id)])) });
  }
  if (deel[0] === 'termen' && deel[1]) {
    const t = G.term.get(deel[1]);
    if (!t) throw onbekend('Dit begrip staat niet in de gelezen rapporten.');
    if (deel[2] === 'rdf') return sendText(res, termRdf(t, G.u), 'application/n-triples');
    const b = t.begrip ? G.begrip.get(t.begrip) : undefined;
    return sendJson(res, {
      term: t, kort: kortTerm(t), iri: ID_VAN.term(t.id), lexicon: G.u.lexicon, model: G.u.model, werken: Object.fromEntries(t.in.map(v => [v.werk, G.kort(v.werk)])), begrip: b ? { id: b.id, nl: b.nl, en: b.en, aantal: G.zoeker.werkenMet(b.id).length } : null,
      buren: buren(G, t), elders: (await G.zoeker.zoek({ q: `"${t.nl}"`, perPagina: 6, uitbreiden: false })).treffers.map(x => x.werk).filter(w => !t.in.some(v => v.werk === w.id)).slice(0, 5),
    });
  }
  if (r === '/metadata') return sendJson(res, { cijfers: termCijfers(G), werken: G.u.werken.map(w => ({ werk: G.kort(w.id), leesbaar: G.werk.get(w.id)!.tekstlaag !== false, termen: w.termen, velden: w.velden.map(({ fragment: _f, ...v }) => v) })) });
  if (deel[0] === 'uitlezen' && g.gast) throw eerstAanmelden('Een eigen document laten uitlezen');
  if (r === '/uitlezen') return sendJson(res, d.uitlezer.status({ iss: d.iss, sub: g.sub }));
  if (deel[0] === 'uitlezen' && deel[1] && deel.length === 2) {
    const x = d.uitlezer.lees({ iss: d.iss, sub: g.sub }, deel[1]), bekend = x.termen.flatMap(t => { const k = t.bekend ? G.term.get(t.bekend) : undefined; return k ? [[k.id, kortTerm(k)] as const] : []; });
    return sendJson(res, { document: x, bekend: Object.fromEntries(bekend) });
  }
  if (deel[0] === 'auteurs' && deel[1]) {
    const a = G.auteur.get(plat(deel[1]));
    if (!a) throw onbekend('Deze naam komt niet voor.');
    const w = a.werken.map(id => G.werk.get(id)!).sort((x, y) => (x.datum < y.datum ? 1 : -1));
    const tel = <T extends string | number>(l: T[]) => [...l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>())];
    return sendJson(res, {
      naam: a.naam, aantal: w.length, jaren: tel(w.map(x => x.jaar)).map(([jaar, aantal]) => ({ jaar, aantal })).sort((x, y) => x.jaar - y.jaar),
      samen: tel(w.flatMap(x => (x.auteurs ?? []).filter(n => plat(n) !== a.sleutel))).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([naam, aantal]) => ({ naam, aantal })),
      begrippen: tel(w.flatMap(x => x.begrippen ?? [])).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([id, aantal]) => ({ id, naam: G.begrip.get(id)!.nl, aantal })), instituten: tel(w.map(x => x.instituut)).map(([naam, aantal]) => ({ naam, aantal })), werken: w.map(x => G.kort(x.id)),
    });
  }
  if (r === '/herkomst') return sendJson(res, { ...G.d.herkomst, uitgelezen: termCijfers(G), documenten: d.documenten.per.size, versie: G.d.versie, image: d.versie, graaf: d.graaf.status, ...(d.ingest ? { ingest: d.ingest.status } : {}), vergeleken: G.d.werken.filter(w => w.vergelijking).map(w => ({ ...G.kort(w.id), vergelijking: w.vergelijking })) });
  if (r === '/bibliotheek') {
    const b = d.bieb.lees(g.sub);
    return sendJson(res, { ...b, samenvattingen: b.samenvattingen.map(s => ({ id: s.id, naam: s.naam, op: s.op, aantal: s.samenvatting.werken.length })), werken: korteWerken(G, b.items.map(i => i.werk)) });
  }
  if (deel[0] === 'samenvattingen' && deel[1]) {
    const s = d.bieb.lees(g.sub).samenvattingen.find(x => x.id === deel[1]);
    if (!s) throw onbekend('Deze samenvatting staat niet in uw bibliotheek.');
    return sendJson(res, { ...s, werken: korteWerken(G, s.samenvatting.werken) });
  }
  if (r === '/werken') return sendJson(res, korteWerken(G, (url.searchParams.get('id') ?? '').split(',').slice(0, MAX_REEKS)));
  if (r === '/bibliotheek/export') {
    const f = TEKST[url.searchParams.get('vorm') ?? 'bibtex'];
    if (!f) throw ongeldig('Kies apa, bibtex of ris.');
    return sendText(res, d.bieb.lees(g.sub).items.map(i => G.werk.get(i.werk)).filter(w => !!w).map(w => f.maak(w!)).join(f.ext === 'ris' ? '' : '\n\n'), f.type, { 'content-disposition': `attachment; filename="scholar-bibliotheek.${f.ext}"` });
  }
  throw onbekend('Deze route bestaat niet.');
}

const korteWerken = (G: Gegevens, ids: readonly string[]): Record<string, WerkKort> => Object.fromEntries(ids.filter(id => G.werk.has(id)).map(id => [id, G.kort(id)]));
/** Het logboek is de vastlegging; de graaf is een kopie. Lukt de kopie niet, dan staat het oordeel toch vast. */
async function kopieerNaarGraaf(d: Pick<Deps, 'logboek' | 'gegevens' | 'graaf'>): Promise<boolean> {
  if (d.graaf.status.staat !== 'gereed') return false;
  try { await d.graaf.schrijf('PUT', GRAAF.oordelen, oordelenRdf(d)); return true; } catch (e) { console.error('oordelen niet naar de graaf gekopieerd:', e instanceof Error ? e.message : e); return false; }
}
/** Vragen van bezoekers aan de graaf die nu lopen. Een zware vraag mag de graaf niet voor iedereen vastzetten. */
let gastVragen = 0;
async function schrijfRoute(d: Deps, methode: string, pad: string, b: Record<string, unknown>, res: ServerResponse, g: Gebruiker): Promise<void> {
  const { gegevens: G } = d, r = pad.replace(/^\/api\/v1/, ''), wie = { sub: g.sub, naam: g.naam };
  const naarGraaf = () => kopieerNaarGraaf(d);
  if (methode !== 'POST') throw new HttpError(405, 'ongeldig', 'Gebruik POST.');
  if (r === '/sparql') {
    const vraag = tekstVeldRuw(b, 'vraag', 8000);
    if (!g.gast) return sendJson(res, await d.graaf.sparql(vraag));
    if (gastVragen >= 2) throw new HttpError(429, 'vol', 'Er lopen nu meer vragen aan de graaf. Probeer het zo opnieuw.');
    d.grenzen.neem('sparql', g.gast.adres); gastVragen++;
    try { return sendJson(res, await d.graaf.sparql(vraag)); } finally { gastVragen--; }
  }
  if (g.gast && /^\/(oordelen|stellingen|uitlezen|intrekkingen)(\/|$)/.test(r)) throw eerstAanmelden(r.startsWith('/uitlezen') ? 'Een eigen document laten uitlezen' : 'Een stelling of oordeel toevoegen');
  if (r === '/oordelen') {
    const stelling = tekstVeld(b, 'stelling', { min: 1, max: 80 }), u = G.uitspraak.get(tekstVeld(b, 'uitspraak', { min: 1, max: 40 }));
    if (!G.stelling.has(stelling) && !d.logboek.actief.stellingen.some(s => s.id === stelling)) throw onbekend('Deze stelling bestaat niet (meer).');
    if (!u) throw onbekend('Deze uitspraak bestaat niet.');
    const o = d.logboek.oordeel({ stelling, uitspraak: u.id, houding: keuze(b, 'houding', ['steunt', 'weerspreekt', 'niet-relevant'] as const), kracht: keuze(b, 'kracht', ['weak', 'moderate', 'strong'] as const), toelichting: tekstVeld(b, 'toelichting', { max: 500 }), groep: groepVan(d, u.werk), bron: { werk: u.werk, pagina: u.pagina, citaat: u.citaat, taal: u.taal }, door: wie });
    return sendJson(res, { id: o.id, inGraaf: await naarGraaf() }, 201);
  }
  if (r === '/stellingen') {
    const t = tekstVeld(b, 'tekst', { min: 15, max: 240 });
    if (tokens(t).length < 3) throw ongeldig('Schrijf een hele zin die waar of onwaar kan zijn.');
    const s = d.logboek.stelling({ tekst: t, begrippen: begrippenIn(G.d.begrippen, t), door: wie });
    return sendJson(res, { id: s.id, inGraaf: await naarGraaf() }, 201);
  }
  if (r === '/vertaal') return sendJson(res, { vertalingen: await d.vertaler.vertaal(g.sub, keuze(b, 'naar', ['nl', 'en'] as const), b.teksten, g.gast && (n => d.grenzen.neem('vertaal', g.gast!.adres, n))) });
  if (r === '/samenvatting') return sendJson(res, d.samenvatter.vraag(g.sub, b.werken, tekstVeld(b, 'let', { max: 200 }), b.opnieuw === true && !g.gast, g.gast && (n => d.grenzen.neem('samenvat', g.gast!.adres, n))));
  if (r === '/effectketen') {
    const x = d.ketenmaker.vraag(g.sub, b.werken, tekstVeld(b, 'let', { max: 200 }), b.opnieuw === true && !g.gast, g.gast && (n => d.grenzen.neem('samenvat', g.gast!.adres, n)));
    return sendJson(res, x.staat === 'klaar' ? { staat: 'klaar', gemaakt: x.klaar, werken: korteWerken(G, x.klaar.werken) } : x);
  }
  if (r === '/uitlezen') return sendJson(res, d.uitlezer.start({ iss: d.iss, sub: g.sub }, tekstVeld(b, 'naam', { min: 1, max: 160 }), b.paginas, b.totaal), 202);
  const doc = /^\/uitlezen\/([^/]+)$/.exec(r);
  if (doc) {
    const p = { iss: d.iss, sub: g.sub }, actie = keuze(b, 'actie', ['veld', 'verwijder'] as const);
    if (actie === 'verwijder') { d.uitlezer.verwijder(p, doc[1]); return sendJson(res, { ok: true }); }
    return sendJson(res, d.uitlezer.veld(p, doc[1], tekstVeld(b, 'veld', { min: 1, max: 80 }), typeof b.waarde === 'string' ? tekstVeld(b, 'waarde', { min: 1, max: 1200 }) : undefined, b.bevestigd === true));
  }
  if (r === '/intrekkingen') { d.logboek.intrekken(tekstVeld(b, 'doel', { min: 1, max: 60 }), wie); return sendJson(res, { ok: true, inGraaf: await naarGraaf() }, 201); }
  if (r === '/bibliotheek') {
    const actie = keuze(b, 'actie', ['bewaar', 'verwijder', 'bewaar-zoekopdracht', 'verwijder-zoekopdracht', 'bewaar-samenvatting', 'verwijder-samenvatting'] as const);
    const labels = Array.isArray(b.labels) ? [...new Set(b.labels.filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 10) : [];
    const uit = d.bieb.wijzig(g.sub, x => {
      if (actie === 'bewaar') {
        const id = tekstVeld(b, 'werk', { min: 1, max: 160 });
        if (!G.werk.has(id)) throw onbekend('Deze publicatie staat niet in Scholar.');
        const oud = x.items.find(i => i.werk === id);
        x.items = [{ werk: id, labels, notitie: tekstVeld(b, 'notitie', { max: 2000 }), op: oud?.op ?? new Date().toISOString() }, ...x.items.filter(i => i.werk !== id)];
      } else if (actie === 'verwijder') x.items = x.items.filter(i => i.werk !== b.werk);
      else if (actie === 'bewaar-zoekopdracht') {
        const vraag = tekstVeld(b, 'vraag', { min: 1, max: 1000 });
        x.zoekopdrachten = [{ id: randomUUID(), naam: tekstVeld(b, 'naam', { min: 1, max: 120 }), vraag, op: new Date().toISOString() }, ...x.zoekopdrachten.filter(z => z.vraag !== vraag)];
      } else if (actie === 'verwijder-zoekopdracht') x.zoekopdrachten = x.zoekopdrachten.filter(z => z.id !== b.id);
      else if (actie === 'bewaar-samenvatting') {
        // De tekst komt van de server zelf, niet uit de browser: wat hier staat is echt zo gemaakt.
        const s = Array.isArray(b.werken) ? d.samenvatter.bestaand(b.werken.filter((w): w is string => typeof w === 'string'), tekstVeld(b, 'let', { max: 200 })) : undefined;
        if (!s) throw new HttpError(409, 'ongeldig', 'Deze samenvatting is niet meer op de server. Maak hem opnieuw en bewaar hem dan.');
        x.samenvattingen = [{ id: randomUUID(), naam: tekstVeld(b, 'naam', { min: 1, max: 160 }), op: new Date().toISOString(), samenvatting: s }, ...x.samenvattingen];
      } else x.samenvattingen = x.samenvattingen.filter(s => s.id !== b.id);
    });
    return sendJson(res, { ...uit, samenvattingen: uit.samenvattingen.map(s => ({ id: s.id, naam: s.naam, op: s.op, aantal: s.samenvatting.werken.length })) });
  }
  throw onbekend('Deze route bestaat niet.');
}
function tekstVeldRuw(b: Record<string, unknown>, n: string, max: number): string {
  const v = b[n];
  if (typeof v !== 'string' || !v.trim()) throw ongeldig(`Het veld "${n}" ontbreekt.`);
  if (v.length > max) throw ongeldig(`Het veld "${n}" is te lang.`);
  return v;
}

// ---- De SPA. Patroon van indentia/ils server/app.ts: één keer comprimeren, assets met hash een jaar in de cache.
const brotli = promisify(brotliCompress), gz = promisify(gzip);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xsd': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const cache = new Map<string, Promise<{ br: Buffer; gzip: Buffer }>>();
// De DocLang Viewer controleert een document met libxml2, dat is WebAssembly in een worker; `wasm-unsafe-eval` staat alleen WebAssembly toe, geen eval.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";

/** De DocLang Viewer heeft één vast script in zijn pagina; alleen precies dat script mag lopen. */
const cspMet = (html: Buffer) => CSP.replace("'wasm-unsafe-eval'", `'wasm-unsafe-eval' ${[...html.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`).join(' ')}`);

async function statisch(dist: string | undefined, pad: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw onbekend();
  if (!dist) throw onbekend('Er is geen gebouwde voorkant; gebruik `pnpm dev`.');
  let f = resolve(dist, `.${decodeURIComponent(pad)}`);
  if (f !== dist && !f.startsWith(dist + sep)) throw onbekend();
  if (!(await stat(f).then(s => s.isFile()).catch(() => false))) {
    // De pagina zelf is alleen het antwoord op een adres van een pagina, niet op een bestand dat er niet is.
    if (pad.startsWith('/assets/') || /\.(?:ico|png|svg|js|mjs|css|json|map|wasm|woff2?|ttf|webmanifest)$/.test(pad)) throw onbekend('Dit bestand bestaat niet (meer).');
    f = resolve(dist, 'index.html');
  }
  const bytes = await readFile(f).catch(() => { throw onbekend('Er is geen gebouwde voorkant.'); });
  const ext = extname(f), html = ext === '.html';
  const h: Record<string, string> = { ...VEILIG, 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': html ? 'no-store' : f.startsWith(resolve(dist, 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', ...(html ? { 'content-security-policy': pad.startsWith('/doclang-viewer/') ? cspMet(bytes) : CSP } : {}) };
  const wil = String(req.headers['accept-encoding'] ?? '');
  const vorm = /\bbr\b/.test(wil) ? 'br' : /\bgzip\b/.test(wil) ? 'gzip' : undefined;
  let body: Buffer = bytes;
  if (vorm && bytes.byteLength > 1024 && ['.js', '.mjs', '.css', '.html', '.svg', '.json', '.wasm'].includes(ext)) {
    let c = cache.get(f);
    if (!c) { c = Promise.all([brotli(bytes, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9 } }), gz(bytes, { level: 9 })]).then(([br, g2]) => ({ br, gzip: g2 })); cache.set(f, c); c.catch(() => cache.delete(f)); }
    body = (await c)[vorm]; h['content-encoding'] = vorm; h.vary = 'accept-encoding';
  }
  res.writeHead(200, { ...h, 'content-length': String(body.byteLength) });
  res.end(req.method === 'HEAD' ? undefined : body);
}
