// De wiki als gereedschap van de assistent: lezen, en een artikel als concept schrijven. Vastleggen doet de gebruiker met een
// klik, en op de pagina komt het pas als een beoordelaar het goedkeurt. Of een zin mag, zegt de wiki-motor; hier staat geen
// tweede versie van die regels.
import type { WikiConcept } from '../shared/gesprek.ts';
import { kaal, type Wiki, type Zin } from '../shared/wiki.ts';
import type { Uit, Werkruimte } from './gereedschap.ts';
import { onbekend, ongeldig } from './http.ts';
import { plat, tokens } from './tekst.ts';

export interface WikiArtikel { id?: string; titel: string; beschrijving: string; type: string; reden: string; secties: { kop: string; zinnen: { tekst: string; bronnen: { werk: string; pagina: number; citaat: string }[] }[] }[] }
export interface Uitslag { afgevallen: { tekst: string; reden: string }[] }
export interface WikiKijk { lees(): Promise<Wiki>; proef(a: WikiArtikel): Promise<Uitslag>; /** Hoe vaak een concept in deze beurt al terugging. */ teruggegeven: number }

const kijk = (w: Werkruimte): WikiKijk => { if (!w.wiki) throw onbekend('De wiki is hier niet beschikbaar.'); return w.wiki; };

export async function leesWiki(w: Werkruimte, p: { artikel?: string; vraag?: string }): Promise<Uit> {
  // Een publicatie die de gebruiker uitzette, telt ook hier niet mee: haar citaten niet, en een zin die alleen op haar rust evenmin.
  const k = await kijk(w).lees(), sleutels = new Set<string>();
  // Een citaat in de wiki heeft hetzelfde nummer als de uitspraak in Scholar. Staat de uitspraak er niet, dan blijft de publicatie over.
  const regel = (z: Zin) => ({ tekst: kaal(z.tekst), ...(z.stand === 'deels' ? { let_op: `Het citaat dekt deze zin deels. ${z.toelichting}` } : {}), citaten: z.claims.flatMap(c => {
    const x = k.claims[c];
    if (!x || w.zonder.has(x.werk)) return [];
    const u = x.iri.split('/').at(-1)!, heeft = w.G.uitspraak.has(u);
    if (heeft) sleutels.add(`uitspraak:${u}`);
    if (w.G.werk.has(x.werk)) sleutels.add(`werk:${x.werk}`);
    return [{ ...(heeft ? { uitspraak: u } : {}), werk: x.werk, pagina: x.pagina, citaat: x.citaat }];
  }) });
  if (p.artikel) {
    const id = p.artikel.replace(/^artikel:/, ''), a = k.paginas.find(x => x.id === id) ?? k.paginas.find(x => plat(x.titel) === plat(id));
    if (!a) throw onbekend(`Er is geen artikel "${id}". Lees de wiki zonder invoer voor de lijst.`);
    const claims = new Set(a.secties.flatMap(s => s.zinnen.flatMap(z => z.claims)));
    const data = { artikel: a.id, titel: a.titel, beschrijving: a.beschrijving, secties: a.secties.map(s => ({ kop: s.kop, zinnen: s.zinnen.map(regel).filter(z => z.citaten.length) })), tegenspraak: k.tegenspraken.filter(t => [...t.voor, ...t.tegen].some(c => claims.has(c))).map(t => ({ vraag: t.vraag, uitleg: t.uitleg })) };
    return { data, sleutels: [...sleutels], gevonden: a.secties.reduce((n, s) => n + s.zinnen.length, 0) };
  }
  if (p.vraag) {
    const t = tokens(p.vraag), gescoord = k.paginas.flatMap(a => a.secties.flatMap(s => s.zinnen.map(z => { const ts = new Set(tokens(`${a.titel} ${kaal(z.tekst)} ${z.claims.map(c => k.claims[c]?.citaat ?? '').join(' ')}`)); return { a, z, n: t.filter(x => ts.has(x)).length }; }))).filter(x => x.n > 0 && x.z.claims.some(c => k.claims[c] && !w.zonder.has(k.claims[c]!.werk))).sort((x, y) => y.n - x.n).slice(0, 20);
    return { data: gescoord.map(x => ({ artikel: x.a.id, ...regel(x.z) })), sleutels: [...sleutels], gevonden: gescoord.length };
  }
  return { data: { artikelen: k.paginas.map(a => ({ artikel: a.id, titel: a.titel, beschrijving: a.beschrijving, zinnen: a.secties.reduce((n, s) => n + s.zinnen.length, 0) })), nog_niet_geschreven: k.gewenst.map(g => g.titel), tegenspraak: k.tegenspraken.map(t => ({ vraag: t.vraag, uitleg: t.uitleg })) }, gevonden: k.paginas.length };
}

