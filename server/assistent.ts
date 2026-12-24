// Regie over de onderzoeksassistent: wie mag wat, één vraag tegelijk, de live-stroom en het bewaren.
// Een vraag loopt op de server door als de pagina sluit; wie terugkomt, ziet hem verdergaan of vindt het antwoord.
// De pakketten van de pi SDK staan in assistent/ en worden pas geladen als er een sleutel is; zonder werkt de rest gewoon.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { AntwoordZin, AssistentStatus, Beurt, Gebeurtenis, Resultaat, Stap, StellingConcept, Stop, Tabel } from '../shared/gesprek.ts';
import { ketenVraag, type Bieb, type KetenMaak, type Kernpunt, type Stelling } from '../shared/types.ts';
import { hulplijn } from '../shared/hulplijn.ts';
import { kaal } from '../shared/wiki.ts';
import type { Gebruiker } from './auth.ts';
import { BEZOEKER, eerstAanmelden, type Grenzen } from './bezoeker.ts';
import { controleer, Verwijzingen } from './bewaking.ts';
import type { Gegevens } from './gegevens.ts';
import { tabelUit, verwijzing, werkVan, type OpenDocument, type Werkruimte } from './gereedschap.ts';
import { Gesprekken, type Persoon } from './gesprekken.ts';
import type { Graaf } from './graaf.ts';
import type { Passages } from './passages.ts';
import { telNiveaus } from '../shared/zekerheid.ts';
import { actorVelden, meet, meld as meldLog, span, tel, vraagHmac } from './log.ts';
import { HttpError, onbekend, ongeldig, sendJson, sendText, tekstVeld, VEILIG } from './http.ts';
import { csv } from './telling.ts';
import { alsArtikel, type WikiKijk } from './gereedschap-wiki.ts';
import type { WikiPoort } from './wiki.ts';

export interface AssistentConfig { url: string; sleutel: string; /** Het eerste model antwoordt; de volgende springen in als dat niet lukt. */ modellen: string[]; /** Voor het nakijken van elke zin. */ nakijkers: string[]; iss: string; perUur: number; tegelijk: number; maxMs: number }
export interface Opdracht {
  vraag: string; eerder: { vraag: string; antwoord: string }[]; stand: string; korpus: string; tno: number;
  model: { url: string; sleutel: string; namen: string[]; nakijkers: string[] }; w: Werkruimte; stop: AbortSignal; meld(g: Gebeurtenis): void;
}
export interface Uitkomst { antwoord: string; stop: Stop; leesacties: number; zinnen?: AntwoordZin[]; /** Het model dat het antwoord gaf. */ model?: string; /** Een tekst die vaststaat (shared/hulplijn.ts); er is geen model gevraagd. */ vast?: true }
export type VoerUit = (o: Opdracht) => Promise<Uitkomst>;
export interface AssistentDeps {
  config: AssistentConfig; gegevens: Gegevens; graaf: Graaf; passages: Passages; map: string;
  stellingen(sub: string): Stelling[]; groep(werk: string): string; keten(sub: string, ids: readonly string[], meter?: (n: number) => void, stop?: AbortSignal): Promise<KetenMaak>; bieb(sub: string): Bieb; namen(): Iterable<string>;
  /** Legt een getoetste stelling met haar bewijs vast als stelling van de gebruiker. Alleen op diens klik. */
  neemOver(c: StellingConcept, g: Gebruiker): Promise<string>;
  wiki?: WikiPoort;
  /** De kernpunten van een document dat is samengevat. */
  kern(id: string): readonly Kernpunt[];
  /** Wat bezoekers samen en per netwerkadres mogen vragen. */
  grenzen: Grenzen;
  /** Alleen in tests: een agent zonder model. */
  voerUit?: VoerUit;
}
interface Loop { wie: string; /** Netwerkadres (hash) van een bezoeker. */ adres?: string; gebeurtenissen: Gebeurtenis[]; luisteraars: Set<() => void>; stop: AbortController; klaar: boolean }

