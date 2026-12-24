// Een eigen document laten uitlezen door Indentia Lexicon. De browser leest het bestand en stuurt de tekst per pagina.
//  - de tekst gaat in delen naar Lexicon en blijft alleen in het geheugen zolang het lezen duurt; op schijf komt alleen de uitkomst
//    met korte citaten, in een map die bij één persoon hoort;
//  - dezelfde functies als voor de rapporten zoeken elk citaat terug op de pagina (shared/uitlezen.ts);
//  - stopt de server halverwege, dan is het document "afgebroken": de tekst is er niet meer.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DocumentKort, EigenDocument, EigenVeld, UitlezenStatus } from '../shared/types.ts';
import { leesBegrippen, leesVelden, netjes, paginas, taalVan, termSleutel, voegSamen, type LexiconBegrip, type LexiconVeld } from '../shared/uitlezen.ts';
import type { Persoon } from './gesprekken.ts';
import { HttpError, onbekend, ongeldig } from './http.ts';

export interface LexiconConfig { url: string; token?: string; deel: number; maxTekens: number; tegelijk: number; fetch?: typeof fetch }
export function lexiconConfig(env: NodeJS.ProcessEnv): LexiconConfig {
  const token = env.LEXICON_SERVICE_TOKEN?.trim();
  return { url: (env.LEXICON_URL?.trim() ?? '').replace(/\/$/, ''), ...(token && !token.startsWith('bws://') ? { token } : {}), deel: 16_000, maxTekens: 300_000, tegelijk: 2 };
}
const MAX_DOCUMENTEN = 40, MAX_PAGINAS = 1500, ID = /^[0-9a-f-]{36}$/;
type Bewaard = EigenDocument & { eigenaar: Persoon };

/** Knipt op paginagrenzen, zodat een begrip dat over een grens loopt hooguit één keer wordt gemist en een deel nooit te groot is. */
export function knip(p: readonly string[], deel: number): string[] {
  const uit: string[] = [];
  let nu = '';
  for (const x of p) {
    if (nu && nu.length + x.length > deel) { uit.push(nu); nu = ''; }
    if (x.length <= deel) { nu += nu ? `\n\n${x}` : x; continue; }
    for (let i = 0; i < x.length;) { let e = Math.min(i + deel, x.length); if (e < x.length) { const s = x.lastIndexOf(' ', e); if (s > i + deel / 2) e = s; } uit.push(x.slice(i, e)); i = e; }
  }
  if (nu) uit.push(nu);
  return uit;
}

