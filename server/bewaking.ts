// Bewaking van wat de assistent schrijft. Deterministisch, zonder model. Naar indentia/effectgraaf assistant/src/guard.ts.
//  Verwijzingen   [tekst](werk:ID) blijft alleen staan als die bron in dit gesprek door een tool is teruggegeven.
//  controleer     elk getal in het antwoord moet in de gelezen gegevens of in de vraag staan (afronden mag).
import { LINK } from '../shared/zinnen.ts';
import type { Controle, Etiket } from '../shared/gesprek.ts';

export { LINK };

const SLEUTELS = '(?:bladzijde|uitspraak|werk|stelling|begrip|term|keten):[\\w./-]*\\w', RIJ = `${SLEUTELS}(?:\\s*[,;]\\s*${SLEUTELS})*`;
const KALE = new RegExp(`\\[(${RIJ})\\](?!\\()|(?<!\\])\\((${RIJ})\\)`, 'g');
/** Schrijft een model `[uitspraak:ID]` of `(uitspraak:ID; bladzijde:ID/3)` zonder linktekst, dan wordt dat alsnog een link; de tekst volgt later uit de bron. */
export const heleLinks = (t: string): string => t.replace(KALE, (_v, a?: string, b?: string) => `(${(a ?? b)!.split(/\s*[,;]\s*/).map(s => `[${s}](${s})`).join(', ')})`);

export class Verwijzingen {
  readonly #mag: Set<string>;
  /** Bronnen die de gebruiker uitzette: daarnaar kan het antwoord niet verwijzen, wat het model ook schrijft. */
  readonly #weg: (s: string) => boolean;
  #wacht = '';
  readonly gebruikt = new Set<string>();
  readonly vervallen = new Set<string>();
  constructor(mag: Iterable<string> = [], weg: (s: string) => boolean = () => false) { this.#mag = new Set(mag); this.#weg = weg; }
  sta(sleutels: Iterable<string>): void { for (const s of sleutels) this.#mag.add(s); }
  mag(s: string): boolean { return this.#mag.has(s) && !this.#weg(s); }
  get toegestaan(): string[] { return [...this.#mag]; }
  opnieuw(): void { this.#wacht = ''; this.gebruikt.clear(); this.vervallen.clear(); }

  schoon(t: string): string {
    return heleLinks(t).replace(LINK, (_v, tekst: string, doel: string) => {
      if (this.mag(doel)) { this.gebruikt.add(doel); return `[${tekst}](${doel})`; }
      this.vervallen.add(doel.slice(0, 160));
      return tekst === doel ? '' : tekst;
    }).replace(/ \((?:\s*,)*\s*\)/g, '');
  }
  /** Tekst uit de stroom. Een half geschreven link wordt vastgehouden tot hij af is. */
  stroom(deel: string): string {
    this.#wacht += deel;
    const b = this.#wacht.lastIndexOf('['), staart = b >= 0 ? this.#wacht.slice(b) : '';
    const vast = b >= 0 && !/\]\([^)]*\)/.test(staart) && !/\][^(]/.test(staart) && !staart.includes('\n\n') && staart.length < 600;
    const n = vast ? b : this.#wacht.length, klaar = this.#wacht.slice(0, n);
    this.#wacht = this.#wacht.slice(n);
    return this.schoon(klaar);
  }
  rest(): string { const t = this.schoon(this.#wacht); this.#wacht = ''; return t; }
}

const norm = (i: string, d?: string) => (d === undefined ? String(Number(i)) : `${Number(i)}.${d}`);
/** "1,32" → 1.32; "1.234" → 1.234 en 1234; "1.234,5" → 1234.5. */
export function lezingen(t: string): string[] {
  const p = t.split(/[.,]/), s = t.replace(/\d/g, '');
  if (p.length === 1) return [norm(p[0])];
  if (p.length === 2) return p[1].length === 3 && Number(p[0]) > 0 ? [norm(p[0], p[1]), norm(p.join(''))] : [norm(p[0], p[1])];
  if (p.slice(1).every(x => x.length === 3) && new Set(s).size === 1) return [norm(p.join(''))];
  if (p.slice(1, -1).every(x => x.length === 3) && s.at(-1) !== s[0]) return [norm(p.slice(0, -1).join(''), p.at(-1))];
  return p.map(x => norm(x));
}
/** Getallen zoals ze er staan, ook met de eenheid eraan vast (100m, 5.5MW). Een cijfer na een letter (A320, CO2), een rapportnummer (CR-2024-416) en een rangtelwoord (19e) tellen niet; beide kanten van een bereik (30-50) wel. */
export const getallenIn = (t: string): string[] => [...t.matchAll(/(?:(?<![A-Za-z0-9_-])|(?<=(?<![A-Za-z0-9_-])\d+(?:[.,]\d+)*-))\d+(?:[.,]\d+)*(?![0-9]|[.,]\d|(?:e|de|ste|er|D)\b)/g)].map(m => m[0]);

export class Getallen {
  readonly #exact = new Set<string>();
  readonly #waarden: number[] = [];
  constructor(teksten: Iterable<string>) { for (const t of teksten) for (const n of getallenIn(t)) for (const l of lezingen(n)) if (!this.#exact.has(l)) { this.#exact.add(l); this.#waarden.push(Number(l)); } }
  /** Gedekt: een gelezen getal is, op evenveel decimalen afgerond of afgekapt, gelijk aan dit getal. */
  gedekt(n: string): boolean {
    return lezingen(n).some(l => {
      if (this.#exact.has(l)) return true;
      const d = l.split('.')[1]?.length ?? 0, f = 10 ** d, doel = Number(l);
      return this.#waarden.some(w => Math.round(w * f) / f === doel || Math.trunc(w * f) / f === doel);
    });
  }
}
/** Niet meegeteld: linkdoelen, nummers van een lijst of kop, tekst tussen backticks, 100% en 0 tot en met 3 als telwoord. */
export function controleer(antwoord: string, gelezen: Iterable<string>, vraag: string, v: Pick<Verwijzingen, 'gebruikt' | 'vervallen'>, leesacties: number, tabellen = 0, alleenAangepast = false): Controle {
  const t = antwoord.replace(LINK, '$1').replace(/^\s*(?:#{1,6}\s*)?\d+[.)]\s/gm, ' ').replace(/`[^`\n]*`/g, ' ').replace(/\b100(?=\s?(?:%|procent))/g, ' ');
  const bron = new Getallen([...gelezen, vraag]), gevonden = [...new Set(getallenIn(t))].filter(n => !/^[0-3]$/.test(n)), niet = gevonden.filter(n => !bron.gedekt(n));
  const etiket: Etiket = !antwoord.trim() ? 'geen-antwoord' : !v.gebruikt.size ? (alleenAangepast && !niet.length && !v.vervallen.size ? 'aangepast' : !leesacties ? 'niets-gelezen' : tabellen && gevonden.length && !niet.length && !v.vervallen.size ? 'geteld' : 'zonder-verwijzing') : v.vervallen.size || niet.length ? 'deels' : 'onderbouwd';
  return { etiket, vervallen: v.vervallen.size, getallen: gevonden.length, nietGevonden: niet.slice(0, 12) };
}
