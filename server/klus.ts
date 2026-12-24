// Werk dat langer duurt dan een verzoek mag duren: een samenvatting of een effectketen. De browser vraagt opnieuw tot het klaar is.
// Dezelfde vraag van twee mensen is één klus.
import { HttpError } from './http.ts';

interface Klus<T> { stap: string; fout?: HttpError; klaar?: T }
export type Stand<T> = { staat: 'klaar'; klaar: T } | { staat: 'bezig'; stap: string };
export interface Opdracht<T> {
  sub: string; /** Wat er al ligt. */ al?: () => T | undefined; /** Voor het begint: tellen en weigeren. */ vooraf?: () => void; /** De eerste stap op het scherm. */ stap: string;
  maak: (stap: (s: string) => void) => Promise<T>; /** Bewaart het resultaat. */ na: (x: T) => void;
}
export class Klussen<T> {
  readonly #klus = new Map<string, Klus<T>>(); readonly #gebruik = new Map<string, number[]>(); readonly #perUur: number; readonly #tekst: { vol: string; stuk: string; naam: string };
  constructor(perUur: number, tekst: { vol: string; stuk: string; naam: string }) { this.#perUur = perUur; this.#tekst = tekst; }
  /** Begint, of sluit aan bij wat al loopt. */
  vraag(k: string, o: Opdracht<T>): Stand<T> {
    const klus = this.#klus.get(k);
    if (klus && !klus.klaar && !klus.fout) return { staat: 'bezig', stap: klus.stap };
    if (klus) this.#klus.delete(k);
    if (klus?.fout) throw klus.fout;
    if (klus?.klaar) return { staat: 'klaar', klaar: klus.klaar };
    const al = o.al?.();
    if (al) return { staat: 'klaar', klaar: al };
    const nu = Date.now(), recent = (this.#gebruik.get(o.sub) ?? []).filter(t => nu - t < 3_600_000);
    if (recent.length >= this.#perUur) throw new HttpError(429, 'vol', this.#tekst.vol);
    o.vooraf?.();
    this.#gebruik.set(o.sub, [...recent, nu]);
    const nieuw: Klus<T> = { stap: o.stap };
    this.#klus.set(k, nieuw);
    void o.maak(s => { nieuw.stap = s; }).then(x => { nieuw.klaar = x; o.na(x); }, e => { console.error(`${this.#tekst.naam} mislukt:`, (e as Error).message); nieuw.fout = e instanceof HttpError ? e : new HttpError(502, 'graaf', this.#tekst.stuk); })
      // Haalt niemand het resultaat op, dan hoeft de klus niet te blijven staan; het resultaat zelf is bewaard.
      .then(() => { setTimeout(() => { if (this.#klus.get(k) === nieuw) this.#klus.delete(k); }, 60_000).unref(); });
    return { staat: 'bezig', stap: nieuw.stap };
  }
}