const SNEL = 'deepseek/deepseek-v4.1-flash-1214';
const lijst = (t: string | undefined): string[] | undefined => { const l = t?.split(',').map(x => x.trim()).filter(Boolean); return l?.length ? l : undefined; };
export function assistentConfig(env: NodeJS.ProcessEnv): AssistentConfig {
  const sleutel = env.SCHOLAR_LLM_KEY?.trim() ?? '';
  return {
    url: (env.SCHOLAR_LLM_URL?.trim() || 'http://localhost:4000/v1').replace(/\/$/, ''), sleutel: sleutel.startsWith('bws://') ? '' : sleutel,
    modellen: lijst(env.SCHOLAR_LLM_MODEL) ?? [SNEL, 'agent'], nakijkers: lijst(env.SCHOLAR_NAKIJK_MODEL) ?? [SNEL, 'agent'],
    iss: env.OIDC_ISSUER?.trim() || 'https://auth.indentia.ai', perUur: Number(env.SCHOLAR_LLM_PER_UUR) || 40, tegelijk: Number(env.SCHOLAR_LLM_TEGELIJK) || 6, maxMs: 6 * 60_000,
  };
}
const MAX_VRAAG = 4000, wortel = resolve(import.meta.dirname, '..');
const MELDING: Partial<Record<Stop, string>> = {
  tijd: 'Dit duurde te lang en is gestopt. Wat al gemaakt is, blijft staan. Stel de vraag kleiner.', stappen: 'De vraag vroeg meer stappen dan is toegestaan. Stel haar gerichter.',
  lengte: 'Het antwoord werd te lang en is afgekapt.', gestopt: 'U heeft dit gestopt.', fout: 'De assistent kon deze vraag niet afronden. Probeer het opnieuw.',
};

