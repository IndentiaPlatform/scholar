// Samenhang binnen één publicatie en tussen publicaties, als knopen en randen uit de ontologie. Elke knoop heeft een klasse en een
// IRI, elke rand een eigenschap; dezelfde feiten staan in de graaf (rdf-map.ts). Niets hier komt uit een taalmodel, behalve de
// begrippen van Lexicon, en die zijn als zodanig te herkennen.
import type { Bewijs } from '../shared/types.ts';
import { gebiedVanBegrip, kortLabel } from '../shared/gebied.ts';
import { deelVan, type Hoofdstuk } from '../shared/opbouw.ts';
import { weegStelling } from '../shared/weeg.ts';
import type { Knoop, Rand, Samenhang } from '../shared/samenhang.ts';
import type { Gegevens } from './gegevens.ts';
import { ID_VAN } from './rdf-map.ts';
import { plat } from './tekst.ts';

const kort = (t: string, m = 90) => (t.length > m ? `${t.slice(0, m - 1).trimEnd()}…` : t);
class Bouw {
  readonly knopen = new Map<string, Knoop>(); readonly randen = new Map<string, Rand>(); readonly weg: Record<string, number> = {};
  readonly #G: Gegevens;
  constructor(G: Gegevens) { this.#G = G; }
  voeg(k: Knoop): string { if (!this.knopen.has(k.id)) this.knopen.set(k.id, k); return k.id; }
  rand(van: string, naar: string, soort: Rand['soort'], extra: Partial<Rand> = {}): void { const id = `${van}|${soort}|${naar}`; if (van !== naar && !this.randen.has(id)) this.randen.set(id, { id, van, naar, soort, ...extra }); }
  werk(id: string, midden = false): string { const w = this.#G.werk.get(id)!; return this.voeg({ id: `werk:${id}`, soort: 'publicatie', naam: w.titel, onder: `${w.instituut} ${w.jaar}`, iri: ID_VAN.werk(id), jaar: w.jaar, label: kortLabel(w), gebied: this.#G.zoeker.gebied(id), instituut: w.instituut, ...(midden ? { midden: true } : {}) }); }
  auteur(a: string): string { return this.voeg({ id: `auteur:${plat(a)}`, soort: 'auteur', naam: a, onder: `${this.#G.auteur.get(plat(a))?.werken.length ?? 1} publicaties`, iri: ID_VAN.naam(a) }); }
  begrip(b: string): string { const x = this.#G.begrip.get(b)!; return this.voeg({ id: `begrip:${b}`, soort: 'onderwerp', naam: x.nl, onder: x.en, iri: ID_VAN.begrip(b), gebied: gebiedVanBegrip(b) }); }
  term(t: string): string { const x = this.#G.term.get(t)!; return this.voeg({ id: `term:${t}`, soort: 'begrip', naam: x.nl, onder: `in ${x.in.length} ${x.in.length === 1 ? 'rapport' : 'rapporten'}`, iri: ID_VAN.term(t) }); }
  stelling(s: string): string { const x = this.#G.stelling.get(s)!; return this.voeg({ id: `stelling:${s}`, soort: 'stelling', naam: x.tekst, iri: ID_VAN.stelling(s), status: weegStelling(x).status }); }
  uit(): Samenhang { return { knopen: [...this.knopen.values()], randen: [...this.randen.values()].filter(r => this.knopen.has(r.van) && this.knopen.has(r.naar)), weggelaten: this.weg }; }
}
const bewijsVan = (G: Gegevens, werk: string): { stelling: string; b: Bewijs }[] => [...(G.inStelling.get(werk) ?? [])].flatMap(s => (G.stelling.get(s)?.bewijs ?? []).filter(b => b.werk === werk).map(b => ({ stelling: s, b })));

/** Eén publicatie van binnen: hoofdstukken, en welke begrippen, uitspraken en stellingen waar staan. */
export function binnen(G: Gegevens, id: string, ruim = false): Samenhang {
  const x = new Bouw(G), w = G.werk.get(id)!, m = x.werk(id, true), delen: Hoofdstuk[] = (G.opbouw[id] ?? []).filter(d => d.n === 1);
  const maxDeel = ruim ? 40 : 16, maxTerm = ruim ? 60 : 24, maxUit = ruim ? 40 : 16, toon = delen.slice(0, maxDeel), namen = new Map<Hoofdstuk, string>();
  if (delen.length > toon.length) x.weg.hoofdstuk = delen.length - toon.length;
  for (const d of toon) { const nr = delen.indexOf(d); namen.set(d, x.voeg({ id: `deel:${nr}`, soort: 'hoofdstuk', naam: d.t, onder: `vanaf p. ${d.p}`, iri: ID_VAN.deel(id, nr), pagina: d.p })); x.rand(m, `deel:${nr}`, 'bevat'); }
  // Alles hangt aan het hoofdstuk van zijn vindplaats. Zonder hoofdstuk, of zonder pagina, aan de publicatie zelf.
  const plek = (p: number) => { const d = p > 0 ? deelVan(toon, p) : undefined; return d ? namen.get(d)! : m; };
  const termen = (G.termenVan.get(id) ?? []).map(t => ({ t, v: t.in.find(v => v.werk === id)! })).sort((a, b) => Number(b.t.kern) - Number(a.t.kern) || Number(b.v.bepaling) - Number(a.v.bepaling) || b.v.aantal - a.v.aantal);
  if (termen.length > maxTerm) x.weg.begrip = termen.length - maxTerm;
  for (const { t, v } of termen.slice(0, maxTerm)) x.rand(plek(v.pagina), x.term(t.id), v.bepaling ? 'omschrijft' : 'noemt', { pagina: v.pagina, citaat: kort(v.citaat, 280) });
  const bewijs = bewijsVan(G, id), alBewijs = new Set(bewijs.map(b => b.b.uitspraak));
  const uitspraken = [...(G.uitsprakenVan.get(id) ?? [])].sort((a, b) => Number(alBewijs.has(b.id)) - Number(alBewijs.has(a.id)) || Number(b.getal) - Number(a.getal) || Number(b.stellig) - Number(a.stellig));
  const spraak = (u: { id: string; citaat: string; pagina: number }) => { const k = x.voeg({ id: `uitspraak:${u.id}`, soort: 'uitspraak', naam: kort(u.citaat, 220), onder: u.pagina ? `p. ${u.pagina}` : 'samenvatting', iri: ID_VAN.uitspraak(u.id), pagina: u.pagina }); x.rand(plek(u.pagina), k, 'zegt', { pagina: u.pagina }); return k; };
  for (const { stelling, b } of bewijs) x.rand(spraak({ id: b.uitspraak, citaat: b.citaat, pagina: b.pagina }), x.stelling(stelling), b.houding === 'steunt' ? 'steunt' : 'weerspreekt', { pagina: b.pagina, citaat: kort(b.citaat, 280) });
  for (const u of uitspraken.slice(0, maxUit)) spraak(u);
  if (uitspraken.length > maxUit) x.weg.uitspraak = uitspraken.filter(u => !x.knopen.has(`uitspraak:${u.id}`)).length;
  for (const b of w.begrippen ?? []) x.rand(m, x.begrip(b), 'gaat-over');
  for (const a of (w.auteurs ?? []).slice(0, 8)) x.rand(m, x.auteur(a), 'geschreven-door');
  if ((w.auteurs?.length ?? 0) > 8) x.weg.auteur = w.auteurs!.length - 8;
  return x.uit();
}

/** Waarom twee publicaties bij elkaar horen, met een gewicht: een gedeeld begrip telt zwaarder naarmate het zeldzamer is. */
async function buren(G: Gegevens, id: string): Promise<Map<string, number>> {
  const w = G.werk.get(id)!, s = new Map<string, number>(), plus = (v: string, n: number) => { if (v !== id && G.werk.has(v)) s.set(v, (s.get(v) ?? 0) + n); }, n = G.alle.length;
  for (const v of w.verwijst ?? []) plus(v, 8);
  for (const v of G.geciteerdDoor.get(id) ?? []) plus(v, 8);
  for (const v of w.versies ?? []) plus(v, 6);
  for (const st of G.inStelling.get(id) ?? []) for (const b of G.stelling.get(st)!.bewijs) plus(b.werk, 3);
  for (const t of G.termenVan.get(id) ?? []) if (t.in.length > 1 && t.in.length < 14) for (const v of t.in) plus(v.werk, Math.log(56 / t.in.length) * 0.5);
  for (const a of w.auteurs ?? []) { const l = G.auteur.get(plat(a))?.werken ?? []; for (const v of l) plus(v, l.length > 40 ? 0.6 : 1.8); }
  (await G.zoeker.verwant(id, 14)).forEach((v, i) => plus(v, 3 - i * 0.15));
  for (const b of w.begrippen ?? []) { const l = G.zoeker.werkenMet(b); if (l.length < 150) for (const v of l) plus(v, Math.log(n / l.length) * 0.2); }
  return s;
}
/** Legt de verbanden tussen een gegeven stel publicaties: rechtstreekse, en via een auteur, begrip, onderwerp of stelling die er minstens twee delen. */
function verbind(G: Gegevens, x: Bouw, ids: readonly string[], midden?: string, elkeStelling = false): void {
  const in_ = new Set(ids), deel = new Map<string, { soort: 'auteur' | 'term' | 'begrip' | 'stelling'; id: string; w: Set<string>; zwaar: number }>();
  const plus = (soort: 'auteur' | 'term' | 'begrip' | 'stelling', id: string, w: string, zwaar: number) => { const k = `${soort}:${id}`, d = deel.get(k); if (d) d.w.add(w); else deel.set(k, { soort, id, w: new Set([w]), zwaar }); };
  for (const id of ids) {
    const w = G.werk.get(id)!;
    for (const v of w.verwijst ?? []) if (in_.has(v)) x.rand(`werk:${id}`, `werk:${v}`, 'verwijst-naar');
    for (const v of w.versies ?? []) if (in_.has(v) && id < v) x.rand(`werk:${id}`, `werk:${v}`, 'versie-van');
    for (const a of w.auteurs ?? []) plus('auteur', plat(a), id, 3);
    for (const t of G.termenVan.get(id) ?? []) plus('term', t.id, id, t.in.length > 20 ? 0.6 : 2);
    for (const b of w.begrippen ?? []) plus('begrip', b, id, 1);
    for (const s of G.inStelling.get(id) ?? []) plus('stelling', s, id, 4);
  }
  const naam = new Map([...G.auteur.values()].map(a => [a.sleutel, a.naam]));
  const sterk = [...deel.values()].filter(d => d.w.size > 1 || (elkeStelling && d.soort === 'stelling')).sort((a, b) => Number(!!midden && b.w.has(midden)) - Number(!!midden && a.w.has(midden)) || b.zwaar * Math.min(b.w.size, 6) - a.zwaar * Math.min(a.w.size, 6) || (a.id < b.id ? -1 : 1));
  // Weinig publicaties op het scherm vraagt ook om weinig verbindende knopen; wie meer wil zien, kiest Toon meer.
  const max = elkeStelling ? { auteur: 0, term: 5, begrip: 6, stelling: 40 } : ids.length > 24 ? { auteur: 12, term: 18, begrip: 10, stelling: 14 } : { auteur: 6, term: 9, begrip: 6, stelling: 14 }, n = { auteur: 0, term: 0, begrip: 0, stelling: 0 };
  for (const d of sterk) {
    if (++n[d.soort] > max[d.soort]) { const s = d.soort === 'term' ? 'begrip' : d.soort === 'begrip' ? 'onderwerp' : d.soort; x.weg[s] = (x.weg[s] ?? 0) + 1; continue; }
    const k = d.soort === 'auteur' ? x.auteur(naam.get(d.id)!) : d.soort === 'term' ? x.term(d.id) : d.soort === 'begrip' ? x.begrip(d.id) : x.stelling(d.id);
    for (const w of d.w) {
      if (d.soort === 'stelling') { for (const b of G.stelling.get(d.id)!.bewijs) if (b.werk === w) x.rand(`werk:${w}`, k, b.houding === 'steunt' ? 'steunt' : 'weerspreekt', { pagina: b.pagina, citaat: kort(b.citaat, 280) }); }
      else if (d.soort === 'term') { const v = G.term.get(d.id)!.in.find(y => y.werk === w)!; x.rand(`werk:${w}`, k, v.bepaling ? 'omschrijft' : 'noemt', { pagina: v.pagina, citaat: kort(v.citaat, 280) }); }
      else x.rand(`werk:${w}`, k, d.soort === 'auteur' ? 'geschreven-door' : 'gaat-over');
    }
  }
}
/** Een publicatie en wat eromheen staat. */
export async function rondom(G: Gegevens, id: string, max = 14): Promise<Samenhang> {
  const x = new Bouw(G); x.werk(id, true);
  const [b, vw] = await Promise.all([buren(G, id), G.zoeker.verwant(id, 14)]);
  const alle = [...b].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)), l = alle.slice(0, max).map(([v]) => v), verwant = new Set(vw);
  for (const v of l) x.werk(v);
  verbind(G, x, [id, ...l], id);
  // Lijkt alleen de tekst op elkaar, dan staat dat er ook zo.
  for (const v of l) if (verwant.has(v) && ![...x.randen.values()].some(r => r.van === `werk:${v}` || r.naar === `werk:${v}`)) x.rand(`werk:${id}`, `werk:${v}`, 'lijkt-op');
  if (alle.length > l.length) x.weg.publicatie = alle.length - l.length;
  return x.uit();
}
/** De eerste treffers van een zoekvraag, en wat ze delen. */
export function tussen(G: Gegevens, ids: readonly string[], totaal: number, elkeStelling = false): Samenhang {
  const x = new Bouw(G); for (const v of ids) x.werk(v);
  verbind(G, x, ids, undefined, elkeStelling); if (totaal > ids.length) x.weg.publicatie = totaal - ids.length;
  return x.uit();
}