export class Uitlezer {
  readonly #map: string;
  readonly #c: LexiconConfig;
  readonly #bekend: Map<string, string>;
  readonly #lopend = new Map<string, { sub: string; stop: AbortController; doc: Bewaard }>();
  #vrij: number; readonly #wacht: (() => void)[] = [];
  /** `bekend`: genormaliseerde naam → id van een begrip uit de rapporten. */
  constructor(map: string, c: LexiconConfig, bekend: Iterable<readonly [string, string]>) {
    this.#map = join(map, 'documenten'); this.#c = c; this.#vrij = c.tegelijk;
    this.#bekend = new Map(bekend); mkdirSync(this.#map, { recursive: true });
  }
  get beschikbaar(): boolean { return !!this.#c.url; }

  #huis(p: Persoon): string { return join(this.#map, createHash('sha256').update(`${p.iss}\n${p.sub}`).digest('hex')); }
  #pad(p: Persoon, id: string): string { if (!ID.test(id)) throw onbekend('Dit document bestaat niet (meer).'); return join(this.#huis(p), `${id}.json`); }
  #bewaar(d: Bewaard): void { const f = this.#pad(d.eigenaar, d.id); writeFileSync(`${f}.nieuw`, JSON.stringify(d), { mode: 0o600 }); renameSync(`${f}.nieuw`, f); }
  #lees(p: Persoon, id: string): Bewaard {
    const f = this.#pad(p, id), l = this.#lopend.get(id);
    if (l) { if (l.doc.eigenaar.iss !== p.iss || l.doc.eigenaar.sub !== p.sub) throw onbekend('Dit document bestaat niet (meer).'); return l.doc; }
    let d: Bewaard;
    try { d = JSON.parse(readFileSync(f, 'utf8')) as Bewaard; } catch { throw onbekend('Dit document bestaat niet (meer).'); }
    if (d.eigenaar.iss !== p.iss || d.eigenaar.sub !== p.sub) throw onbekend('Dit document bestaat niet (meer).');
    // Niet meer in het geheugen en toch bezig: de vorige server is gestopt tijdens het lezen.
    if (d.staat === 'bezig') { d.staat = 'afgebroken'; d.melding = 'Het lezen is onderbroken. Kies het bestand opnieuw; de tekst is niet bewaard.'; this.#bewaar(d); }
    return d;
  }
  lees(p: Persoon, id: string): EigenDocument { const { eigenaar: _e, ...d } = this.#lees(p, id); return d; }
  #kort(d: Bewaard): DocumentKort {
    const { id, naam, op, paginas: n, gelezen, staat, gedaan, delen, melding, nagekeken } = d;
    return { id, naam, op, paginas: n, gelezen, staat, gedaan, delen, ...(melding ? { melding } : {}), nagekeken, termen: d.termen.length, velden: d.velden.length };
  }
  lijst(p: Persoon): DocumentKort[] {
    const h = this.#huis(p);
    if (!existsSync(h)) return [];
    return readdirSync(h).filter(f => f.endsWith('.json') && ID.test(f.slice(0, -5))).flatMap(f => { try { return [this.#kort(this.#lees(p, f.slice(0, -5)))]; } catch (e) { console.error(`document ${f} is onleesbaar:`, (e as Error).message); return []; } }).sort((a, b) => (a.op < b.op ? 1 : -1));
  }
  status(p: Persoon): UitlezenStatus {
    return { beschikbaar: this.beschikbaar, ...(this.beschikbaar ? {} : { reden: 'Er is geen verbinding met Lexicon ingesteld.' }), maxTekens: this.#c.maxTekens, maxDocumenten: MAX_DOCUMENTEN, documenten: this.lijst(p) };
  }

  start(p: Persoon, naam: string, ruw: unknown, totaal?: unknown): DocumentKort {
    if (!this.beschikbaar) throw new HttpError(503, 'graaf', 'Uitlezen is nu niet beschikbaar. Er is geen verbinding met Lexicon ingesteld.');
    if (!Array.isArray(ruw) || !ruw.length || ruw.length > MAX_PAGINAS || !ruw.every(x => typeof x === 'string')) throw ongeldig('Stuur de tekst van het document per pagina.');
    const alle = (ruw as string[]).map(x => x.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' '));
    if (alle.reduce((n, x) => n + netjes(x).length, 0) < 200) throw ongeldig('In dit document staat geen leesbare tekst. Bij een scan is eerst tekstherkenning nodig.');
    if ([...this.#lopend.values()].some(l => l.sub === p.sub)) throw new HttpError(409, 'vol', 'Er wordt nog een document van u gelezen. Wacht tot dat klaar is.');
    if (this.lijst(p).length >= MAX_DOCUMENTEN) throw new HttpError(429, 'vol', `U heeft ${MAX_DOCUMENTEN} documenten. Verwijder er eerst een.`);
    // Te lang is geen fout: we lezen het begin en zeggen tot welke pagina.
    let som = 0, n = 0;
    while (n < alle.length && (n === 0 || som + alle[n].length <= this.#c.maxTekens)) som += alle[n++].length;
    const tekst = alle.slice(0, n).map((x, i) => (i === 0 ? x.slice(0, this.#c.maxTekens) : x)), delen = knip(tekst, this.#c.deel);
    // De browser stopt met lezen zodra er genoeg tekst is en geeft apart door hoeveel pagina's het bestand heeft.
    const aantal = Number.isInteger(totaal) && (totaal as number) >= alle.length && (totaal as number) < 100_000 ? totaal as number : alle.length;
    const doc: Bewaard = {
      id: randomUUID(), naam, op: new Date().toISOString(), paginas: aantal, gelezen: n, staat: 'bezig', gedaan: 0, delen: delen.length, nagekeken: 0, model: '', termen: [], velden: [], vervallen: 0, ruis: 0, eigenaar: { iss: p.iss, sub: p.sub },
      ...(n < aantal ? { melding: `Het document is lang. Gelezen zijn pagina 1 tot en met ${n} van de ${aantal}.` } : {}),
    };
    mkdirSync(this.#huis(p), { recursive: true, mode: 0o700 });
    this.#bewaar(doc);
    const l = { sub: p.sub, stop: new AbortController(), doc };
    this.#lopend.set(doc.id, l);
    void this.#werk(l, tekst, delen).catch(e => console.error('uitlezen: document niet bewaard:', e)).finally(() => this.#lopend.delete(doc.id));
    return this.#kort(doc);
  }

  /** Hooguit `tegelijk` delen in totaal, over alle gebruikers heen: Lexicon wordt gedeeld met andere toepassingen. */
  async #beurt<T>(f: () => Promise<T>): Promise<T> {
    if (this.#vrij > 0) this.#vrij--; else await new Promise<void>(k => this.#wacht.push(k));
    try { return await f(); } finally { const v = this.#wacht.shift(); if (v) v(); else this.#vrij++; }
  }
  async #vraag(naam: string, tekst: string, doelen: string[], stop: AbortSignal): Promise<{ begrippen: LexiconBegrip[]; velden: LexiconVeld[] }> {
    for (let poging = 1; ; poging++) {
      const f = new FormData();
      f.set('file', new Blob([tekst], { type: 'text/markdown' }), naam);
      try {
        const r = await (this.#c.fetch ?? fetch)(`${this.#c.url}/api/v1/extract?${doelen.map(g => `goals=${g}`).join('&')}`, { method: 'POST', body: f, headers: this.#c.token ? { 'x-lexicon-service-token': this.#c.token } : {}, redirect: 'error', signal: AbortSignal.any([stop, AbortSignal.timeout(240_000)]) });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
        const j = (await r.json()) as { results?: { strategy2?: unknown; metadata?: { fields?: unknown } } };
        const lijst = <T>(x: unknown, k: keyof T): T[] => (Array.isArray(x) ? x.filter((y): y is T => !!y && typeof y === 'object' && typeof (y as T)[k] === 'string') : []);
        return { begrippen: lijst<LexiconBegrip>(j.results?.strategy2, 'begrip'), velden: lijst<LexiconVeld>(j.results?.metadata?.fields, 'label') };
      } catch (e) {
        if (stop.aborted || poging >= 2) throw e;
        await new Promise(k => setTimeout(k, 2000));
      }
    }
  }
  async #werk(l: { stop: AbortController; doc: Bewaard }, tekst: string[], delen: string[]): Promise<void> {
    const { doc } = l, begrippen: LexiconBegrip[][] = [], p = paginas(tekst), taal = taalVan(p.map(x => x.tekst).join(' ').slice(0, 40_000), 'nl');
    let velden: LexiconVeld[] = [], mis = 0;
    // Tussentijds tonen wat er al is; elk begrip is dan al teruggezocht op zijn pagina.
    const verwerk = () => {
      const b = leesBegrippen(begrippen.flat(), p, doc.id, taal), alt = voegSamen(b.termen, this.#bekend);
      doc.termen = alt.map(({ begrip, ...t }) => ({ ...t, kern: !!begrip || !!t.afkorting || t.in[0].bepaling || t.in[0].aantal >= 3, ...(begrip ? { bekend: begrip } : {}) })); doc.vervallen = b.vervallen; doc.ruis = b.ruis;
      const oud = new Map(doc.velden.map(v => [v.veld, v]));
      doc.velden = leesVelden({}, velden, p).map(({ oordeel: _o, ...v }): EigenVeld => { const o = oud.get(v.veld); return o?.bevestigd ? o : v; });
    };
    await Promise.all(delen.map((d, i) => this.#beurt(async () => {
      if (l.stop.signal.aborted) return;
      try { const u = await this.#vraag(`deel-${i + 1}.md`, d, i === 0 ? ['extract', 'extract_metadata'] : ['extract'], l.stop.signal); begrippen[i] = u.begrippen; if (i === 0) velden = u.velden; }
      catch (e) { if (l.stop.signal.aborted) return; mis++; console.error(`uitlezen: deel ${i + 1} van ${delen.length} mislukt:`, e instanceof Error ? e.message : e); }
      doc.gedaan++; verwerk();
    })));
    if (l.stop.signal.aborted) return;
    doc.staat = mis === delen.length ? 'mislukt' : 'klaar';
    if (mis) doc.melding = mis === delen.length ? 'Lexicon gaf geen antwoord. Probeer het later opnieuw.' : `${doc.melding ? `${doc.melding} ` : ''}${mis} van de ${delen.length} delen konden niet worden gelezen; er kunnen begrippen ontbreken.`;
    this.#bewaar(doc);
  }

  /** De gebruiker kijkt een veld na: bevestigen, verbeteren of leegmaken. De waarde van Lexicon blijft erbij staan. */
  veld(p: Persoon, id: string, veld: string, waarde: string | undefined, bevestigd: boolean): EigenDocument {
    const d = this.#lees(p, id), v = d.velden.find(x => x.veld === veld);
    if (d.staat === 'bezig') throw new HttpError(409, 'vol', 'Wacht tot het document helemaal gelezen is.');
    if (!v) throw onbekend('Dit veld bestaat niet.');
    if (waarde !== undefined && waarde !== v.waarde) { v.gelezen ??= v.waarde; v.waarde = waarde; if (v.gelezen === waarde) delete v.gelezen; }
    if (bevestigd) v.bevestigd = true; else delete v.bevestigd;
    d.nagekeken = d.velden.filter(x => x.bevestigd).length;
    this.#bewaar(d);
    return this.lees(p, id);
  }
  verwijder(p: Persoon, id: string): void { this.#lees(p, id); this.#lopend.get(id)?.stop.abort(); this.#lopend.delete(id); rmSync(this.#pad(p, id), { force: true }); }
}
export const bekendeTermen = function* (termen: Iterable<{ id: string; nl: string; en?: string; ook: string[] }>): Generator<readonly [string, string]> {
  for (const t of termen) for (const n of [...t.ook, ...(t.en ? [t.en] : []), t.nl]) { const k = termSleutel(n); if (k.length > 2) yield [k, t.id]; }
};
