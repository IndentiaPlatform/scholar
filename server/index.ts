import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { groepVan, maakAssistent, maakHandler, oordelenRdf } from './app.ts';
import { assistentConfig } from './assistent.ts';
import { Auth } from './auth.ts';
import { BEWAARDAGEN, Grenzen } from './bezoeker.ts';
import { leeg, meld, metriekServer, stand, vangConsole, volgFetch, zetLogGeheim } from './log.ts';
import { Documenten, documentenBron } from './documenten.ts';
import { Gegevens } from './gegevens.ts';
import { Ingest, ingestInstelling, ingestServer } from './ingest.ts';
import { Graaf } from './graaf.ts';
import { IndentiaBibliografie, IndentiaZoeker } from './indentiadb-zoek.ts';
import type { IndexDocument } from './zoek.ts';
import { Bibliotheken, Logboek } from './opslag.ts';
import { TENANT, werkRdf } from './rdf-map.ts';
import { passageConfig, Passages } from './passages.ts';
import { Ketenmaker, leesKetens } from './ketens.ts';
import { leesKernpunten, samenConfig, Samenvatter } from './samenvatten.ts';
import { zoekTermen } from './termen.ts';
import { bekendeTermen, lexiconConfig, Uitlezer } from './uitlezen.ts';
import { vertaalConfig, Vertaler } from './vertaal.ts';
import { WikiPoort } from './wiki.ts';

