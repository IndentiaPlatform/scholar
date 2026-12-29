// Vinden op woorden (BM25-gewichten) en betekenis (vectoren) samen, op passages van één bladzijde.
// Woorden vinden namen, nummers en vaktermen; vectoren vinden een Nederlandse vraag bij een Engels rapport.
// Score = cosinus + gewicht × het deel van de vraagwoorden dat er letterlijk staat. Rangen mengen (RRF) werkte in de meting
// van 22 december 2026 slechter: bij een Nederlandse vraag en Engelse rapporten is de woordenlijst ruis.
import { isStop, tokens } from './tekst.ts';

/** Woorden die een vraag tot vraag maken; ze zeggen niets over het onderwerp. */
const VRAAG = new Set('welk welke wat wie waar wanneer waarom hoe hoeveel hoeveelheid tijdens tussen zowel elk elke andere ander zoals volgens respectievelijk wel dan er zich hun mag moet moeten zou zouden worden bij gebruikt gebruik what which who whom whose when where why how many much does did do during between both each other such than when while used using use according respectively should would could may might been being also into per via'.split(' '));
export const zoekwoorden = (q: string): string[] => [...new Set(tokens(q).filter(t => !VRAAG.has(t) && !isStop(t)))];

/** Welke woorden staan in welke passage, met hun zeldzaamheid. */
export class Woorden {
  readonly #post = new Map<string, number[]>();
  n = 0;
  constructor(teksten: readonly string[] = []) { for (const t of teksten) this.add(t); }
  add(t: string): void { const i = this.n++; for (const w of new Set(tokens(t))) { const p = this.#post.get(w); if (p) p.push(i); else this.#post.set(w, [i]); } }
  idf(w: string): number { const df = this.#post.get(w)?.length ?? 0; return Math.log(1 + (this.n - df + 0.5) / (df + 0.5)); }
  /** Aandeel (0–1) van het gewicht van de vraagwoorden dat in elke passage voorkomt. Een woord dat nergens staat telt wel mee in de noemer. */
  dekking(woorden: readonly string[]): Float32Array {
    const s = new Float32Array(this.n); let som = 0;
    for (const w of woorden) { const idf = this.idf(w); som += idf; for (const d of this.#post.get(w) ?? []) s[d]! += idf; }
    if (som) for (let i = 0; i < s.length; i++) s[i]! /= som;
    return s;
  }
}

/** Exacte cosinus over int8-vectoren. Bij tienduizend passages is dat sneller dan een benaderende index en mist het niets. */
export class Vectoren {
  readonly n: number;
  readonly dims: number;
  readonly #v: Int8Array;
  readonly #norm: Float32Array;
  constructor(v: Int8Array, dims: number) {
    if (v.length % dims) throw new Error('Vectorbestand heeft een onverwachte lengte.');
    this.#v = v; this.dims = dims; this.n = v.length / dims; this.#norm = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) { let s = 0; for (let j = i * dims; j < (i + 1) * dims; j++) s += v[j]! * v[j]!; this.#norm[i] = Math.sqrt(s) || 1; }
  }
  /** De ruwe int8-vectoren, voor de index in IndentiaDB. */
  get ruw(): Int8Array { return this.#v; }
  scores(q: ArrayLike<number>): Float32Array {
    if (q.length !== this.dims) throw new Error(`Vraagvector heeft ${q.length} getallen, verwacht ${this.dims}.`);
    const { dims } = this, v = this.#v, s = new Float32Array(this.n), qf = Float32Array.from(q);
    let nq = 0; for (let j = 0; j < dims; j++) nq += qf[j]! * qf[j]!; nq = Math.sqrt(nq) || 1;
    for (let i = 0, o = 0; i < this.n; i++, o += dims) { let x = 0; for (let j = 0; j < dims; j++) x += qf[j]! * v[o + j]!; s[i] = x / (nq * this.#norm[i]!); }
    return s;
  }
}

/** Hoe zwaar letterlijke woorden meetellen naast betekenis. */
export const WOORDGEWICHT = 0.3;
/** De plaatsen met de hoogste score, hoogste eerst. `mag` beperkt de keuze; `perGroep` houdt één rapport uit de hele lijst. */
export function besten(s: Float32Array, n: number, mag: (i: number) => boolean, groep: (i: number) => string, perGroep: number): [plek: number, score: number][] {
  const l: [number, number][] = [];
  for (let i = 0; i < s.length; i++) if (s[i]! > 0 && mag(i)) l.push([i, s[i]!]);
  l.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const tel = new Map<string, number>(), uit: [number, number][] = [];
  for (const x of l) { const g = groep(x[0]), k = tel.get(g) ?? 0; if (k >= perGroep) continue; tel.set(g, k + 1); uit.push(x); if (uit.length >= n) break; }
  return uit;
}
/** Lijsten om en om samenvoegen, zodat geen enkele deelvraag wordt weggedrukt. */
export function verweef<T>(lijsten: readonly (readonly T[])[], n: number, sleutel: (x: T) => unknown): T[] {
  const uit = new Map<unknown, T>();
  for (let r = 0; uit.size < n && lijsten.some(l => r < l.length); r++) for (const l of lijsten) if (r < l.length && uit.size < n && !uit.has(sleutel(l[r]!))) uit.set(sleutel(l[r]!), l[r]!);
  return [...uit.values()];
}
