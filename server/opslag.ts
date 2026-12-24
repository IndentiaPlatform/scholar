// Wat gebruikers zelf invoeren, op het volume van de pod.
//  - oordelen en eigen stellingen: een logboek (JSONL) waar alleen aan wordt toegevoegd; intrekken is een nieuwe regel.
//    De graaf krijgt er een kopie van en wordt bij elke start opnieuw uit dit logboek gevuld.
//  - bibliotheek en bewaarde zoekopdrachten: één bestand per gebruiker, niet zichtbaar voor anderen en niet in de graaf.
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bewijs, Bieb, Houding, Kracht, Stelling } from '../shared/types.ts';
import { isBezoeker } from './bezoeker.ts';
import { HttpError, onbekend } from './http.ts';

export interface Wie { sub: string; naam: string }
export interface OordeelRegel { soort: 'oordeel'; id: string; stelling: string; uitspraak: string; houding: Houding | 'niet-relevant'; kracht: Kracht; toelichting: string; groep: string; door: Wie; op: string;
  /** Afschrift van de beoordeelde zin, zodat het oordeel leesbaar blijft als een latere oogst de uitspraak anders knipt. */
  bron: { werk: string; pagina: number; citaat: string; taal: 'nl' | 'en' } }
export interface StellingRegel { soort: 'stelling'; id: string; tekst: string; begrippen: string[]; door: Wie; op: string }
export interface IntrekRegel { soort: 'intrekking'; id: string; doel: string; door: Wie; op: string }
export type Regel = OordeelRegel | StellingRegel | IntrekRegel;
const MAX_PER_GEBRUIKER = 1000;

export class Logboek {
  readonly #pad: string;
  #regels: Regel[] = [];
  constructor(map: string) {
    mkdirSync(map, { recursive: true });
    this.#pad = join(map, 'oordelen.jsonl');
    this.ververs();
  }
  /** Leest het logboek opnieuw. Elke regel staat op schijf voordat hij hier in het geheugen komt, dus er gaat niets verloren. */
  ververs(): void {
    const regels: Regel[] = [];
    if (existsSync(this.#pad)) for (const [n, l] of readFileSync(this.#pad, 'utf8').split('\n').entries()) {
      if (!l.trim()) continue;
      // Een halve laatste regel (pod gestopt tijdens het schrijven) mag de start niet blokkeren; wel melden.
      try { regels.push(JSON.parse(l) as Regel); } catch { console.error(`oordelen.jsonl: regel ${n + 1} is onleesbaar en overgeslagen`); }
    }
    this.#regels = regels;
  }
  #voeg<T extends Regel>(r: T): T {
    if (r.soort !== 'intrekking' && this.#regels.filter(x => x.door.sub === r.door.sub).length >= MAX_PER_GEBRUIKER) throw new HttpError(429, 'vol', `U heeft het maximum van ${MAX_PER_GEBRUIKER} wijzigingen bereikt.`);
    appendFileSync(this.#pad, `${JSON.stringify(r)}\n`, { mode: 0o600 });
    this.#regels.push(r);
    return r;
  }
  get actief(): { oordelen: OordeelRegel[]; stellingen: StellingRegel[] } {
    const weg = new Set(this.#regels.filter(r => r.soort === 'intrekking').map(r => (r as IntrekRegel).doel));
    const stellingen = this.#regels.filter((r): r is StellingRegel => r.soort === 'stelling' && !weg.has(r.id));
    const ingetrokken = new Set(this.#regels.filter(r => r.soort === 'stelling' && weg.has(r.id)).map(r => r.id));
    // Per gebruiker, stelling en uitspraak geldt het laatste oordeel; de eerdere blijven in het logboek staan.
    const laatste = new Map<string, OordeelRegel>();
    for (const r of this.#regels) if (r.soort === 'oordeel' && !weg.has(r.id) && !ingetrokken.has(r.stelling)) laatste.set(`${r.door.sub}|${r.stelling}|${r.uitspraak}`, r);
    return { oordelen: [...laatste.values()], stellingen };
  }
  oordeel(r: Omit<OordeelRegel, 'soort' | 'id' | 'op'>): OordeelRegel { return this.#voeg({ soort: 'oordeel', id: randomUUID(), op: new Date().toISOString(), ...r }); }
  stelling(r: Omit<StellingRegel, 'soort' | 'id' | 'op'>): StellingRegel { return this.#voeg({ soort: 'stelling', id: randomUUID(), op: new Date().toISOString(), ...r }); }
  intrekken(doel: string, door: Wie): IntrekRegel {
    const r = [...this.actief.oordelen, ...this.actief.stellingen].find(x => x.id === doel);
    if (!r) throw onbekend('Dit oordeel of deze stelling bestaat niet meer.');
    if (r.door.sub !== door.sub) throw new HttpError(403, 'geweigerd', 'U kunt alleen intrekken wat u zelf heeft ingevoerd.');
    return this.#voeg({ soort: 'intrekking', id: randomUUID(), doel, door, op: new Date().toISOString() });
  }
}

export function alsStelling(r: StellingRegel, bewijs: Bewijs[], sub: string): Stelling {
  return { id: r.id, thema: 'eigen', tekst: r.tekst, kern: '', begrippen: r.begrippen, bewijs, door: r.door.naam, op: r.op, eigen: r.door.sub === sub };
}

const LEEG: Bieb = { items: [], zoekopdrachten: [], samenvattingen: [] };
export class Bibliotheken {
  readonly #map: string;
  constructor(map: string) { this.#map = join(map, 'bibliotheek'); mkdirSync(join(this.#map, 'bezoekers'), { recursive: true }); }
  #pad(sub: string): string { return join(this.#map, ...(isBezoeker(sub) ? ['bezoekers'] : []), `${createHash('sha256').update(sub).digest('hex')}.json`); }
  /** Verwijdert bibliotheken van bezoekers die sinds `voor` niet zijn gewijzigd. Die van aangemelde gebruikers staan in een andere map. */
  ruim(voor: number): number {
    const m = join(this.#map, 'bezoekers'), oud = readdirSync(m).filter(f => statSync(join(m, f)).mtimeMs < voor);
    for (const f of oud) rmSync(join(m, f));
    return oud.length;
  }
  lees(sub: string): Bieb {
    try { return { ...LEEG, ...(JSON.parse(readFileSync(this.#pad(sub), 'utf8')) as Bieb) }; } catch { return structuredClone(LEEG); }
  }
  wijzig(sub: string, f: (b: Bieb) => void): Bieb {
    const b = this.lees(sub);
    f(b);
    if (b.items.length > 2000 || b.zoekopdrachten.length > 200 || b.samenvattingen.length > 200) throw new HttpError(429, 'vol', 'Uw bibliotheek is vol.');
    const p = this.#pad(sub);
    writeFileSync(`${p}.nieuw`, JSON.stringify(b), { mode: 0o600 });
    renameSync(`${p}.nieuw`, p);
    return b;
  }
}
