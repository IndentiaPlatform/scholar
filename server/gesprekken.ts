// Gesprekken met de assistent, op het volume van de pod. Elk gesprek hoort bij één persoon: de uitgever en het `sub` van
// de aanmelding bij auth.indentia.ai. Beide zitten in de mapnaam (als hash) én in het gesprek, en worden bij elk verzoek
// vergeleken. Een gesprek van een ander bestaat voor de aanroeper niet (404, geen 403).
//
//   gesprekken/<sha256(iss, sub)>/<id>/kop.json          titel, tijden, resultaten: genoeg voor de lijst
//                                     /beurten.jsonl     één regel per afgeronde beurt, alleen toevoegen
//                                     /gelezen.json      waarnaar verwezen mag worden, voor een vervolgvraag
//                                     /gegevens/g1.json  tabellen achter de grafieken
//                                     /resultaten/r1.json, en r1.bron.json bij een vrije weergave
//   gesprekken/bezoekers/…                                hetzelfde voor wie niet is aangemeld; dit wordt opgeruimd
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Beurt, Gesprek, GesprekKort, Resultaat, Tabel, WeergaveBron } from '../shared/gesprek.ts';
import { BEZOEKER } from './bezoeker.ts';
import { HttpError, onbekend } from './http.ts';

export interface Persoon { iss: string; sub: string }
export interface Gelezen { sleutels: string[]; teksten: string[] }
interface Kop extends Omit<GesprekKort, 'bezig'> { eigenaar: Persoon; lopend?: { vraag: string; op: string } }
const MAX_GESPREKKEN = 300, MAX_BEURTEN = 100, ID = /^[0-9a-f-]{36}$/, DEEL = /^[gr]\d{1,4}$/;