vangConsole(); volgFetch();
const wortel = resolve(import.meta.dirname, '..');
const env = (n: string, anders: string) => process.env[n]?.trim() || anders;
const bind = env('BIND', '127.0.0.1'), poort = Number(env('PORT', '4490'));
const data = resolve(wortel, env('SCHOLAR_DATA_DIR', 'data/local/app')), dist = join(wortel, 'dist');
const t0 = Date.now();
// Documenten van een berichtenbus (docs/ingest.md). Zonder INGEST_PORT is er geen luisteraar en verandert er niets.
const ingestPoort = Number(env('INGEST_PORT', '0'));
const gegevens = Gegevens.lees(join(wortel, 'dataset'), ingestPoort > 0);
// Met APP_WORTEL=1 staat Scholar ook bovenaan zijn eigen adres. Op scholar.indentia.ai zet de gateway het pad erbij en is dit niet nodig.
const basis = env('APP_BASE_PATH', '').replace(/\/$/, ''), bovenaan = env('APP_WORTEL', '') === '1', openbaar = env('OPENBAAR', '') === '1';
const llm = assistentConfig(process.env);
const auth = new Auth({ openbaar, platform: process.env.PLATFORM_URL?.trim(), basis: bovenaan ? '' : basis, afmelden: process.env.AFMELD_URL?.trim(), uitgever: llm.iss, eigenModel: env('SCHOLAR_LLM_EIGEN', '') === '1', mode: env('AUTH_MODE', 'local'), bind, geheimBestand: join(data, 'csrf.key'), origins: env('ALLOWED_ORIGINS', '').split(',').map(s => s.trim()).filter(Boolean), tenant: TENANT });
zetLogGeheim(readFileSync(join(data, 'csrf.key')));
if (ingestPoort && llm.sleutel && env('SCHOLAR_LLM_EIGEN', '') !== '1') throw new Error('Documenten van de berichtenbus mogen niet naar een taalmodel buiten de organisatie. Zet SCHOLAR_LLM_EIGEN=1 als het model van uzelf is, of laat het taalmodel weg.');
if (ingestPoort && openbaar && env('INGEST_RECHTEN', '') === 'alles') throw new Error('INGEST_RECHTEN=alles kan niet als iedereen zonder aanmelden mag lezen.');
const logboek = new Logboek(data), bieb = new Bibliotheken(data);
const graaf = new Graaf({ url: process.env.IG_URL?.trim(), tokenMap: env('IG_TOKEN_DIR', join(wortel, 'data/local/ig/tokens')), gedeeld: env('SCHOLAR_GRAAF_GEDEELD', '') === '1' });
const reserve = { url: llm.url, sleutel: llm.sleutel, model: llm.modellen.at(-1)! }, uitlezer = new Uitlezer(data, lexiconConfig(process.env), bekendeTermen(gegevens.u.termen));
const documenten = new Documenten(JSON.parse(readFileSync(join(wortel, 'dataset/documenten.json'), 'utf8')).documenten, documentenBron(process.env));
gegevens.documenten = documenten.per;
const vulAan = () => documenten.vulAan(id => gegevens.werk.has(id)).then(n => { if (n) console.log(`documenten: ${n} erbij of omgezet naar DocLang`); }, e => console.error('omgezet.json niet gelezen:', e));
void vulAan(); setInterval(vulAan, 30 * 60_000).unref();
zoekTermen(gegevens, { q: 'begrip' }); // Legt de woordenlijst van de begrippen aan, zodat de eerste bezoeker daar niet op wacht.
const vertaler = new Vertaler(data, vertaalConfig(process.env, reserve), gegevens);
const samenvatter = new Samenvatter(data, samenConfig(process.env, reserve), gegevens, leesKernpunten(join(wortel, 'dataset/kernpunten.json.gz')), documenten);
const ketenmaker = new Ketenmaker(data, samenvatter, gegevens, id => groepVan({ gegevens }, id), leesKetens(join(wortel, 'dataset/ketens.json.gz')));
gegevens.samenBasis = id => samenvatter.basis(id);
const wikiUrl = process.env.WIKI_URL?.trim();
const wiki = wikiUrl ? new WikiPoort({ url: wikiUrl, auth, gegevens, basis }) : undefined;
const passages = new Passages(JSON.parse(readFileSync(join(wortel, 'dataset/passages.json'), 'utf8')), passageConfig(process.env, llm), gegevens);
passages.bron = documenten;
// Al het zoeken (werken, uitspraken, passages, verwant) loopt via IndentiaDB. Er is geen eigen BM25-index in Node.
const igTokenDir = env('IG_TOKEN_DIR', join(wortel, 'data/local/ig/tokens')), igUrl = process.env.IG_URL?.trim() ?? '';
const igZoeker = igUrl ? new IndentiaZoeker({ url: igUrl, tokenMap: igTokenDir, gegevens, graaf }) : undefined;
const igBibliografie = igUrl ? new IndentiaBibliografie({ url: igUrl, tokenMap: igTokenDir, graaf }) : undefined;
if (igZoeker && igBibliografie) igBibliografie.passages = igZoeker;
if (igZoeker) passages.ig = igZoeker;
if (igBibliografie) gegevens.zoeker.ig = igBibliografie;
const laadBibliografie = (z: typeof gegevens.zoeker, nieuw?: IndexDocument[]) => {
  if (!igBibliografie) return;
  z.ig = igBibliografie;
  const later = (ms: number) => setTimeout(() => { if (gegevens.zoeker === z) laadBibliografie(z); }, ms).unref();
  if (nieuw?.length && igBibliografie.klaar) {
    void igBibliografie.werkBij(nieuw).then(ok => { if (!ok) throw new Error('index nog niet geladen'); }, e => { console.error(`IndentiaDB-bibliografie niet bijgewerkt: ${(e as Error).message.slice(0, 200)}`); later(5000); });
    return;
  }
  const inhoud = z.indexData();
  void igBibliografie.laad(inhoud).then(ok => {
    if (ok) console.log(`zoeken: ${inhoud.werken.length} werken en ${inhoud.uitspraken.length} uitspraken in de index van IndentiaDB`);
    else { console.error('IndentiaDB-bibliografie niet geladen; opnieuw proberen volgt'); later(5000); }
  }, e => { console.error(`IndentiaDB-bibliografie niet geladen: ${(e as Error).message.slice(0, 200)}`); later(10_000); });
};
gegevens.bijNieuweZoeker = laadBibliografie;
laadBibliografie(gegevens.zoeker);
const thuis = `${env('PLATFORM_URL', `http://127.0.0.1:${poort}`).replace(/\/$/, '')}${bovenaan ? '' : basis}`;
const ingest = ingestPoort ? new Ingest(ingestInstelling(process.env, data, thuis), { gegevens, documenten, passages, graaf, rdf: l => l.map(werkRdf).join('') }) : undefined;
// `0` zet de assistent voor bezoekers uit, zonder nieuwe uitrol van de code.
const grenzen = new Grenzen(Number(env('SCHOLAR_BEZOEKER_VRAGEN_PER_DAG', '600')));
const vocabulaire = { ontologie: readFileSync(join(wortel, 'ontologie/scholar.ttl'), 'utf8'), vormen: readFileSync(join(wortel, 'ontologie/shapes.ttl'), 'utf8') };
const deps = { vocabulaire, ingest, wiki, grenzen, documenten, passages, uitlezer, vertaler, samenvatter, ketenmaker, iss: llm.iss, gegevens, graaf, auth, logboek, bieb, basis, bovenaan, dist: existsSync(join(dist, 'index.html')) ? dist : undefined, versie: env('IMAGE_VERSION', 'lokaal') };
const assistent = maakAssistent(deps, data, llm);
const server = createServer(maakHandler({ ...deps, assistent }));
server.requestTimeout = 60_000;
// Metrieken op een eigen poort (ADR-030). Lokaal alleen als METRICS_PORT is gezet.
const metriekPoort = Number(env('METRICS_PORT', auth.mode === 'gateway' ? '9090' : '0'));
if (metriekPoort) {
  metriekServer(metriekPoort, bind);
  stand('scholar_works', 'Publicaties in Scholar', () => gegevens.d.werken.length); stand('scholar_documents', 'Publicaties waarvan Scholar het document kent', () => documenten.per.size);
  stand('scholar_graph_ready', 'Of de graaf gevuld en nagerekend is', () => Number(graaf.status.staat === 'gereed')); stand('scholar_graph_triples', 'Feiten in de graaf', () => graaf.status.triples);
  if (ingest) { stand('scholar_ingest_documents', 'Documenten van de berichtenbus', () => ingest.status.aantal); stand('scholar_ingest_waiting', 'Documenten die bij de bron opengingen en waarvan de tekst nog moet komen', () => ingest.status.wacht); stand('scholar_ingest_connected', 'Of er verbinding is met de berichtenbus', () => Number(ingest.status.verbonden)); }
  stand('scholar_passages_ready', 'Of zoeken op betekenis beschikbaar is', () => Number(passages.klaar));
}
server.listen(poort, bind, () => console.log(`scholar: http://${bind}:${poort}${env('APP_BASE_PATH', '')}/ (${gegevens.d.werken.length} werken, ${Date.now() - t0} ms, ${auth.mode}${openbaar ? ' en openbaar' : ''}, assistent ${assistent.status().reden ?? assistent.status().model}, uitlezen ${uitlezer.beschikbaar ? 'aan' : 'uit'}, vertalen ${vertaler.beschikbaar ? 'aan' : 'uit'}, samenvatten ${samenvatter.beschikbaar ? 'aan' : 'uit'}, documenten ${documenten.waar} ${documenten.per.size}, wiki ${wiki ? 'aan' : 'uit'})`));
// Wat bezoekers achterlieten, verdwijnt na de bewaartijd. Het maximum houdt het volume van 1 GB heel.
if (openbaar) {
  const ruim = () => { try { const voor = Date.now() - BEWAARDAGEN * 86_400_000, n = assistent.gesprekken.ruim(voor, 3000), m = bieb.ruim(voor); if (n || m) console.log(`opgeruimd van bezoekers: ${n} gesprekken, ${m} bibliotheken`); } catch (e) { console.error('opruimen mislukt:', (e as Error).message); } };
  ruim(); setInterval(ruim, 6 * 3_600_000).unref();
}
// Zoeken werkt meteen; de graaf wordt op de achtergrond gevuld en meldt zelf zijn staat.
// Mislukt dat, bijvoorbeeld omdat de graaf nog opstart, dan volgt elke minuut een nieuwe poging.
void (async () => {
  while ((await graaf.laad(gegevens.d, gegevens.u, vocabulaire.ontologie, oordelenRdf({ logboek, gegevens }), gegevens.opbouw)).staat === 'storing') await new Promise(k => setTimeout(k, 60_000));
  // Staat de ingest uit, dan hoort er van een vorige keer ook niets meer in de graaf te staan.
  if (!ingest) await graaf.ruimIngest().catch(e => console.error('oude documenten van de berichtenbus staan nog in de graaf:', e));
})();
if (ingest) ingestServer(ingest, ingestPoort).on('listening', () => console.log(`ingest: wacht op berichten op 127.0.0.1:${ingestPoort}, ${ingest.status.aantal} documenten in huis`));
// De volledige teksten komen uit de opslag van de originelen voor het lezen per bladzijde en de vaste index in IndentiaDB.
// In de openbare uitgave zonder corpus-passages (meta.aantal = 0) wordt de lege hoofdindex wel in IndentiaDB aangemaakt,
// zodat extra passages (Aanvoer, op verzoek gelezen teksten) meteen doorzoekbaar zijn.
if (documenten.waar !== 'uit' && passages.meta.aantal > 0) void (async () => {
  for (let i = 0; !passages.klaar; i++) {
    const t = Date.now();
    try {
      await passages.laad(b => documenten.bestand(b));
      console.log(`passages: ${passages.meta.aantal} uit ${passages.meta.rapporten} rapporten, ${Date.now() - t} ms`);
    }
    catch (e) { console.error(`passages niet geladen (poging ${i + 1}): ${(e as Error).message}`); await new Promise(k => setTimeout(k, Math.min(300_000, 5000 * 2 ** Math.min(i, 6)))); }
  }
})();
if (igZoeker) void (async () => {
  for (let i = 0; !igZoeker.klaar; i++) {
    try {
      if (documenten.waar !== 'uit' && passages.meta.aantal > 0) {
        while (!passages.klaar) await new Promise(k => setTimeout(k, 1000));
      } else if (!passages.klaar) passages.zet([], new Int8Array(0));
      const inhoud = passages.inhoud() ?? { stukken: [], vectoren: new Int8Array(0) };
      if (await igZoeker.laad(inhoud, passages.meta)) {
        passages.koppelExtra(igZoeker);
        console.log(`zoeken: ${inhoud.stukken.length} passages in de index van IndentiaDB`);
      } else await new Promise(k => setTimeout(k, 5000));
    } catch (e) {
      console.error(`IndentiaDB-passageindex niet geladen (poging ${i + 1}): ${(e as Error).message.slice(0, 200)}`);
      await new Promise(k => setTimeout(k, Math.min(300_000, 5000 * 2 ** Math.min(i, 6))));
    }
  }
})();
// Een fout die nergens werd opgevangen hoort in het log te staan voordat het proces stopt; de pod start dan opnieuw.
process.on('uncaughtException', e => { console.error('onopgevangen fout:', e); process.exit(1); });
process.on('unhandledRejection', e => { console.error('onopgevangen fout in een belofte:', e instanceof Error ? e : new Error(String(e))); process.exit(1); });
// Bij een uitrol draait de nieuwe pod al als deze het stopsein krijgt. Eerst blijft hij nog even antwoorden, tot de gateway hem niet meer
// kiest; daarna krijgt wat al loopt, zoals een antwoord van de assistent, de tijd om af te maken. Lokaal stopt hij meteen.
const uitloop = Number(env('SCHOLAR_UITLOOP_S', '0')) * 1000;
let stopt = false;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => {
  if (stopt) return;
  stopt = true; meld('info', `stopt op ${s}`, { event: 'stop' }); void leeg();
  server.prependListener('request', (_q, r) => r.setHeader('connection', 'close'));
  setTimeout(() => server.close(() => { void leeg().finally(() => process.exit(0)); }), Math.min(uitloop, 10_000));
  setTimeout(() => process.exit(0), Math.max(uitloop, 5000)).unref();
});
// Wat iemand vlak voor het stoppen nog bij de vorige pod vastlegde, staat wel op het volume maar was hier nog niet gelezen.
for (const ms of [30_000, 120_000]) setTimeout(() => { try { logboek.ververs(); } catch (e) { console.error('oordelen niet opnieuw gelezen:', (e as Error).message); } }, ms).unref();