export interface Schrijfwens { titel: string; beschrijving: string; soort?: string; artikel?: string; toelichting?: string; vervangt?: string; secties: { kop: string; zinnen: { tekst: string; uitspraken: string[] }[] }[] }
export async function schrijfWikiArtikel(w: Werkruimte, p: Schrijfwens): Promise<Uit> {
  const poort = kijk(w), k = await poort.lees(), citaten: WikiConcept['citaten'] = {};
  if (p.vervangt && !w.resultaten.lees(p.vervangt)) throw onbekend(`Resultaat "${p.vervangt}" bestaat niet in dit gesprek.`);
  const doel = p.artikel?.replace(/^artikel:/, ''), bestaat = k.paginas.find(a => (doel ? a.id === doel : plat(a.titel) === plat(p.titel)));
  if (doel && !bestaat) throw onbekend(`Er is geen artikel "${doel}". Laat artikel weg voor een nieuw artikel.`);
  if (!doel && bestaat) throw ongeldig(`Er is al een artikel "${bestaat.titel}". Lees het met lees_wiki en geef artikel: "${bestaat.id}" op om het aan te vullen.`);
  const secties = p.secties.map(s => ({ kop: s.kop.trim(), zinnen: s.zinnen.map(z => ({ tekst: z.tekst.trim(), uitspraken: [...new Set(z.uitspraken.map(u => u.replace(/^uitspraak:/, '')))].map(id => {
    const u = w.G.uitspraak.get(id);
    if (!u || !w.v.mag(`uitspraak:${id}`)) throw ongeldig(`Uitspraak "${id}" is in dit gesprek niet gelezen. Zoek eerst met zoek_uitspraken.`);
    const x = w.G.werk.get(u.werk)!;
    citaten[id] = { werk: u.werk, pagina: u.pagina, citaat: u.citaat, taal: u.taal, bron: `${x.instituut} ${x.jaar}, ${x.titel}` };
    return id;
  }) })) }));
  const concept: WikiConcept = { ...(bestaat ? { artikel: bestaat.id } : {}), beschrijving: p.beschrijving.trim(), type: p.soort ?? 'Begrip', secties, citaten };
  const titel = bestaat?.titel ?? p.titel.trim(), { afgevallen } = await poort.proef(alsArtikel(titel, concept));
  if (afgevallen.length && poort.teruggegeven++ < 2) throw ongeldig(`Nog niet opgeslagen. De wiki weigert ${afgevallen.length === 1 ? 'deze zin' : 'deze zinnen'}: ${afgevallen.slice(0, 8).map(x => `"${x.tekst}": ${x.reden}`).join(' ')} Verbeter of schrap ze en stuur het hele artikel opnieuw.`);
  // Wat na twee keer herstellen nog niet mag, gaat niet mee: het zou bij het voorleggen toch afvallen.
  const weg = new Set(afgevallen.map(x => kaal(x.tekst)));
  concept.secties = secties.map(s => ({ ...s, zinnen: s.zinnen.filter(z => !weg.has(kaal(z.tekst).replace(/\s+/g, ' '))) })).filter(s => s.zinnen.length);
  if (!concept.secties.length) throw ongeldig('Er bleef geen zin over die de wiki aanneemt.');
  // Twee concepten over hetzelfde onderwerp naast elkaar helpen niemand: het nieuwe neemt de plaats van het oude in.
  const vervangt = p.vervangt ?? w.resultaten.lijst().find(x => x.soort === 'wiki' && plat(x.titel) === plat(titel))?.id;
  const r = w.resultaten.bewaar({ titel, toelichting: p.toelichting ?? '', ...(vervangt ? { vervangt } : {}), soort: 'wiki', concept });
  return { data: { resultaat: r.id, getoond: true, zinnen: concept.secties.reduce((n, s) => n + s.zinnen.length, 0), ...(weg.size ? { weggelaten: afgevallen } : {}), let_op: 'Dit is een concept. De gebruiker legt het voor met de knop eronder.' }, sleutels: [`resultaat:${r.id}`], resultaat: r };
}
/** Een concept in de vorm die de wiki-motor aanneemt. De motor zoekt elk citaat zelf nog een keer op. */
export const alsArtikel = (titel: string, c: WikiConcept): WikiArtikel => ({
  ...(c.artikel ? { id: c.artikel } : {}), titel, beschrijving: c.beschrijving, type: c.type, reden: 'Geschreven met de assistent van Scholar.',
  secties: c.secties.map(s => ({ kop: s.kop, zinnen: s.zinnen.map(z => ({ tekst: z.tekst, bronnen: z.uitspraken.map(u => { const { werk, pagina, citaat } = c.citaten[u]; return { werk, pagina, citaat }; }) })) })),
});
