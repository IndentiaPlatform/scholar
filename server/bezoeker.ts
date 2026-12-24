// Scholar is openbaar: wie niet is aangemeld, mag lezen, zoeken en vragen stellen. Zo'n bezoeker krijgt een willekeurig nummer
// in een ondertekend cookie. Daar hangen de gesprekken en de bibliotheek van die browser aan, en verder niets.
// Vragen aan een taalmodel kosten geld. Daarom telt het gebruik van bezoekers per netwerkadres en voor alle bezoekers samen.
// De tellers staan alleen in het geheugen, onder een hash van het adres. Het adres zelf wordt nergens bewaard.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.ts';

/** Staat bij bezoekers op de plek van de uitgever van de aanmelding. */
export const BEZOEKER = 'bezoeker';
/** Zo lang blijft staan wat een bezoeker maakt, gerekend vanaf de laatste wijziging. */
export const BEWAARDAGEN = 30;
export const COOKIE = '__Host-scholar-bezoeker';
export const isBezoeker = (sub: string) => sub.startsWith(`${BEZOEKER}:`);

export interface Bezoek { sub: string; /** Hash van het netwerkadres, voor de tellers. */ adres: string; /** Zet dit cookie: de browser had er nog geen. */ nieuw: boolean; cookie: string }

export class Bezoekers {
  readonly #sleutel: Buffer;
  constructor(geheim: Buffer) { this.#sleutel = createHmac('sha256', geheim).update('scholar-bezoeker').digest(); }
  #teken(id: string): string { return createHmac('sha256', this.#sleutel).update(id).digest('base64url'); }
  lees(cookies: string | undefined, ip: string | undefined): Bezoek {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{22})\\.([\\w-]{43})(?:;|$)`).exec(cookies ?? '');
    const echt = !!m && timingSafeEqual(Buffer.from(m[2]!), Buffer.from(this.#teken(m[1]!)));
    const id = echt ? m[1]! : randomBytes(16).toString('base64url');
    return { sub: `${BEZOEKER}:${id}`, adres: this.#teken(`adres ${netwerk(ip)}`).slice(0, 16), nieuw: !echt, cookie: `${COOKIE}=${id}.${this.#teken(id)}; Path=/; Max-Age=${BEWAARDAGEN * 86_400}; HttpOnly; Secure; SameSite=Lax` };
  }
}
/** Bij IPv6 krijgt een aansluiting een heel blok (/64); dat telt als één adres. */
export function netwerk(ip = ''): string {
  if (!ip.includes(':')) return ip;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1]!;
  const [voor = '', na] = ip.toLowerCase().split('::'), a = voor ? voor.split(':') : [], b = na ? na.split(':') : [];
  return [...a, ...(na === undefined ? [] : Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0')), ...b].slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
}

export type Soort = 'verzoek' | 'vraag' | 'vertaal' | 'samenvat' | 'sparql' | 'nieuw';
/** Per soort: hoeveel een netwerkadres per uur en per dag mag, en alle bezoekers samen per dag. Achter één adres zit soms een heel kantoor. */
const MAAT: Record<Soort, { uur: number; dag: number; samen: number; wat: string }> = {
  verzoek: { uur: 20_000, dag: 100_000, samen: Infinity, wat: 'verzoeken gedaan' },
  vraag: { uur: 60, dag: 200, samen: 600, wat: 'vragen aan de assistent gesteld' },
  vertaal: { uur: 300_000, dag: 1_000_000, samen: 6_000_000, wat: 'tekst vertaald' },
  samenvat: { uur: 40, dag: 120, samen: 500, wat: 'samenvattingen en effectketens gemaakt' },
  sparql: { uur: 200, dag: 1000, samen: 10_000, wat: 'vragen aan de graaf gesteld' },
  nieuw: { uur: 100, dag: 400, samen: 3000, wat: 'gesprekken begonnen' },
};
export class Grenzen {
  readonly #t = new Map<string, { n: number; tot: number }>();
  readonly #maat: typeof MAAT;
  #geruimd = 0;
  constructor(vragenPerDag = MAAT.vraag.samen) { this.#maat = { ...MAAT, vraag: { ...MAAT.vraag, samen: vragenPerDag } }; }
  /** Telt mee, of weigert zonder te tellen. */
  neem(soort: Soort, adres: string, n = 1, nu = Date.now()): void {
    const m = this.#maat[soort], uur = Math.floor(nu / 3_600_000), dag = Math.floor(nu / 86_400_000);
    if (nu - this.#geruimd > 600_000) { this.#geruimd = nu; for (const [k, v] of this.#t) if (v.tot <= nu) this.#t.delete(k); }
    const vak = [[`${soort}|${adres}|u${uur}`, m.uur, (uur + 1) * 3_600_000], [`${soort}|${adres}|d${dag}`, m.dag, (dag + 1) * 86_400_000], [`${soort}|d${dag}`, m.samen, (dag + 1) * 86_400_000]] as const;
    vak.forEach(([k, max], i) => {
      if ((this.#t.get(k)?.n ?? 0) + n > max) throw new HttpError(429, 'vol', i === 2 ? `Bezoekers hebben vandaag samen veel ${m.wat}; de grens voor vandaag is bereikt. Meld u aan om door te gaan, of kom morgen terug.` : `Vanaf uw netwerk zijn er ${i ? 'vandaag' : 'dit uur'} al veel ${m.wat}. Meld u aan om door te gaan, of probeer het ${i ? 'morgen' : 'over een uur'} opnieuw.`);
    });
    for (const [k, , tot] of vak) { const v = this.#t.get(k); if (v) v.n += n; else this.#t.set(k, { n, tot }); }
  }
}
/** Voor wat alleen kan als we weten wie u bent. */
export const eerstAanmelden = (wat: string) => new HttpError(403, 'aanmelden', `${wat} kan alleen als u bent aangemeld.`);
