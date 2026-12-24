// Kernpunten uit de volledige tekst van één document: de basis van een samenvatting. Voor de doorgewerkte rapporten draait dit vooraf
// (pipeline/kernpunten.ts); voor elk ander document op het moment dat iemand om een samenvatting vraagt (server/samenvatten.ts).
//   tekst in stukken van hele pagina's → punten met een letterlijk citaat → de computer keurt het citaat → een tweede ronde legt
//   elk punt naast zijn pagina → het model wijst de kern aan.
import type { Kernpunt } from '../shared/types.ts';
import { kaalTekst, keurPunten, OPDRACHT_KERN, OPDRACHT_PUNT_NAKIJKEN, OPDRACHT_PUNTEN } from './samenvatten.ts';

export interface Doorgelezen { punten: Kernpunt[]; /** Afgekeurd: geen citaat, een vreemd getal of niet wat er staat. */ weg: number; /** Pagina's waar het model op vastliep. */ gemist: number[] }
export type VraagModel = (opdracht: string, invoer: unknown, tokens: number) => Promise<unknown>;
/** Zoveel tekens per stuk. Bij een kort stuk zijn kleinere delen niet trager, en geven ze meer punten. */
const DEEL = 24_000, DEEL_KORT = 12_000, KORT = 60_000;

/** Een stuk waar het model op vastloopt, gaat in tweeën. */
async function lees(vraag: VraagModel, paginas: readonly string[], nrs: readonly number[]): Promise<Doorgelezen> {
  try { return { ...keurPunten(await vraag(OPDRACHT_PUNTEN, nrs.map(n => `=== pagina ${n} ===\n${paginas[n - 1]}`).join('\n\n'), 5000), n => paginas[n - 1]), gemist: [] }; }
  catch (e) {
    if (nrs.length === 1) { console.error(`kernpunten: pagina ${nrs[0]} niet gelezen: ${(e as Error).message}`); return { punten: [], weg: 0, gemist: [...nrs] }; }
    const m = Math.ceil(nrs.length / 2), [a, b] = await Promise.all([lees(vraag, paginas, nrs.slice(0, m)), lees(vraag, paginas, nrs.slice(m))]);
    return { punten: [...a.punten, ...b.punten], weg: a.weg + b.weg, gemist: [...a.gemist, ...b.gemist] };
  }
}
/** Tweede ronde: klopt elk punt met zijn pagina? Zonder oordeel vervalt een punt. */
async function kijkNa(vraag: VraagModel, paginas: readonly string[], punten: readonly Kernpunt[]): Promise<Kernpunt[]> {
  const per = new Map<number, Kernpunt[]>();
  for (const p of punten) per.set(p.pagina, [...(per.get(p.pagina) ?? []), p]);
  let mis = 0;
  const uit = (await Promise.all([...per].map(async ([n, l]) => {
    const j = (await vraag(OPDRACHT_PUNT_NAKIJKEN, { pagina: paginas[n - 1], punten: l.map((p, i) => ({ nr: i + 1, punt: p.tekst, citaat: p.citaat })) }, 900).catch(e => { console.error(`kernpunten: pagina ${n} niet nagekeken: ${(e as Error).message}`); mis++; return {}; })) as { oordeel?: { nr?: unknown; is?: unknown }[] };
    const is = new Map((Array.isArray(j.oordeel) ? j.oordeel : []).map(o => [Number(o?.nr), o?.is]));
    return l.flatMap((p, i): Kernpunt[] => (is.get(i + 1) === 'citaat' ? [p] : is.get(i + 1) === 'pagina' ? [{ ...p, ruim: true }] : []));
  }))).flat();
  if (mis > per.size / 2) throw new Error('het nakijken van de punten lukte niet');
  return uit;
}
/** Leest een heel document. Geeft een lege lijst als er geen punt overblijft. */
export async function leesDocument(vraag: VraagModel, paginas: readonly string[], meld: (stap: string) => void = () => {}): Promise<Doorgelezen> {
  const max = paginas.reduce((n, p) => n + p.length, 0) > KORT ? DEEL : DEEL_KORT, delen: number[][] = [[]];
  let n = 0, klaar = 0;
  paginas.forEach((t, i) => { if (t.length < 40) return; if (n && n + t.length > max) { delen.push([]); n = 0; } delen.at(-1)!.push(i + 1); n += t.length; });
  const vol = delen.filter(d => d.length), stand = () => meld(vol.length > 1 ? `Het hele document lezen, deel ${Math.min(klaar + 1, vol.length)} van ${vol.length}` : 'Het hele document lezen');
  stand();
  const uit = await Promise.all(vol.map(d => lees(vraag, paginas, d).finally(() => { klaar++; if (klaar < vol.length) stand(); }))), gezien = new Set<string>();
  const gekeurd = uit.flatMap(u => u.punten).filter(p => { const k = kaalTekst(p.citaat); return !gezien.has(k) && !!gezien.add(k); });
  if (gekeurd.length) meld(`${gekeurd.length} punten naast hun bladzijde leggen`);
  const punten = (await kijkNa(vraag, paginas, gekeurd)).sort((a, b) => a.pagina - b.pagina), weg = uit.reduce((s, u) => s + u.weg, 0) + gekeurd.length - punten.length, gemist = uit.flatMap(u => u.gemist);
  // Een storing is iets anders dan een document zonder inhoud.
  if (gemist.length > vol.flat().length / 2) throw new Error('het lezen van het document lukte niet');
  if (!punten.length) return { punten, weg, gemist };
  meld('De kern kiezen');
  const kies = punten.length <= 6 ? { kies: punten.map((_, i) => i + 1) } : (await vraag(OPDRACHT_KERN, { punten: punten.map((p, i) => ({ nr: i + 1, soort: p.soort, pagina: p.pagina, tekst: p.tekst })) }, 400)) as { kies?: unknown };
  const kern = new Set((Array.isArray(kies.kies) ? kies.kies : []).map(Number).filter(k => k >= 1 && k <= punten.length).slice(0, 16));
  if (!kern.size) throw new Error('geen kern gekozen');
  return { punten: punten.map((p, i) => (kern.has(i + 1) ? { ...p, kern: true } : p)), weg, gemist };
}