export class Assistent {
  readonly gesprekken: Gesprekken;
  readonly #d: AssistentDeps;
  readonly #lopend = new Map<string, Loop>();
  readonly #voorleggen = new Map<string, Promise<{ voorstel: string; afgevallen: { tekst: string; reden: string }[] }>>();
  readonly #gebruik = new Map<string, number[]>();
  #voer?: VoerUit;
  constructor(d: AssistentDeps) { this.#d = d; this.gesprekken = new Gesprekken(d.map); this.#voer = d.voerUit; }

  #persoon(g: Gebruiker): Persoon { return { iss: g.gast ? BEZOEKER : this.#d.config.iss, sub: g.sub }; }
  #perUur(g?: Gebruiker): number { return g?.gast ? Math.ceil(this.#d.config.perUur / 2) : this.#d.config.perUur; }
  status(g?: Gebruiker): AssistentStatus {
    const { config: c } = this.#d, reden = this.#voer ? undefined : !c.sleutel ? 'Er is geen toegang tot een taalmodel ingesteld.' : !existsSync(join(wortel, 'assistent/node_modules/@mariozechner/pi-agent-core')) ? 'De onderdelen van de assistent ontbreken.' : undefined;
    return { beschikbaar: !reden, ...(reden ? { reden } : { model: c.modellen[0] }), perUur: this.#perUur(g), maxVraag: MAX_VRAAG };
  }

  #start(g: Gebruiker, id: string, vraag: string, zonder: string[], wiki?: WikiKijk, pagina?: number): void {
    const s = this.status(), p = this.#persoon(g), { config: c } = this.#d;
    if (!s.beschikbaar) throw new HttpError(503, 'graaf', `De assistent is nu niet beschikbaar. ${s.reden}`);
    if ([...this.#lopend.values()].some(l => !l.klaar && l.wie === g.sub)) throw new HttpError(409, 'vol', 'Er loopt nog een vraag van u. Wacht op het antwoord of stop die vraag eerst.');
    // Voor wie is aangemeld blijven altijd twee plaatsen vrij, en één netwerkadres kan de plaatsen voor bezoekers niet allemaal bezetten.
    const bezig = [...this.#lopend.values()].filter(l => !l.klaar), gasten = bezig.filter(l => l.adres);
    if (bezig.length >= c.tegelijk || (g.gast && (gasten.length >= Math.max(1, c.tegelijk - 2) || gasten.filter(l => l.adres === g.gast!.adres).length >= 3))) throw new HttpError(429, 'vol', 'Er zijn nu veel vragen tegelijk. Probeer het over een minuut opnieuw.');
    const nu = Date.now(), recent = (this.#gebruik.get(g.sub) ?? []).filter(t => nu - t < 3_600_000);
    if (recent.length >= this.#perUur(g)) throw new HttpError(429, 'vol', `U kunt ${this.#perUur(g)} vragen per uur stellen. Probeer het over ${Math.ceil((3_600_000 - (nu - recent[0]!)) / 60_000)} minuten opnieuw.`);
    this.gesprekken.lees(p, id);
    if (g.gast) this.#d.grenzen.neem('vraag', g.gast.adres);
    const b = this.gesprekken.begin(p, id, vraag);
    this.#gebruik.set(g.sub, [...recent, nu]);
    const l: Loop = { wie: g.sub, ...(g.gast ? { adres: g.gast.adres } : {}), gebeurtenissen: [], luisteraars: new Set(), stop: new AbortController(), klaar: false };
    this.#lopend.set(id, l);
    // Een eigen spoor: de vraag loopt door als het verzoek allang klaar is.
    void span('assistent beurt', { event: 'assistent_beurt', ...actorVelden(g.sub, !!g.gast) }, () => this.#loop(g, p, id, vraag, zonder, b, l, wiki, pagina), 1).catch(e => console.error('assistent: beurt niet bewaard:', e)).finally(() => {
      l.klaar = true; for (const f of l.luisteraars) f();
      setTimeout(() => { if (this.#lopend.get(id) === l) this.#lopend.delete(id); }, 120_000).unref();
    });
  }

  async #loop(g: Gebruiker, p: Persoon, id: string, vraag: string, zonder: string[], b: ReturnType<Gesprekken['begin']>, l: Loop, wiki?: WikiKijk, pagina?: number): Promise<void> {
    const { config: c, gegevens: G } = this.#d, t0 = Date.now(), op = new Date().toISOString(), stappen = new Map<string, Stap>(), gemaakt: string[] = [];
    const meld = (e: Gebeurtenis): void => {
      if (e.t === 'stap') { const oud = stappen.get(e.stap.id); const stap = { ...oud, ...e.stap, label: e.stap.label || oud?.label || e.stap.naam }; stappen.set(stap.id, stap); e = { t: 'stap', stap }; }
      l.gebeurtenissen.push(e); for (const f of l.luisteraars) f();
    };
    let { volgG, volgR } = b;
    const gesprek = this.gesprekken.lees(p, id), stellingen = this.#d.stellingen(g.sub);
    const n = (i: string) => G.d.werken.filter(x => x.instituut === i).length;
    const erbij = G.alle.slice(G.d.werken.length);
    const korpus = `${G.d.werken.length} openbare publicaties: ${n('MARIN')} van MARIN, ${n('NLR')} van NLR en ${n('TNO')} van TNO. Van ${G.d.werken.filter(x => x.volledig).length} is de volledige tekst vooraf doorgewerkt, van de rest de metadata en soms de samenvatting; van de meeste kunt u de tekst per publicatie openen. Uit de doorgewerkte rapporten en de samenvattingen komen ${G.d.uitspraken.length} letterlijke uitspraken, ${G.d.begrippen.length} vaste begrippen, ${G.d.stellingen.stellingen.length} gewogen stellingen en ${G.d.ketens.ketens.length} effectketens. Indentia Lexicon las uit ${G.u.werken.length} rapporten ${G.u.termen.length} begrippen met vindplaats en ${G.u.werken.reduce((m, x) => m + x.velden.length, 0)} metadatavelden.${erbij.length ? ` Daarnaast kwamen er ${erbij.length} documenten binnen uit ${erbij[0]!.instituut}; daarvan is de volledige tekst te lezen en te doorzoeken.` : ''} Vandaag is het ${op.slice(0, 10)}.`;
    const weg = new Set(zonder.filter(z => z !== gesprek.document?.id)), uitgezet = (s: string) => { const x = werkVan(G, s); return !!x && weg.has(x); };
    const w: Werkruimte = {
      G, passages: this.#d.passages, zonder: weg, graaf: this.#d.graaf, stellingen: () => stellingen, groep: this.#d.groep, keten: (ids, stop) => this.#d.keten(g.sub, ids, g.gast && (n => this.#d.grenzen.neem('samenvat', g.gast!.adres, n)), stop), bieb: () => this.#d.bieb(g.sub), namen: this.#d.namen, vraag, korpus, teruggegeven: 0, ...(wiki ? { wiki } : {}),
      v: new Verwijzingen([...b.gelezen.sleutels, ...gesprek.uitgewerkt.map(r => `resultaat:${r.id}`)], weg.size ? uitgezet : undefined), gelezen: [...b.gelezen.teksten],
      tabellenVanNu: () => Array.from({ length: volgG - b.volgG }, (_, i) => this.gesprekken.tabel(p, id, `g${b.volgG + i}`)).flatMap(t => (t ? [JSON.stringify(tabelUit(t, 200))] : [])),
      tabellen: {
        lees: x => this.gesprekken.tabel(p, id, x),
        bewaar: t => { if (volgG - b.volgG >= 30) throw ongeldig('Er zijn in deze vraag al dertig tabellen gemaakt. Werk verder met wat er is.'); const x: Tabel = { id: `g${volgG++}`, ...t }; this.gesprekken.bewaarTabel(p, id, x); return x; },
      },
      resultaten: {
        lees: x => { try { return this.gesprekken.resultaat(p, id, x); } catch { return undefined; } }, bron: x => this.gesprekken.bron(p, id, x), lijst: () => this.gesprekken.lees(p, id).resultaten,
        bewaar: (r, bron) => {
          if (gemaakt.length >= 10) throw ongeldig('Er zijn in deze vraag al tien resultaten gemaakt. Rond af.');
          const x = { ...r, id: `r${volgR++}`, op: new Date().toISOString(), beurt: b.nr } as Resultaat;
          this.gesprekken.bewaarResultaat(p, id, x, bron); gemaakt.push(x.id); meld({ t: 'resultaat', resultaat: x });
          return x;
        },
      },
    };
    const over = gesprek.document?.id;
    const tabellen = this.gesprekken.tabellen(p, id).slice(-40);
    const stand = [
      ...(gesprek.resultaten.length ? [`Resultaten: ${gesprek.resultaten.map(r => `${r.id} ${r.soort} "${r.titel}"`).join('; ')}`] : []), ...(tabellen.length ? [`Tabellen: ${tabellen.map(t => `${t.id} "${t.titel}"`).join('; ')}`] : []),
    ].join('\n');
    const wekker = setTimeout(() => l.stop.abort('tijd'), c.maxMs);
    const hulp = hulplijn(vraag);
    let u: Uitkomst;
    if (hulp) { clearTimeout(wekker); meld({ t: 'grens' }); meld({ t: 'tekst', deel: hulp }); u = { antwoord: hulp, stop: 'klaar', leesacties: 0, model: 'vaste tekst', vast: true }; }
    else try {
      if (over) w.document = await this.#open(over, pagina);
      this.#voer ??= ((await import('../assistent/src/agent.ts')) as { voerUit: VoerUit }).voerUit;
      u = await this.#voer({
        vraag, korpus, tno: n('TNO'), stand, stop: l.stop.signal, meld, w, model: { url: c.url, sleutel: c.sleutel, namen: c.modellen, nakijkers: c.nakijkers },
        // Een eerder antwoord dat op een uitgezette bron rust, zou die bron langs een omweg terugbrengen.
        eerder: gesprek.verloop.slice(-6).map(x => ({ vraag: x.vraag, antwoord: x.verwijzingen.some(v => v.werk && weg.has(v.werk)) ? '(weggelaten: dit antwoord gebruikte een bron die de gebruiker nu heeft uitgezet)' : x.antwoord.slice(0, 4000) })),
      });
    } catch (e) { console.error('assistent:', e); u = { antwoord: '', stop: 'fout', leesacties: 0 }; } finally { clearTimeout(wekker); }
    if (u.stop === 'klaar' && !u.antwoord) u.stop = 'fout';
    for (const s of stappen.values()) if (s.staat === 'loopt') s.staat = 'fout';
    const namen = [...stappen.values()].map(s => s.naam), alleenAangepast = gemaakt.length > 0 && namen.includes('lees_resultaat') && namen.every(x => x === 'lees_resultaat' || /^maak_/.test(x));
    const beurt: Beurt = {
      nr: b.nr, vraag, op, antwoord: u.antwoord, stappen: [...stappen.values()], resultaten: gemaakt, verwijzingen: [...w.v.gebruikt].flatMap(s => verwijzing(G, stellingen, s) ?? []),
      controle: u.vast ? { etiket: 'vast', vervallen: 0, getallen: 0, nietGevonden: [] } : controleer(u.antwoord, [...w.gelezen, ...(w.document?.getoond ?? []), korpus], vraag, w.v, u.leesacties, volgG - b.volgG, alleenAangepast), stop: u.stop, ...(MELDING[u.stop] ? { melding: MELDING[u.stop] } : {}), model: u.model ?? c.modellen[0]!, ms: Date.now() - t0, korpus: G.d.versie,
      ...(u.zinnen ? { zinnen: u.zinnen } : {}), ...(zonder.length ? { zonder } : {}),
    };
    this.#verantwoord(g, vraag, beurt);
    // Verwijderde de gebruiker het gesprek intussen, dan is er niets meer om bij te bewaren.
    try { const k = this.gesprekken.einde(p, id, beurt, { sleutels: w.v.toegestaan, teksten: w.gelezen }); meld({ t: 'klaar', beurt, titel: k.titel }); }
    catch (e) { if (!(e instanceof HttpError && e.status === 404)) throw e; }
  }

  async #open(id: string, pagina?: number): Promise<OpenDocument> {
    const { passages, kern } = this.#d, [paginas] = await Promise.all([passages.bron.tekst(id), passages.haalBij(id)]);
    if (!paginas) throw new Error(`de tekst van ${id} is niet op te halen`);
    return { id, paginas, kern: kern(id), getoond: [], ...(pagina && pagina <= paginas.length ? { pagina } : {}) };
  }

  /** Eén regel per antwoord van het taalmodel (AI-verordening art. 12, ADR-030 en ADR-042): welk model, welke bronnen, welke uitkomst.
   *  De vraag staat er als HMAC, en geen tekst van vraag of antwoord. */
  #verantwoord(g: Gebruiker, vraag: string, b: Beurt): void {
    const n = telNiveaus(b.zinnen ?? []), bronnen = [...new Set(b.verwijzingen.flatMap(v => (v.werk ? [v.werk] : [])))];
    meldLog(b.stop === 'fout' ? 'error' : 'info', `assistent: antwoord ${b.stop}`, {
      event: 'ai_decision', operation: 'ask', risk_class: 'limited', retention_class: 'operational_30d', human_override: false, ...actorVelden(g.sub, !!g.gast), query_hmac: vraagHmac(vraag),
      model_id: b.model, corpus_version: String(b.korpus), outcome: b.stop, grounding: b.controle.etiket, duration_ms: b.ms, tool_calls: b.stappen.length, tool_errors: b.stappen.filter(s => s.staat === 'fout').length,
      tools_used: [...new Set(b.stappen.map(s => s.naam))].slice(0, 20), sources_used: bronnen.slice(0, 25), sources_count: bronnen.length, sentences: b.zinnen?.length ?? 0, sentences_supported: n.hoog + n.redelijk, sentences_partly: n.deels, sentences_unsupported: n.niet + n['geen-bron'],
    });
    tel('scholar_assistant_answers_total', 'Antwoorden van de assistent naar uitkomst', { uitkomst: b.stop, actor: g.gast ? 'bezoeker' : 'gebruiker' }); meet('scholar_assistant_duration_seconds', 'Duur van een antwoord van de assistent', b.ms / 1000, { uitkomst: b.stop });
  }

  /** Server-sent events. Elk bericht heeft een volgnummer, zodat een verbroken verbinding verdergaat waar zij was. */
  #stroom(req: IncomingMessage, res: ServerResponse, id: string, vanaf: number): void {
    const l = this.#lopend.get(id);
    if (!l) { res.writeHead(204, VEILIG); res.end(); return; }
    res.writeHead(200, { ...VEILIG, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
    let n = vanaf;
    const stuur = () => {
      let uit = '';
      for (; n < l.gebeurtenissen.length; n++) uit += `id: ${n + 1}\ndata: ${JSON.stringify(l.gebeurtenissen[n])}\n\n`;
      if (uit) res.write(uit);
      if (l.klaar) weg();
    };
    const hart = setInterval(() => res.write(': tik\n\n'), 15_000);
    const weg = () => { clearInterval(hart); l.luisteraars.delete(stuur); if (!res.writableEnded) res.end(); };
    l.luisteraars.add(stuur); req.on('close', weg);
    res.write('retry: 1500\n\n'); stuur();
  }

  async route(req: IncomingMessage, res: ServerResponse, pad: string, url: URL, g: Gebruiker, body: () => Promise<Record<string, unknown>>): Promise<void> {
    const lezen = req.method === 'GET' || req.method === 'HEAD', p = this.#persoon(g), k = this.gesprekken, [soort, id, wat, wie, hoe] = pad.split('/').filter(Boolean);
    if (soort === 'assistent' && !id && lezen) return sendJson(res, this.status(g));
    if (soort !== 'gesprekken') throw onbekend('Deze route bestaat niet.');
    if (lezen) {
      if (!id) { const d = url.searchParams.get('document'); return sendJson(res, k.lijst(p).filter(x => !d || x.document?.id === d)); }
      if (!wat) return sendJson(res, k.lees(p, id));
      if (wat === 'stroom') { k.lees(p, id); return this.#stroom(req, res, id, Number(req.headers['last-event-id'] ?? url.searchParams.get('vanaf')) || 0); }
      if (wat === 'gegevens' && wie) {
        const t = k.tabel(p, id, wie);
        if (!t) throw onbekend('Deze tabel bestaat niet (meer).');
        return url.searchParams.get('vorm') === 'csv' ? sendText(res, `\ufeff${csv(t)}`, 'text/csv', { 'content-disposition': `attachment; filename="scholar-${bestandsnaam(t.titel)}.csv"` }) : sendJson(res, t);
      }
      if (wat === 'resultaten' && wie && hoe === 'weergave') return this.#weergave(req, res, p, id, wie, url.searchParams.get('thema') === 'donker');
      if (wat === 'resultaten' && wie && hoe === 'tekst') { const r = k.resultaat(p, id, wie); if (r.soort !== 'rapport') throw onbekend(); return sendText(res, this.#markdown(`# ${r.titel}\n\n${r.tekst}`, url.searchParams.get('basis')), 'text/markdown', { 'content-disposition': `attachment; filename="scholar-${bestandsnaam(r.titel)}.md"` }); }
      if (wat === 'export') return this.#export(res, p, id, url.searchParams.get('basis'));
      throw onbekend('Deze route bestaat niet.');
    }
    if (req.method !== 'POST') throw new HttpError(405, 'ongeldig', 'Gebruik POST.');
    const b = await body();
    if (!id) {
      const over = typeof b.document === 'string' ? this.#d.gegevens.werk.get(b.document) : undefined;
      if (b.document !== undefined && !over) throw onbekend('Deze publicatie staat niet in Scholar.');
      if (over && !this.#d.passages.bron.leesbaar(over.id)) throw new HttpError(422, 'ongeldig', 'Van dit document heeft Scholar geen tekst die de assistent kan lezen.');
      if (g.gast) this.#d.grenzen.neem('nieuw', g.gast.adres);
      return sendJson(res, k.nieuw(p, over && { id: over.id, titel: over.titel }), 201);
    }
    if (wat === 'vraag') {
      const v = typeof b.vraag === 'string' ? b.vraag.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim() : '';
      if (v.length < 3) throw ongeldig('Schrijf eerst een vraag.');
      if (v.length > MAX_VRAAG) throw ongeldig(`De vraag is te lang (hoogstens ${MAX_VRAAG} tekens).`);
      const zonder = Array.isArray(b.zonder) ? [...new Set(b.zonder.filter((x): x is string => typeof x === 'string' && this.#d.gegevens.werk.has(x)))].slice(0, 60) : [];
      this.#start(g, id, v, zonder, await this.#d.wiki?.kijk(req), Number.isInteger(b.pagina) && (b.pagina as number) > 0 ? b.pagina as number : undefined);
      return sendJson(res, { ok: true }, 202);
    }
    if (wat === 'resultaten' && wie && hoe === 'overnemen') {
      if (g.gast) throw eerstAanmelden('Overnemen');
      const r = k.resultaat(p, id, wie);
      if (r.soort === 'wiki') {
        if (!this.#d.wiki) throw onbekend('De wiki staat hier niet aan.');
        if (r.overgenomen) return sendJson(res, { voorstel: r.overgenomen, afgevallen: [] });
        // Voorleggen duurt soms een halve minuut. Wie nog eens klikt, wacht op hetzelfde voorstel en maakt geen tweede.
        const sleutel = `${id}/${wie}`;
        let klus = this.#voorleggen.get(sleutel);
        if (!klus) {
          klus = this.#d.wiki.dienIn(req, alsArtikel(r.titel, r.concept)).then(u => { k.overgenomen(p, id, wie, u.id); return { voorstel: u.id, afgevallen: u.afgevallen }; }).finally(() => this.#voorleggen.delete(sleutel));
          this.#voorleggen.set(sleutel, klus);
        }
        return sendJson(res, await klus, 201);
      }
      if (r.soort !== 'stelling') throw ongeldig('Alleen een getoetste stelling of een wiki-artikel kunt u overnemen.');
      if (r.overgenomen) return sendJson(res, { stelling: r.overgenomen });
      const stelling = await this.#d.neemOver(r.concept, g);
      k.overgenomen(p, id, wie, stelling);
      return sendJson(res, { stelling }, 201);
    }
    if (wat === 'stop') { k.lees(p, id); this.#lopend.get(id)?.stop.abort('gestopt'); return sendJson(res, { ok: true }); }
    if (wat === 'naam') return sendJson(res, k.hernoem(p, id, tekstVeld(b, 'titel', { min: 1, max: 120 })));
    if (wat === 'verwijder') { k.lees(p, id); this.#lopend.get(id)?.stop.abort('gestopt'); k.verwijder(p, id); return sendJson(res, { ok: true }); }
    throw onbekend('Deze route bestaat niet.');
  }

  /** Verwijzingen als gewone webadressen, zodat het bestand ook buiten Scholar te gebruiken is. */
  #markdown(t: string, basis: string | null): string {
    const b = basis && /^https?:\/\/[\w.:-]+(\/[\w-]+)?$/.test(basis) ? basis : '', PAD: Record<string, string> = { werk: '/werk?id=', stelling: '/stelling?id=', begrip: '/begrip?id=', term: '/begrip?term=' };
    return t.replace(/^!\[([^\]\n]*)\]\(resultaat:r\d+\)$/gm, '*Figuur: $1 (zie het gesprek in Scholar)*').replace(/\]\((bladzijde|werk|uitspraak|stelling|begrip|term|keten):([^)\s]+)\)/g, (_a, soort: string, id: string) => {
      if (soort === 'bladzijde') { const n = id.lastIndexOf('/'); return `](${b}/document?id=${id.slice(0, n)}&p=${id.slice(n + 1)})`; }
      const u = soort === 'uitspraak' ? this.#d.gegevens.uitspraak.get(id) : undefined;
      return `](${b}${soort === 'keten' ? `/effecten?${Object.entries(ketenVraag(id)).map(x => x.join('=')).join('')}` : soort === 'uitspraak' ? `/werk?id=${u?.werk ?? ''}` : `${PAD[soort]}${id}`})`;
    });
  }
  #export(res: ServerResponse, p: Persoon, id: string, basis: string | null): void {
    const g = this.gesprekken.lees(p, id), r = new Map(g.uitgewerkt.map(x => [x.id, x]));
    const t = [`# ${g.titel}`, `Gesprek met de assistent van Scholar, begonnen op ${g.gemaakt.slice(0, 10)}.`, ...g.verloop.flatMap(b => [
      `## ${b.vraag.replace(/\s*\n\s*/g, ' ')}`, b.antwoord || b.melding || '', ...b.resultaten.flatMap(x => { const y = r.get(x); return y ? [`**${y.titel}**${y.toelichting ? `\n\n${y.toelichting}` : ''}`, ...(y.soort === 'rapport' ? [y.tekst] : y.soort === 'wiki' ? y.concept.secties.flatMap(s => [`### ${s.kop}`, s.zinnen.map(z => `${kaal(z.tekst)} ${z.uitspraken.map((u, i) => `[bron ${i + 1}](uitspraak:${u})`).join(' ')}`).join('\n\n')]) : y.soort === 'stelling' ? [`Status: ${y.concept.status} (steun ${y.concept.steun}, tegenspraak ${y.concept.tegen})`] : [])] : []; }),
      `*Model: ${b.model}. ${b.op.slice(0, 16).replace('T', ' ')} UTC. Corpus: ${b.korpus}.*`,
    ])].join('\n\n');
    sendText(res, this.#markdown(t, basis), 'text/markdown', { 'content-disposition': `attachment; filename="scholar-${bestandsnaam(g.titel)}.md"` });
  }

  /**
   * Een vrije weergave: code van het model, dus afgeschermd. De pagina krijgt met `sandbox` een eigen, lege herkomst (geen
   * cookies, geen toegang tot Scholar) en mag niets ophalen. Zij praat alleen met postMessage: hoogte, fout, bron openen.
   */
  #weergave(req: IncomingMessage, res: ServerResponse, p: Persoon, id: string, rid: string, donker: boolean): void {
    const doel = req.headers['sec-fetch-dest'];
    if (doel !== undefined && doel !== 'iframe') throw new HttpError(403, 'geweigerd', 'Een weergave opent alleen binnen Scholar.');
    const r = this.gesprekken.resultaat(p, id, rid), bron = this.gesprekken.bron(p, id, rid);
    if (r.soort !== 'weergave' || !bron) throw onbekend('Deze weergave bestaat niet (meer).');
    const gegevens = Object.fromEntries(r.gegevens.map(g => { const t = this.gesprekken.tabel(p, id, g); return [g, t ? t.rijen.map(x => Object.fromEntries(t.kolommen.map((k, i) => [k.naam, x[i]]))) : []]; }));
    const nonce = randomBytes(16).toString('base64');
    sendText(res, pagina(r.titel, bron, gegevens, donker, nonce), 'text/html', {
      'content-security-policy': `sandbox allow-scripts; default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`,
      'cross-origin-resource-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    });
  }
}

const bestandsnaam = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'resultaat';
let d3: string | undefined;
/** Gelijk aan de kleuren van de pagina eromheen (styles.css); het kader kan die niet zelf lezen. */
// Dezelfde kleuren als src/thema/palet.ts: een weergave staat in een kader op die ondergrond.
const LICHT = { tekst: '#0e1722', zacht: '#5b6878', rand: '#dde4ea', vlak: '#ffffff', accent: '#1a659f' }, DONKER = { tekst: '#e8eff7', zacht: '#90a3b6', rand: '#1f2c3a', vlak: '#111a25', accent: '#82ceff' };
const REEKS = { licht: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], donker: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] };
const veilig = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const slot = (s: string) => s.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

export function pagina(titel: string, b: { html: string; css: string; js: string }, gegevens: unknown, donker: boolean, nonce: string): string {
  d3 ??= readFileSync(join(wortel, 'assistent/node_modules/d3/dist/d3.min.js'), 'utf8');
  const k = donker ? DONKER : LICHT, s = `<script nonce="${nonce}">`;
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titel.replace(/[<&]/g, '')}</title><style>
:root{color-scheme:${donker ? 'dark' : 'light'};${Object.entries(k).map(([n, v]) => `--${n}:${v}`).join(';')}}
*{box-sizing:border-box}html,body{margin:0;background:var(--vlak);color:var(--tekst);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}body{padding:4px;overflow-x:hidden}
svg{display:block;max-width:100%}svg text{fill:var(--tekst)}.tick text{fill:var(--zacht)}.domain,.tick line{stroke:var(--rand)}a{color:var(--accent);cursor:pointer;text-decoration:underline}button,input,select{font:inherit;color:inherit;background:var(--vlak);border:1px solid var(--rand);border-radius:6px;padding:5px 10px}button{cursor:pointer}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
${b.css.replace(/<\/style/gi, '')}</style></head><body><div id="doel">${b.html}</div>
${s}(()=>{const z=m=>parent.postMessage({scholar:'weergave',...m},'*');let n=0;const f=m=>{if(n++<3)z({fout:String(m).slice(0,400)})};
addEventListener('error',e=>f(e.message));addEventListener('unhandledrejection',e=>f(e.reason&&e.reason.message||e.reason));
const h=()=>z({hoogte:Math.ceil(document.documentElement.getBoundingClientRect().height)});new ResizeObserver(h).observe(document.documentElement);addEventListener('load',h);
window.openBron=naar=>z({bron:String(naar)});})()</script>
${s}${d3}</script>
${s}const GEGEVENS=${veilig(gegevens)};const KLEUREN=${veilig(donker ? REEKS.donker : REEKS.licht)};const KLEUR={...${veilig(k)},reeks:d3.interpolateRgb(${donker ? "'#14304f','#7db8f5'" : "'#dbeafe','#0e3d7e'"})};
const doel=document.getElementById('doel');const breedte=()=>Math.max(280,Math.floor(doel.clientWidth));const bijMaat=f=>{let b=0;const g=()=>{const n=breedte();if(n!==b){b=n;f(n)}};g();new ResizeObserver(g).observe(doel)};</script>
${s}(function(){${slot(b.js)}
})()</script></body></html>`;
}