export class Gesprekken {
  readonly #map: string;
  /** Een gesprek dat bij het opstarten nog liep, is met de vorige pod gestopt. */
  readonly #start = new Date().toISOString();
  constructor(map: string) { this.#map = join(map, 'gesprekken'); mkdirSync(join(this.#map, BEZOEKER + 's'), { recursive: true }); }

  #huis(p: Persoon): string { return join(this.#map, ...(p.iss === BEZOEKER ? [`${BEZOEKER}s`] : []), createHash('sha256').update(`${p.iss}\n${p.sub}`).digest('hex')); }
  /** Verwijdert gesprekken van bezoekers die sinds `voor` niet zijn gewijzigd, en de oudste boven `max`. Raakt die van aangemelde gebruikers niet. */
  ruim(voor: number, max: number): number {
    const m = join(this.#map, `${BEZOEKER}s`), alle: { pad: string; op: number }[] = [];
    for (const h of readdirSync(m)) for (const id of readdirSync(join(m, h))) { const pad = join(m, h, id); alle.push({ pad, op: statSync(join(pad, 'kop.json'), { throwIfNoEntry: false })?.mtimeMs ?? statSync(pad).mtimeMs }); }
    const weg = alle.sort((a, b) => b.op - a.op).filter((x, i) => x.op < voor || i >= max);
    for (const x of weg) rmSync(x.pad, { recursive: true });
    for (const h of readdirSync(m)) if (!readdirSync(join(m, h)).length) rmSync(join(m, h), { recursive: true });
    return weg.length;
  }
  #pad(p: Persoon, id: string): string {
    if (!ID.test(id)) throw onbekend('Dit gesprek bestaat niet (meer).');
    return join(this.#huis(p), id);
  }
  #kop(p: Persoon, id: string): Kop {
    let k: Kop;
    try { k = JSON.parse(readFileSync(join(this.#pad(p, id), 'kop.json'), 'utf8')) as Kop; } catch { throw onbekend('Dit gesprek bestaat niet (meer).'); }
    if (k.eigenaar.iss !== p.iss || k.eigenaar.sub !== p.sub) throw onbekend('Dit gesprek bestaat niet (meer).');
    return k;
  }
  #schrijf(pad: string, v: unknown): void { writeFileSync(`${pad}.nieuw`, typeof v === 'string' ? v : JSON.stringify(v), { mode: 0o600 }); renameSync(`${pad}.nieuw`, pad); }
  #bewaar(p: Persoon, k: Kop): void { this.#schrijf(join(this.#pad(p, k.id), 'kop.json'), k); }
  #kort(k: Kop): GesprekKort {
    const { id, titel, gemaakt, gewijzigd, beurten, resultaten, document } = k;
    return { id, titel, gemaakt, gewijzigd, beurten, resultaten, ...(document ? { document } : {}), bezig: !!k.lopend && k.lopend.op >= this.#start };
  }

  lijst(p: Persoon): GesprekKort[] {
    const h = this.#huis(p);
    if (!existsSync(h)) return [];
    const uit: GesprekKort[] = [];
    for (const id of readdirSync(h)) if (ID.test(id)) try { uit.push(this.#kort(this.#kop(p, id))); } catch (e) { console.error(`gesprek ${id} is onleesbaar:`, (e as Error).message); }
    return uit.sort((a, b) => (a.gewijzigd < b.gewijzigd ? 1 : -1));
  }
  /** `document`: het gesprek gaat over dit ene document en loopt naast de tekst. */
  nieuw(p: Persoon, document?: GesprekKort['document']): GesprekKort {
    if (this.lijst(p).length >= MAX_GESPREKKEN) throw new HttpError(429, 'vol', `U heeft ${MAX_GESPREKKEN} gesprekken. Verwijder er eerst een.`);
    const nu = new Date().toISOString(), k: Kop = { id: randomUUID(), titel: 'Nieuw gesprek', gemaakt: nu, gewijzigd: nu, beurten: 0, resultaten: [], ...(document ? { document } : {}), eigenaar: { iss: p.iss, sub: p.sub } };
    for (const m of ['', 'gegevens', 'resultaten']) mkdirSync(join(this.#pad(p, k.id), m), { recursive: true, mode: 0o700 });
    this.#bewaar(p, k);
    return this.#kort(k);
  }
  lees(p: Persoon, id: string): Gesprek {
    const k = this.#kop(p, id), kort = this.#kort(k);
    const verloop = this.beurten(p, id), ids = new Set([...verloop.flatMap(b => b.resultaten), ...k.resultaten.map(r => r.id)]);
    return { ...kort, verloop, uitgewerkt: [...ids].flatMap(r => this.#resultaat(p, id, r) ?? []), ...(k.lopend ? kort.bezig ? { lopend: k.lopend } : { afgebroken: k.lopend } : {}) };
  }
  beurten(p: Persoon, id: string): Beurt[] {
    this.#kop(p, id);
    const f = join(this.#pad(p, id), 'beurten.jsonl');
    if (!existsSync(f)) return [];
    return readFileSync(f, 'utf8').split('\n').flatMap((l, n) => { if (!l.trim()) return []; try { return [JSON.parse(l) as Beurt]; } catch { console.error(`gesprek ${id}: regel ${n + 1} is onleesbaar en overgeslagen`); return []; } });
  }
  hernoem(p: Persoon, id: string, titel: string): GesprekKort { const k = this.#kop(p, id); k.titel = titel; this.#bewaar(p, k); return this.#kort(k); }
  verwijder(p: Persoon, id: string): void { this.#kop(p, id); rmSync(this.#pad(p, id), { recursive: true }); }

  // ---- één beurt
  begin(p: Persoon, id: string, vraag: string): { nr: number; gelezen: Gelezen; volgG: number; volgR: number } {
    const k = this.#kop(p, id), pad = this.#pad(p, id);
    if (k.beurten >= MAX_BEURTEN) throw new HttpError(429, 'vol', `Dit gesprek heeft ${MAX_BEURTEN} vragen. Begin een nieuw gesprek.`);
    if (!k.beurten && k.titel === 'Nieuw gesprek') {
      const t = vraag.replace(/"([^"]*)"/g, '“$1”'); // in de koppen lijkt een recht aanhalingsteken op een sluitteken
      k.titel = t.length > 70 ? `${t.slice(0, 67).replace(/\s+\S*$/, '')}…` : t;
    }
    k.lopend = { vraag, op: new Date().toISOString() }; k.gewijzigd = k.lopend.op;
    this.#bewaar(p, k);
    let gelezen: Gelezen = { sleutels: [], teksten: [] };
    try { gelezen = JSON.parse(readFileSync(join(pad, 'gelezen.json'), 'utf8')) as Gelezen; } catch { /* eerste beurt */ }
    const hoogste = (m: string) => Math.max(0, ...readdirSync(join(pad, m)).map(f => Number(/^[gr](\d+)\.json$/.exec(f)?.[1] ?? 0)));
    return { nr: k.beurten + 1, gelezen, volgG: hoogste('gegevens') + 1, volgR: hoogste('resultaten') + 1 };
  }
  tabel(p: Persoon, id: string, g: string): Tabel | undefined {
    if (!DEEL.test(g)) return undefined;
    this.#kop(p, id);
    try { return JSON.parse(readFileSync(join(this.#pad(p, id), 'gegevens', `${g}.json`), 'utf8')) as Tabel; } catch { return undefined; }
  }
  bewaarTabel(p: Persoon, id: string, t: Tabel): void { this.#kop(p, id); this.#schrijf(join(this.#pad(p, id), 'gegevens', `${t.id}.json`), t); }
  #resultaat(p: Persoon, id: string, r: string): Resultaat | undefined {
    try { return JSON.parse(readFileSync(join(this.#pad(p, id), 'resultaten', `${r}.json`), 'utf8')) as Resultaat; } catch { return undefined; }
  }
  resultaat(p: Persoon, id: string, r: string): Resultaat {
    this.#kop(p, id);
    const x = DEEL.test(r) ? this.#resultaat(p, id, r) : undefined;
    if (!x) throw onbekend('Dit resultaat bestaat niet (meer).');
    return x;
  }
  bewaarResultaat(p: Persoon, id: string, r: Resultaat, bron?: WeergaveBron): void {
    const k = this.#kop(p, id), m = join(this.#pad(p, id), 'resultaten');
    if (bron) this.#schrijf(join(m, `${r.id}.bron.json`), bron);
    this.#schrijf(join(m, `${r.id}.json`), r);
    // Een verbeterde versie komt in de lijst op de plaats van de oude; het oude bestand blijft bij de beurt leesbaar.
    k.resultaten = [...k.resultaten.filter(x => x.id !== r.vervangt), { id: r.id, titel: r.titel, soort: r.soort, op: r.op }];
    this.#bewaar(p, k);
  }
  /** Legt vast dat de gebruiker een getoetste stelling overnam of een wiki-artikel voorlegde. */
  overgenomen(p: Persoon, id: string, r: string, stelling: string): void {
    const x = this.resultaat(p, id, r);
    if (x.soort === 'stelling' || x.soort === 'wiki') this.#schrijf(join(this.#pad(p, id), 'resultaten', `${r}.json`), { ...x, overgenomen: stelling });
  }
  bron(p: Persoon, id: string, r: string): WeergaveBron | undefined {
    this.resultaat(p, id, r);
    try { return JSON.parse(readFileSync(join(this.#pad(p, id), 'resultaten', `${r}.bron.json`), 'utf8')) as WeergaveBron; } catch { return undefined; }
  }
  tabellen(p: Persoon, id: string): Pick<Tabel, 'id' | 'titel'>[] {
    this.#kop(p, id);
    return readdirSync(join(this.#pad(p, id), 'gegevens')).filter(f => /^g\d+\.json$/.test(f)).map(f => Number(f.slice(1, -5))).sort((a, b) => a - b)
      .flatMap(n => { const t = this.tabel(p, id, `g${n}`); return t ? [{ id: t.id, titel: t.titel }] : []; });
  }
  einde(p: Persoon, id: string, b: Beurt, gelezen: Gelezen): GesprekKort {
    const k = this.#kop(p, id), pad = this.#pad(p, id);
    appendFileSync(join(pad, 'beurten.jsonl'), `${JSON.stringify(b)}\n`, { mode: 0o600 });
    this.#schrijf(join(pad, 'gelezen.json'), { sleutels: gelezen.sleutels.slice(-1500), teksten: gelezen.teksten.slice(-40) } satisfies Gelezen);
    k.beurten = b.nr; k.gewijzigd = new Date().toISOString(); delete k.lopend;
    this.#bewaar(p, k);
    return this.#kort(k);
  }
}
