// Het gereedschap van de assistent: gewone functies op het corpus, zonder model en zonder pakketten. Alles is alleen-lezen,
// op één ding na: een resultaat (grafiek, weergave, rapport, stelling) komt in het gesprek van de gebruiker zelf.
// Cijfers in een grafiek komen altijd uit een tabel die hier is gemaakt; het model kiest alleen wat er getoond wordt.
import type { Bewijs, Bieb, Houding, Kernpunt, KetenMaak, Kracht, Stelling, Term } from '../shared/types.ts';
import type { Cel, GrafiekSpec, Kolom, Resultaat, ResultaatKort, Tabel, Verwijzing, WeergaveBron } from '../shared/gesprek.ts';
import { GRAFIEKEN } from '../shared/gesprek.ts';
import { INSTITUUT } from '../shared/uitgever.ts';
import { apa } from '../shared/citeer.ts';
import { beoordeel, kernVan } from '../shared/keten.ts';
import { soortVan } from '../shared/soort.ts';
import { selecteer, tijdlijn, weegBewijs, weegStelling } from '../shared/weeg.ts';
import { controleer, Getallen, type Verwijzingen } from './bewaking.ts';
import type { Gegevens } from './gegevens.ts';
import type { Graaf } from './graaf.ts';
import type { WikiKijk } from './gereedschap-wiki.ts';
import type { BronTekst } from './nakijken.ts';
import type { Deelvraag, Passage, Passages } from './passages.ts';
import { onbekend, ongeldig } from './http.ts';
import { ID_VAN } from './rdf-map.ts';
import { plat, tokens } from './tekst.ts';
import { kortTerm, zoekTermen } from './termen.ts';
import { bereken, tel, verbanden, type BerekenVraag, type TelFilter, type TelVraag } from './telling.ts';

export type NieuweTabel = Omit<Tabel, 'id'>;
/** Alleen de vier soorten, zonder de velden die de server invult. */
export type NieuwResultaat = Resultaat extends infer R ? R extends Resultaat ? Omit<R, 'id' | 'op' | 'beurt'> : never : never;
export interface Werkruimte {
  G: Gegevens; graaf: Pick<Graaf, 'sparql'>;
  /** Stellingen van de redactie en van gebruikers, zonder namen. */
  stellingen(): Stelling[];
  groep(werk: string): string;
  bieb(): Bieb;
  /** Namen van gebruikers: die gaan niet naar het taalmodel. */
  namen(): Iterable<string>;
  /** De volledige tekst van de gelezen rapporten, te doorzoeken op betekenis. */
  passages: Passages;
  document?: OpenDocument;
  /** Publicaties die de gebruiker voor deze vraag heeft uitgezet. */
  zonder: ReadonlySet<string>;
  tabellen: { lees(id: string): Tabel | undefined; bewaar(t: NieuweTabel): Tabel };
  /** De tabellen die in deze beurt zijn gemaakt, als tekst: voor het nakijken van zinnen over tellingen. */
  tabellenVanNu(): string[];
  resultaten: { lees(id: string): Resultaat | undefined; bron(id: string): WeergaveBron | undefined; bewaar(r: NieuwResultaat, bron?: WeergaveBron): Resultaat; lijst(): ResultaatKort[] };
  /** De effectketen uit deze publicaties; maakt hem als hij er nog niet is. */
  keten(ids: string[], stop?: AbortSignal): Promise<KetenMaak>;
  v: Verwijzingen; gelezen: string[]; vraag: string;
  /** Omvang van het corpus in woorden; die getallen mag een rapport noemen. */
  korpus: string;
  /** De wiki zoals deze gebruiker haar mag zien. Ontbreekt als de wiki uit staat of de gebruiker er niet bij mag. */
  wiki?: WikiKijk;
  /** Hoe vaak een rapport in deze beurt al is teruggegeven om getallen te herstellen. */
  teruggegeven: number;
}
/** Het document dat de gebruiker open heeft en waar het gesprek over gaat. */
export interface OpenDocument {
  id: string; /** Tekst per bladzijde. */ paginas: string[]; /** De bladzijde die in beeld staat. */ pagina?: number; /** Nagekeken kernpunten, als het document eerder is samengevat. */ kern: readonly Kernpunt[];
  /** Wat het model in deze beurt van het document kreeg. Telt als gelezen, maar gaat niet mee in het bewaarde gesprek. */
  getoond: string[];
}
export interface Uit { data: unknown; sleutels?: string[]; gevonden?: number; resultaat?: Resultaat }

const kortWerk = (w: Werkruimte, id: string) => { const x = w.G.werk.get(id)!; return { id, titel: x.titel, jaar: x.jaar, instituut: x.instituut }; };
const moet = <T>(x: T | undefined, wat: string): T => { if (x === undefined) throw onbekend(`${wat} bestaat niet. Zoek eerst en neem het id letterlijk over.`); return x; };
const stil = (s: string) => s.replace(/^(bladzijde|werk|uitspraak|stelling|begrip|term|keten):/, '');
const UITGEZET = 'De gebruiker heeft deze publicatie voor deze vraag uitgezet. Gebruik haar niet.';
/** Een publicatie die bestaat en niet is uitgezet. */
const moetWerk = (w: Werkruimte, id: string) => { const x = moet(w.G.werk.get(id), `Publicatie "${id}"`); if (w.zonder.has(id)) throw ongeldig(UITGEZET); return x; };
/** Het werk achter een sleutel, of niets bij een stelling, begrip of keten. */
export function werkVan(G: Gegevens, sleutel: string): string | undefined {
  const i = sleutel.indexOf(':'), soort = sleutel.slice(0, i), id = sleutel.slice(i + 1);
  return soort === 'werk' ? id : soort === 'bladzijde' ? id.slice(0, id.lastIndexOf('/')) : soort === 'uitspraak' ? G.uitspraak.get(id)?.werk : undefined;
}
/** Waarmee het model naar een passage verwijst: de bladzijde, of de publicatie als het om titel en samenvatting gaat. */
export const sleutelVan = (p: Pick<Passage, 'werk' | 'pagina'>): string => (p.pagina ? `bladzijde:${p.werk}/${p.pagina}` : `werk:${p.werk}`);

// ---- lezen
export interface PassageVraag { vragen: Deelvraag[]; publicaties?: string[]; instituut?: string[]; van?: number; tot?: number; maximaal?: number }
/** Zoekt op betekenis in de volledige tekst van de gelezen rapporten en in titel en samenvatting van de rest. Bij `publicaties` komt van elk genoemd document de volledige tekst erbij. */
export async function zoekPassages(w: Werkruimte, p: PassageVraag, stop?: AbortSignal): Promise<Uit> {
  const werken = p.publicaties?.map(stil); for (const x of werken ?? []) moetWerk(w, x);
  const erbij = await Promise.all((werken ?? []).map(x => w.passages.haalBij(x)));
  if (!w.passages.doorzoekbaar && !erbij.some(Boolean)) throw ongeldig('Zoeken in de volledige teksten is nu niet beschikbaar. Gebruik zoek_uitspraken en zoek_publicaties.');
  const r = await w.passages.zoek(p.vragen.slice(0, 4), Math.min(p.maximaal ?? 10, 16), { werken, instituut: p.instituut, van: p.van, tot: p.tot, zonder: w.zonder }, stop);
  return {
    gevonden: r.passages.length, sleutels: r.passages.flatMap(x => [sleutelVan(x), `werk:${x.werk}`]),
    data: { ...(r.hoe === 'woorden' ? { let_op: 'Zoeken op betekenis werkte nu niet; dit is gevonden op woorden.' } : {}), ...(erbij.some(x => !x) ? { let_op: 'Niet van elke gevraagde publicatie heeft Scholar de volledige tekst; daarvan is alleen titel en samenvatting doorzocht.' } : {}),
      passages: r.passages.map(x => ({ bron: sleutelVan(x), ...passageKop(w, x), tekst: x.tekst })) },
  };
}
const passageKop = (w: Werkruimte, x: Passage) => { const k = w.G.werk.get(x.werk)!; return { titel: k.titel, instituut: k.instituut, jaar: k.jaar, ...(x.pagina ? {} : { dit_is: k.samenvatting ? 'titel en samenvatting' : 'alleen de titel' }) }; };
const aantalPaginas = (G: Gegevens, id: string): number => G.documenten.get(id)?.paginas ?? G.werk.get(id)?.paginas ?? 0;
/** Een paar bladzijden achter elkaar, voor de context rond een passage. */
export async function leesBladzijden(w: Werkruimte, p: { publicatie: string; van: number; tot?: number }): Promise<Uit> {
  const id = stil(p.publicatie).replace(/\/\d+$/, ''), paginas = aantalPaginas(w.G, moetWerk(w, id).id);
  if (!await w.passages.haalBij(id)) throw ongeldig('Van deze publicatie heeft Scholar de volledige tekst niet. Gebruik lees_publicatie voor de samenvatting.');
  const l = Array.from({ length: Math.min(4, Math.max(1, (p.tot ?? p.van) - p.van + 1)) }, (_, i) => p.van + i).map(n => ({ n, tekst: w.passages.blad(id, n) })).filter(b => b.tekst);
  if (!l.length) throw onbekend(`Bladzijde ${p.van} is leeg of bestaat niet; het rapport heeft ${paginas || 'een onbekend aantal'} bladzijden.`);
  return { gevonden: l.length, sleutels: [`werk:${id}`, ...l.map(b => `bladzijde:${id}/${b.n}`)], data: { ...kortWerk(w, id), paginas, bladzijden: l.map(b => ({ bron: `bladzijde:${id}/${b.n}`, tekst: b.tekst!.slice(0, 4500) })) } };
}
export interface ZoekVraag { vraag: string; instituut?: string[]; soort?: string[]; begrip?: string[]; van?: number; tot?: number; alleen_volledig?: boolean; nieuwste_eerst?: boolean; maximaal?: number; als_tabel?: string }
export async function zoekPublicaties(w: Werkruimte, p: ZoekVraag): Promise<Uit> {
  const zoek = (perPagina: number, pagina = 1) => w.G.zoeker.zoek({ q: p.vraag, instituut: p.instituut, soort: p.soort, begrip: p.begrip, van: p.van, tot: p.tot, volledig: p.alleen_volledig, sorteer: p.nieuwste_eerst ? 'datum' : 'relevantie', perPagina, pagina });
  if (p.als_tabel) {
    const max = Math.min(p.maximaal ?? 500, 500), l = (await Promise.all([1, 2, 3, 4, 5].map(n => ((n - 1) * 100 < max ? zoek(100, n) : Promise.resolve(undefined))))).flatMap(z => z?.treffers ?? []).filter(t => !w.zonder.has(t.werk.id)).slice(0, max), totaal = (await zoek(1)).totaal;
    const u = bewaar(w, { titel: p.als_tabel, kolommen: [...['titel', 'instituut', 'soort', 'auteurs'].map((naam): Kolom => ({ naam, type: 'tekst' })), ...['jaar', 'uitspraken', 'geciteerd door'].map((naam): Kolom => ({ naam, type: 'getal' })), { naam: 'werk', type: 'tekst' }], rijen: l.map(t => [t.werk.titel, t.werk.instituut, t.werk.soort, t.werk.auteurs.join('; '), t.werk.jaar, t.werk.uitspraken, t.werk.geciteerdDoor ?? 0, `werk:${t.werk.id}`]), afgekapt: totaal > l.length, herkomst: 'corpus', bron: `Gezocht op "${p.vraag}": ${l.length} van ${totaal} publicaties` });
    return { ...u, sleutels: l.map(t => `werk:${t.werk.id}`) };
  }
  const a = await zoek(Math.min(p.maximaal ?? 12, 30));
  a.treffers = a.treffers.filter(t => !w.zonder.has(t.werk.id));
  const tekst = (s: { t: string }[]) => s.map(x => x.t).join('');
  return {
    gevonden: a.totaal, sleutels: a.treffers.map(t => `werk:${t.werk.id}`),
    data: {
      totaal: a.totaal, ...(a.verruimd ? { let_op: 'Geen publicatie bevat alle woorden; dit komt het dichtst in de buurt.' } : {}),
      ...(a.uitgebreid.length ? { ook_gezocht_op: a.uitgebreid.map(u => `${u.naam}: ${u.woorden.join(', ')}`) } : {}),
      treffers: a.treffers.map(t => ({ id: t.werk.id, titel: t.werk.titel, jaar: t.werk.jaar, instituut: t.werk.instituut, soort: t.werk.soort, auteurs: t.werk.auteurs.slice(0, 3), fragment: tekst(t.fragment).slice(0, 260), uitspraken: t.werk.uitspraken, tekst_te_lezen: w.passages.leesbaar(t.werk.id), ...(t.werk.geciteerdDoor ? { geciteerd_door: t.werk.geciteerdDoor } : {}) })),
      verdeling: { instituut: a.facetten.instituut.map(f => `${f.naam}: ${f.aantal}`), soort: a.facetten.soort.map(f => `${f.naam}: ${f.aantal}`), begrip: a.facetten.begrip.slice(0, 8).map(f => `${f.id}: ${f.aantal}`) },
      ...(a.jaren.length ? { jaren: `${a.jaren[0].jaar} tot en met ${a.jaren.at(-1)!.jaar}` } : {}),
    },
  };
}
const uitspraakUit = (w: Werkruimte, id: string) => { const u = w.G.uitspraak.get(id)!; return { id, citaat: u.citaat, pagina: u.pagina || 'samenvatting', soort: u.soort, ...(u.stellig ? {} : { met_voorbehoud: true }) }; };
export function leesPublicatie(w: Werkruimte, p: { id: string }): Uit {
  const id = stil(p.id).replace(/\/\d+$/, ''), x = moetWerk(w, id), gelezen = w.G.gelezen.get(id), termen = (w.G.termenVan.get(id) ?? []).filter(t => t.kern).map(t => kortTerm(t, id)).sort((a, b) => b.aantal - a.aantal).slice(0, 15), u = w.G.uitsprakenVan.get(id) ?? [], st = [...(w.G.inStelling.get(id) ?? [])], door = w.G.geciteerdDoor.get(id) ?? [];
  return {
    gevonden: u.length, sleutels: [`werk:${id}`, ...u.slice(0, 45).map(y => `uitspraak:${y.id}`), ...st.map(s => `stelling:${s}`), ...[...(x.verwijst ?? []), ...door, ...(x.versies ?? [])].map(y => `werk:${y}`), ...termen.map(t => `term:${t.id}`)],
    data: {
      id, verwijzing: apa(x), samenvatting: x.samenvatting?.slice(0, 2500) ?? 'geen samenvatting beschikbaar', begrippen: x.begrippen ?? [], tekst_te_lezen: w.passages.leesbaar(id), ...(aantalPaginas(w.G, id) ? { paginas: aantalPaginas(w.G, id) } : {}),
      uitspraken: u.slice(0, 45).map(y => uitspraakUit(w, y.id)), ...(u.length > 45 ? { let_op: `Er zijn ${u.length} uitspraken; dit zijn de eerste 45. Zoek gericht met zoek_uitspraken.` } : {}),
      in_stellingen: st.map(s => ({ id: s, tekst: w.G.stelling.get(s)!.tekst })), verwijst_naar: (x.verwijst ?? []).slice(0, 15).map(y => kortWerk(w, y)), geciteerd_door: door.slice(0, 15).map(y => kortWerk(w, y)), andere_versies: (x.versies ?? []).map(y => kortWerk(w, y)),
      ...(gelezen ? { metadata_in_het_document: Object.fromEntries(gelezen.velden.map(v => [v.naam, v.waarde.slice(0, 300)])), begrippen_in_het_rapport: termen.map(t => ({ id: t.id, begrip: t.nl, uitleg: t.uitleg.slice(0, 200), uitleg_is: UITLEG[t.soort] })) } : {}),
    },
  };
}
const UITSPRAAK_KOLOMMEN: Kolom[] = ['citaat', 'soort', 'instituut', 'publicatie', 'uitspraak', 'werk'].map((naam): Kolom => ({ naam, type: 'tekst' })).toSpliced(3, 0, { naam: 'jaar', type: 'getal' }, { naam: 'pagina', type: 'getal' });
export async function zoekUitspraken(w: Werkruimte, p: { vraag: string; soort?: string[]; instituut?: string[]; maximaal?: number; als_tabel?: string; bij?: string }): Promise<Uit> {
  if (p.als_tabel) {
    const eerder = p.bij ? moet(w.tabellen.lees(p.bij), `Tabel "${p.bij}"`) : undefined;
    if (eerder && eerder.kolommen.map(k => k.naam).join() !== UITSPRAAK_KOLOMMEN.map(k => k.naam).join()) throw ongeldig(`${p.bij} is geen tabel met uitspraken uit deze tool.`);
    const a = await w.G.zoeker.zoekUitspraken(p.vraag, { soort: p.soort, instituut: p.instituut, max: Math.min(p.maximaal ?? 60, 200) }), al = new Set(eerder?.rijen.map(r => r[6]));
    const rijen = [...(eerder?.rijen ?? []), ...a.treffers.filter(t => !al.has(`uitspraak:${t.uitspraak.id}`) && !w.zonder.has(t.werk.id)).map(({ uitspraak: u, werk: k }): Cel[] => [u.citaat, u.soort, k.instituut, k.jaar, u.pagina || null, k.titel, `uitspraak:${u.id}`, `werk:${k.id}`])];
    return { ...bewaar(w, { titel: p.als_tabel, kolommen: UITSPRAAK_KOLOMMEN, rijen, afgekapt: a.totaal > a.treffers.length, herkomst: 'citaten', bron: `${eerder ? `${eerder.bron}; aangevuld met` : 'Uitspraken gevonden met'} "${p.vraag}"` }), sleutels: rijen.flatMap(r => [String(r[6]), String(r[7])]) };
  }
  const a = await w.G.zoeker.zoekUitspraken(p.vraag, { soort: p.soort, instituut: p.instituut, max: Math.min(p.maximaal ?? 20, 40) });
  a.treffers = a.treffers.filter(t => !w.zonder.has(t.werk.id));
  return { gevonden: a.totaal, sleutels: a.treffers.flatMap(t => [`uitspraak:${t.uitspraak.id}`, `werk:${t.werk.id}`]), data: { totaal: a.totaal, uitspraken: a.treffers.map(t => ({ ...uitspraakUit(w, t.uitspraak.id), werk: kortWerk(w, t.werk.id) })) } };
}
/** Zet de gebruiker een publicatie uit, dan weegt een stelling zonder dat bewijs. */
const zonderBronnen = (s: Stelling, weg: ReadonlySet<string>): Stelling => (weg.size && s.bewijs.some(b => weg.has(b.werk)) ? { ...s, bewijs: s.bewijs.filter(b => !weg.has(b.werk)) } : s);
export function leesStelling(w: Werkruimte, p: { id?: string }): Uit {
  const alle = w.stellingen();
  if (!p.id) return { gevonden: alle.length, sleutels: alle.map(s => `stelling:${s.id}`), data: alle.map(s => { const x = weegStelling(zonderBronnen(s, w.zonder)); return { id: s.id, stelling: s.tekst, thema: s.thema, status: x.status, steun: x.steun, tegenspraak: x.tegen, onafhankelijke_bronnen: x.groepen }; }) };
  const id = stil(p.id), s = zonderBronnen(moet(alle.find(x => x.id === id), `Stelling "${id}"`), w.zonder), x = weegStelling(s);
  return {
    gevonden: s.bewijs.length, sleutels: [`stelling:${id}`, ...s.bewijs.flatMap(b => [`werk:${b.werk}`, `uitspraak:${b.uitspraak}`])],
    data: {
      id, stelling: s.tekst, kern: s.kern, status: x.status, steun: x.steun, tegenspraak: x.tegen, onafhankelijke_bronnen: x.groepen,
      bewijs: x.bewijs.map(({ bewijs: b, reden }) => ({ uitspraak: b.uitspraak, citaat: b.citaat, pagina: b.pagina, werk: kortWerk(w, b.werk), houding: b.houding, kracht: b.kracht, brongroep: b.groep, telt: reden === 'telt' ? 'ja' : `nee: ${reden}`, ...(b.let_op ? { let_op: b.let_op } : {}) })),
      status_door_de_jaren: tijdlijn(s.bewijs).map(t => `${t.jaar}: ${t.status} (steun ${t.steun}, tegen ${t.tegen})`),
    },
  };
}
/** Een keten uit gekozen publicaties. Ligt hij er nog niet, dan maakt Scholar hem nu; dat duurt meestal minder dan een halve minuut. */
export async function maakKeten(w: Werkruimte, p: { publicaties: string[] }, stop?: AbortSignal): Promise<Uit> {
  const ids = [...new Set(p.publicaties.map(stil))].slice(0, KETEN_MAX);
  if (ids.some(id => w.zonder.has(id))) throw ongeldig(UITGEZET);
  const g = await w.keten(ids, stop);
  if (!g.keten) return { gevonden: 0, data: { geen_keten: g.reden } };
  const uit = leesKeten(w, { id: `keten:${g.werken.join('/')}` }, g);
  return { ...uit, data: { let_op: 'Een taalmodel haalde deze keten uit de publicaties; de rekenkern gaf het oordeel. Zeg dat erbij, en link één keer naar de hele keten: [effectketen](keten:' + g.werken.join('/') + ').', ...(g.stil.length ? { niets_gevonden_in: g.stil } : {}), ...(uit.data as object) } };
}
/** Zoveel publicaties mag de assistent in één keten zetten. */
export const KETEN_MAX = 8;
/** `keten:a/b` is de keten uit de publicaties a en b. */
const ketenWerken = (G: Gegevens, id: string): string[] | undefined => { const l = id.split('/'); return l.every(x => G.werk.has(x)) ? l : undefined; };
export function leesKeten(w: Werkruimte, p: { id?: string }, gemaakt?: KetenMaak): Uit {
  const l = w.G.d.ketens.ketens;
  if (!p.id) return { gevonden: l.length, sleutels: l.map(k => `keten:${k.id}`), data: l.map(k => ({ id: k.id, titel: k.titel, doel: k.doel, kern: k.kern })) };
  const id = stil(p.id), k = gemaakt?.keten ?? moet(l.find(x => x.id === id), `Effectketen "${id}"`), o = beoordeel(k, w.G.stelling);
  const h = new Map(o.uitslag.hypotheses.map(x => [x.id, x]));
  const bron = (b: Bewijs) => ({ ...(gemaakt ? { bron: b.pagina ? `bladzijde:${b.werk}/${b.pagina}` : `werk:${b.werk}`, soort: b.aard } : { uitspraak: b.uitspraak }), citaat: b.citaat, ...(gemaakt ? {} : { pagina: b.pagina, werk: kortWerk(w, b.werk), kracht: b.kracht }), houding: b.houding, ...(w.zonder.has(b.werk) ? { let_op: UITGEZET } : {}) });
  // Van een gemaakte keten gaat alleen mee wat telt, hoogstens drie per bewering; de rest is geteld. Anders past een keten uit acht publicaties niet in één antwoord.
  const drie = (l?: Bewijs[]) => { if (!gemaakt) return { bewijs: l?.map(bron) }; const telt = (l ?? []).filter(b => b.telt !== false), mee = telt.slice(0, 3), over = (l ?? []).length - mee.length; return { bewijs: mee.map(b => bron(b)), ...(over ? { nog: `${over} citaten die niet meetellen of hetzelfde zeggen` } : {}) }; };
  const alleBewijs = [...k.hypothesen, ...k.aannames].flatMap(x => x.bewijs ?? []);
  return {
    gevonden: k.hypothesen.length, sleutels: [`keten:${id}`, ...[...k.hypothesen, ...k.aannames].flatMap(x => (x.stelling ? [`stelling:${x.stelling}`] : [])), ...alleBewijs.flatMap(b => [`werk:${b.werk}`, gemaakt ? `bladzijde:${b.werk}/${b.pagina}` : `uitspraak:${b.uitspraak}`]), ...k.indicatoren.flatMap(i => i.waarden.map(v => `werk:${v.werk}`))],
    data: {
      id, ...(gemaakt ? { publicaties: gemaakt.werken.map(x => ({ id: x, ...(kortWerk(w, x) as object) })) } : {}), titel: k.titel, doel: k.doel, kern: gemaakt ? kernVan(k, o, gemaakt.werken.length - gemaakt.basis.niets.length) : k.kern, maatregelen: k.activiteiten.map(a => ({ tekst: a.tekst, jaar: a.jaar })),
      effecten: k.effecten.map(e => ({ tekst: e.tekst, oordeel: o.effecten.get(e.id)?.kop, uitleg: o.effecten.get(e.id)?.uitleg })),
      hypothesen: k.hypothesen.map(x => ({ tekst: x.tekst, soort: x.soort === 'alternatief' ? 'andere verklaring' : 'hypothese', status: h.get(x.id)?.status, stelling: x.stelling, rust_op_aannames: x.aannames.map(a => k.aannames.find(y => y.id === a)?.tekst), ...drie(x.bewijs) })),
      aannames: k.aannames.map(a => ({ tekst: a.tekst, status: o.aannames.get(a.id)?.status, stelling: a.stelling, ...drie(a.bewijs) })),
      indicatoren: k.indicatoren.map(i => ({ tekst: i.tekst, eenheid: i.eenheid, soort: i.soort === 'model' ? 'modeluitkomst, geen meting' : 'meting', waarden: i.waarden.map(v => ({ label: v.label, waarde: v.waarde, ...(gemaakt ? { bron: v.pagina ? `bladzijde:${v.werk}/${v.pagina}` : `werk:${v.werk}` } : { werk: v.werk, pagina: v.pagina, citaat: v.citaat }) })) })),
      besluiten: k.besluiten.map(x => x.tekst), lessen: k.lessen.map(x => x.tekst),
    },
  };
}
export function leesBegrip(w: Werkruimte, p: { id?: string }): Uit {
  if (!p.id) return { gevonden: w.G.d.begrippen.length, sleutels: w.G.d.begrippen.map(b => `begrip:${b.id}`), data: w.G.d.begrippen.map(b => `${b.id}: ${b.nl}${b.ruimer ? ` (valt onder ${b.ruimer})` : ''}, ${w.G.zoeker.werkenMet(b.id).length} publicaties`) };
  const id = stil(p.id), vast = w.G.begrip.get(id) ?? w.G.d.begrippen.find(x => plat(x.nl) === plat(id) || plat(x.en) === plat(id));
  if (!vast) {
    // Geen begrip uit de vaste lijst, wel een uit de rapporten: dan alles wat de rapporten erover zeggen.
    const t = w.G.term.get(id) ?? w.G.u.termen.find(x => [x.nl, x.en, x.afkorting].some(n => n && plat(n) === plat(id)));
    if (t) return { gevonden: t.in.length, sleutels: termSleutels(t), data: { let_op: 'Dit begrip komt uit de rapporten en staat niet in de vaste begrippenlijst.', ...termData(w, t, 12) } };
  }
  const b = moet(vast, `Begrip "${id}"`), ids = w.G.zoeker.werkenMet(b.id);
  const smaller = w.G.d.begrippen.filter(x => x.ruimer === b.id), st = w.stellingen().filter(s => s.begrippen.includes(b.id));
  return {
    gevonden: ids.length, sleutels: [`begrip:${b.id}`, ...[b.ruimer, ...b.verwant, ...smaller.map(x => x.id)].filter(x => !!x).map(x => `begrip:${x}`), ...st.map(s => `stelling:${s.id}`)],
    data: { id: b.id, nederlands: b.nl, engels: b.en, ook: b.ook, ruimer: b.ruimer, smaller: smaller.map(x => x.id), verwant: b.verwant, publicaties: ids.length, stellingen: st.map(s => ({ id: s.id, stelling: s.tekst })) },
  };
}
const UITLEG = { letterlijk: 'letterlijke zin uit het rapport', model: 'omschrijving door een taalmodel, geen citaat', zin: 'zin waarin het begrip voorkomt', genoemd: 'alleen genoemd, zonder uitleg' } as const;
const termSleutels = (t: Term): string[] => [`term:${t.id}`, ...t.in.map(v => `werk:${v.werk}`), ...(t.begrip ? [`begrip:${t.begrip}`] : [])];
const termData = (w: Werkruimte, t: Term, max: number) => ({
  id: t.id, begrip: t.nl, ...(t.en ? { engels: t.en } : {}), ...(t.afkorting ? { afkorting: t.afkorting } : {}), rapporten: t.in.length, ...(t.begrip ? { vast_begrip: t.begrip } : {}),
  in: t.in.filter(v => !w.zonder.has(v.werk)).slice(0, max).map(v => ({ werk: kortWerk(w, v.werk), pagina: v.pagina, citaat: v.citaat, citaat_is_definitie: v.bepaling, ...(v.omschrijving ? { omschrijving_door_taalmodel: v.omschrijving } : {}), keer_genoemd: v.aantal })),
});
/** Begrippen die Lexicon in de rapporten vond, met per rapport de vindplaats. */
export function zoekBegrippen(w: Werkruimte, p: { vraag?: string; publicatie?: string; alleen?: 'letterlijk' | 'meer' | 'afkorting'; maximaal?: number; als_tabel?: string }): Uit {
  const werk = p.publicatie ? stil(p.publicatie) : undefined;
  if (werk) moet(w.G.gelezen.get(werk), `Begrippen van publicatie "${werk}"`);
  const a = zoekTermen(w.G, { q: p.vraag, werk, alleen: p.alleen, alles: !!werk || !!p.alleen, volgorde: 'rapporten', per: p.als_tabel ? Math.min(p.maximaal ?? 200, 500) : Math.min(p.maximaal ?? 12, 25) }), l = a.termen.map(t => w.G.term.get(t.id)!);
  if (p.als_tabel) {
    const rijen = l.flatMap(t => t.in.filter(v => !werk || v.werk === werk).map((v): Cel[] => { const k = w.G.werk.get(v.werk)!; return [t.nl, t.afkorting ?? null, v.bepaling ? v.citaat : v.omschrijving ?? v.citaat, { letterlijk: 'letterlijk', model: 'taalmodel', zin: 'zin', genoemd: 'alleen genoemd' }[soortVan(v)], k.instituut, k.jaar, v.pagina, v.aantal, `term:${t.id}`, `werk:${v.werk}`]; }));
    return { ...bewaar(w, { titel: p.als_tabel, kolommen: ['begrip', 'afkorting', 'uitleg', 'uitleg door', 'instituut', 'jaar', 'pagina', 'keer genoemd', 'term', 'werk'].map((naam): Kolom => ({ naam, type: ['jaar', 'pagina', 'keer genoemd'].includes(naam) ? 'getal' : 'tekst' })), rijen, afgekapt: a.totaal > l.length, herkomst: 'corpus', bron: `Begrippen die Lexicon in ${w.G.u.werken.length} rapporten vond${p.vraag ? `, gezocht op "${p.vraag}"` : ''}` }), sleutels: rijen.flatMap(r => [String(r[8]), String(r[9])]) };
  }
  return {
    gevonden: a.totaal, sleutels: l.flatMap(termSleutels),
    data: { totaal: a.totaal, begrippen: l.map(t => termData(w, t, 6)) },
  };
}
/** Metadata uit de rapporten zelf, naast de catalogus van het instituut. */
export function leesMetadata(w: Werkruimte, p: { publicatie?: string; alleen_verschillen?: boolean; als_tabel?: string }): Uit {
  const werk = p.publicatie ? stil(p.publicatie) : undefined, l = (werk ? [moet(w.G.gelezen.get(werk), `Metadata van publicatie "${werk}"`)] : w.G.u.werken).filter(x => !w.zonder.has(x.id));
  const rijen = l.flatMap(x => x.velden.filter(v => !p.alleen_verschillen || v.oordeel === 'anders' || v.oordeel === 'vollediger').map(v => ({ x, v })));
  if (p.als_tabel) return { ...bewaar(w, { titel: p.als_tabel, kolommen: ['publicatie', 'instituut', 'jaar', 'veld', 'in het document', 'op de site', 'vergelijking', 'pagina', 'werk'].map((naam): Kolom => ({ naam, type: naam === 'jaar' || naam === 'pagina' ? 'getal' : 'tekst' })), rijen: rijen.map(({ x, v }) => { const k = w.G.werk.get(x.id)!; return [k.titel, k.instituut, k.jaar, v.naam, v.waarde, v.catalogus || null, v.oordeel ?? null, v.pagina ?? null, `werk:${x.id}`]; }), afgekapt: false, herkomst: 'corpus', bron: `Metadata die Lexicon in ${l.length} rapporten las, naast de site van het instituut` }), sleutels: rijen.map(({ x }) => `werk:${x.id}`) };
  if (!werk && !p.alleen_verschillen) {
    const n = new Map<string, { naam: string; rapporten: number; verschilt: number }>();
    for (const { v } of rijen) { const o = n.get(v.veld) ?? { naam: v.naam, rapporten: 0, verschilt: 0 }; o.rapporten++; if (v.oordeel === 'anders') o.verschilt++; n.set(v.veld, o); }
    return { gevonden: rijen.length, data: { rapporten: l.length, velden: [...n.values()].filter(x => x.rapporten > 1), let_op: 'Dit is een overzicht. Geef een publicatie op, of alleen_verschillen, of maak er met als_tabel een tabel van.' } };
  }
  return { gevonden: rijen.length, sleutels: rijen.map(({ x }) => `werk:${x.id}`), data: { velden: rijen.slice(0, 60).map(({ x, v }) => ({ ...(werk ? {} : { werk: kortWerk(w, x.id) }), veld: v.naam, in_het_document: v.waarde.slice(0, 400), ...(v.pagina ? { pagina: v.pagina } : {}), ...(v.catalogus ? { op_de_site: v.catalogus } : {}), ...(v.verschil ? { verschil: v.verschil } : {}), letterlijk: v.letterlijk })) } };
}
export function mijnBibliotheek(w: Werkruimte): Uit {
  const l = w.bieb().items.filter(i => w.G.werk.has(i.werk));
  return { gevonden: l.length, sleutels: l.map(i => `werk:${i.werk}`), data: { bewaard: l.slice(0, 80).map(i => ({ ...kortWerk(w, i.werk), labels: i.labels, notitie: i.notitie.slice(0, 400) })), ...(l.length > 80 ? { let_op: `Dit zijn de eerste 80 van ${l.length}.` } : {}) } };
}

// ---- tabellen
/** Wat het model van een tabel ziet: de eerste rijen en per getalkolom een samenvatting. */
export function tabelUit(t: Tabel, rijen = t.kolommen.length > 4 ? 40 : 120): Record<string, unknown> {
  const cijfers = t.kolommen.flatMap((k, i) => {
    const x = k.type === 'getal' ? t.rijen.map(r => r[i]).filter((v): v is number => typeof v === 'number') : [];
    return x.length ? [[k.naam, { laagste: Math.min(...x), hoogste: Math.max(...x), som: Math.round(x.reduce((a, b) => a + b, 0) * 1e4) / 1e4 }] as const] : [];
  });
  return { gegevens: t.id, titel: t.titel, bron: t.bron, kolommen: t.kolommen.map(k => k.naam), aantal_rijen: t.rijen.length, ...(t.afgekapt ? { let_op: 'De tabel is afgekapt; niet alles staat erin.' } : {}), rijen: t.rijen.slice(0, rijen), ...(t.rijen.length > rijen ? { getoond: `de eerste ${rijen} rijen; ${t.id} bevat ze alle ${t.rijen.length} en een grafiek of weergave gebruikt ze ook allemaal` } : {}), ...(cijfers.length ? { samenvatting: Object.fromEntries(cijfers) } : {}) };
}
const bewaar = (w: Werkruimte, t: NieuweTabel): Uit => {
  if (!t.rijen.length) return { gevonden: 0, data: { aantal_rijen: 0, let_op: 'Dit leverde geen rijen op. Maak de vraag ruimer.' } };
  const x = w.tabellen.bewaar(t);
  return { gevonden: x.rijen.length, data: tabelUit(x) };
};
export async function telling(w: Werkruimte, p: TelVraag & { titel: string }): Promise<Uit> {
  const { werken, ...t } = await tel(w.G, p);
  const u = bewaar(w, { titel: p.titel, ...t });
  return { ...u, data: { ...(u.data as object), over_publicaties: werken } };
}
export const netwerk = async (w: Werkruimte, p: { titel: string; soort: 'auteurs' | 'begrippen' | 'verwijzingen'; filter?: TelFilter; maximaal?: number }): Promise<Uit> => { const { werken: _w, ...t } = await verbanden(w.G, p.soort, p.filter, p.maximaal); return bewaar(w, { titel: p.titel, ...t }); };
export const reken = (w: Werkruimte, p: BerekenVraag & { titel: string; gegevens: string }): Uit => bewaar(w, { titel: p.titel, ...bereken(moet(w.tabellen.lees(p.gegevens), `Tabel "${p.gegevens}"`), p) });

const WERK_IRI = /^https:\/\/id\.indentia\.ai\/document\/publication\/_\/([^/]+)\/(.+)$/;
export async function vraagGraaf(w: Werkruimte, p: { titel: string; sparql: string }): Promise<Uit> {
  const a = await w.graaf.sparql(p.sparql), namen = new Set(w.namen()), sleutels = new Set<string>();
  if (a.soort === 'ja-nee') return { data: { antwoord: a.antwoord ? 'ja' : 'nee' } };
  if (a.soort === 'graaf') throw ongeldig('Gebruik SELECT of ASK.');
  const cel = (c?: { type: string; value: unknown; datatype?: string }): Cel => {
    if (!c) return null;
    if (typeof c.value !== 'string') return JSON.stringify(c.value).slice(0, 400);
    const m = WERK_IRI.exec(c.value);
    if (m) { const id = `${m[1]}-${m[2]}`; if (w.G.werk.has(id)) { sleutels.add(`werk:${id}`); return `werk:${id}`; } }
    if (/\/identity\/person\//.test(c.value) || namen.has(c.value)) return 'een gebruiker';
    for (const [soort, f, bestaat] of [['uitspraak', ID_VAN.uitspraak, w.G.uitspraak], ['begrip', ID_VAN.begrip, w.G.begrip], ['term', ID_VAN.term, w.G.term], ['stelling', ID_VAN.stelling, w.G.stelling]] as const) {
      const id = c.value.slice(c.value.lastIndexOf('/') + 1);
      if (f(id) === c.value && bestaat.has(id)) { sleutels.add(`${soort}:${id}`); return `${soort}:${id}`; }
    }
    return /#(integer|double|decimal|gYear)$/.test(c.datatype ?? '') && Number.isFinite(Number(c.value)) ? Number(c.value) : c.value.slice(0, 600);
  };
  const rijen = a.rijen.map(r => a.kolommen.map(k => cel(r[k] as never)));
  const kolommen: Kolom[] = a.kolommen.map((naam, i) => ({ naam, type: rijen.some(r => r[i] !== null) && rijen.every(r => r[i] === null || typeof r[i] === 'number') ? 'getal' : 'tekst' }));
  if (!rijen.length && !/\b(GRAPH|FROM)\b/i.test(p.sparql)) return { gevonden: 0, data: { aantal_rijen: 0, let_op: 'De vraag heeft geen GRAPH-clausule. Zet het patroon in GRAPH <https://id.indentia.ai/sources/_/scholar> { … }; daarbuiten staat niets.' } };
  return { ...bewaar(w, { titel: p.titel, kolommen, rijen, afgekapt: a.afgekapt, herkomst: 'graaf', bron: 'SPARQL-vraag aan de graaf van Scholar' }), sleutels: [...sleutels] };
}

/** Waarden uit citaten en gelezen bladzijden: elk getal moet letterlijk staan op de plek waar het aan hangt. */
export function verzamelWaarden(w: Werkruimte, p: { titel: string; kolommen: string[]; rijen: { bron: string; waarden: (string | number)[] }[] }): Uit {
  const fout: string[] = [], rijen: Cel[][] = [], sleutels = new Set<string>();
  p.rijen.forEach((r, n) => {
    const id = stil(r.bron), u = w.G.uitspraak.get(id), blad = u ? undefined : /^(.+)\/(\d+)$/.exec(id), sleutel = `${u ? 'uitspraak' : 'bladzijde'}:${id}`;
    const plek = u ? { werk: u.werk, pagina: u.pagina, tekst: u.citaat } : blad && { werk: blad[1]!, pagina: Number(blad[2]), tekst: w.passages.blad(blad[1]!, Number(blad[2])) ?? '' };
    if (!plek || !w.G.werk.has(plek.werk) || !w.v.mag(sleutel)) { fout.push(`rij ${n + 1}: "${r.bron}" is in dit gesprek niet gelezen`); return; }
    if (r.waarden.length !== p.kolommen.length) { fout.push(`rij ${n + 1}: ${r.waarden.length} waarden bij ${p.kolommen.length} kolommen`); return; }
    const g = new Getallen([plek.tekst, String(w.G.werk.get(plek.werk)!.jaar)]);
    const mis = r.waarden.filter(x => typeof x === 'number').filter(x => !g.gedekt(String(x)) && !g.gedekt(String(Math.abs(x as number))));
    if (mis.length) { fout.push(`rij ${n + 1}: ${mis.join(', ')} staat niet in ${u ? `het citaat "${u.citaat.slice(0, 160)}"` : `de tekst van ${sleutel}`}`); return; }
    const k = w.G.werk.get(plek.werk)!;
    sleutels.add(sleutel); sleutels.add(`werk:${plek.werk}`);
    rijen.push([...r.waarden, `${k.instituut} ${k.jaar}, ${plek.pagina ? `p. ${plek.pagina}` : 'samenvatting'}`, sleutel]);
  });
  if (fout.length) throw ongeldig(`Niet overgenomen. ${fout.slice(0, 8).join('; ')}. Neem getallen letterlijk over, zonder omrekenen, of laat de rij weg.`);
  const kolommen: Kolom[] = p.kolommen.map((naam, i) => ({ naam, type: rijen.every(r => typeof r[i] === 'number') ? 'getal' : 'tekst' }));
  return { ...bewaar(w, { titel: p.titel, kolommen: [...kolommen, { naam: 'bron', type: 'tekst' }, { naam: 'vindplaats', type: 'tekst' }], rijen, afgekapt: false, herkomst: 'citaten', bron: `Overgenomen uit ${rijen.length} ${rijen.length === 1 ? 'plek' : 'plekken'} in de rapporten; elk getal staat daar letterlijk` }), sleutels: [...sleutels] };
}

// ---- resultaten
interface Kop { titel: string; toelichting?: string; vervangt?: string }
const basis = (w: Werkruimte, p: Kop) => {
  if (p.vervangt && !w.resultaten.lees(p.vervangt)) throw onbekend(`Resultaat "${p.vervangt}" bestaat niet in dit gesprek.`);
  return { titel: p.titel, toelichting: p.toelichting ?? '', ...(p.vervangt ? { vervangt: p.vervangt } : {}) };
};
const klaar = (r: Resultaat, extra: object = {}): Uit => ({ resultaat: r, sleutels: [`resultaat:${r.id}`], data: { resultaat: r.id, staat: 'De gebruiker ziet dit nu in het gesprek.', ...extra } });

export function maakGrafiek(w: Werkruimte, p: Kop & GrafiekSpec): Uit {
  const t = moet(w.tabellen.lees(p.gegevens), `Tabel "${p.gegevens}"`), namen = t.kolommen.map(k => k.naam).join(', ');
  const kolom = (n: string | undefined, wat: string, getal = false) => {
    if (!n) throw ongeldig(`Geef ook ${wat} op. Kolommen: ${namen}.`);
    const i = t.kolommen.findIndex(k => k.naam === n);
    if (i < 0) throw ongeldig(`Kolom "${n}" bestaat niet in ${t.id}. Kolommen: ${namen}.`);
    if (getal && t.kolommen[i].type !== 'getal') throw ongeldig(`Kolom "${n}" (${wat}) moet getallen bevatten.`);
    return new Set(t.rijen.map(r => r[i])).size;
  };
  if (!GRAFIEKEN.includes(p.soort)) throw ongeldig(`Kies een van: ${GRAFIEKEN.join(', ')}.`);
  if (p.soort !== 'tabel') {
    const matrix = p.soort === 'warmtekaart' || p.soort === 'netwerk', nx = kolom(p.x, 'x', p.soort === 'spreiding'), ny = kolom(p.y, 'y', !matrix);
    if (matrix) kolom(p.waarde, 'waarde', true);
    const nr = p.reeks ? kolom(p.reeks, 'reeks') : 1;
    if (p.label) kolom(p.label, 'label');
    if (p.soort === 'gestapeld' && !p.reeks) throw ongeldig('Een gestapelde grafiek heeft een reeks nodig.');
    if (/staaf|gestapeld/.test(p.soort) && nx > 60) throw ongeldig(`${nx} staven zijn onleesbaar. Tel met maximaal, of kies een lijn of tabel.`);
    if (nr > (p.soort === 'spreiding' ? 3 : 8)) throw ongeldig(`${nr} reeksen zijn te veel (hoogstens ${p.soort === 'spreiding' ? 3 : 8}). Beperk de telling of kies een warmtekaart.`);
    if (p.soort === 'warmtekaart' && (nx > 60 || ny > 40)) throw ongeldig('De warmtekaart wordt te groot; beperk de telling met maximaal.');
  }
  const { soort, gegevens, x, y, reeks, waarde, label, eenheid } = p;
  return klaar(w.resultaten.bewaar({ ...basis(w, p), soort: 'grafiek', spec: { soort, gegevens, x: x ?? '', y: y ?? '', ...(reeks ? { reeks } : {}), ...(waarde ? { waarde } : {}), ...(label ? { label } : {}), ...(eenheid ? { eenheid } : {}) } }));
}

const EXTERN = /(?:https?:)?\/\/(?!www\.w3\.org\/)[a-z0-9-]+\.[a-z]{2,}/i;
/** Een kleur als waarde in css, in een attribuut of als tekst in js. Een halfdoorzichtig zwart voor een schaduw mag. */
const VASTE_KLEUR = /(?:[:,(]\s*|\s|["'`])(#(?:[0-9a-f]{6}|(?=[0-9a-f]*\d|([a-f])\2\2)[0-9a-f]{3})\b(?![\w-])|(?<=(?:color|background|fill|stroke|border[a-z-]*)["'`]?\s*[:,]\s*["'`]?[^;"'`\n]{0,20})(?:white|black|gr[ae]y)\b)/i;
/** Leest de code na zonder haar uit te voeren; geeft per fout een zin. Staat in assistent/src/code.ts. */
export type Codefouten = (js: string, tabellen: Map<string, string[]>) => Promise<string[]>;
export async function maakWeergave(w: Werkruimte, p: Kop & { gegevens: string[]; html?: string; css?: string; js: string }, codefouten: Codefouten): Promise<Uit> {
  const bron: WeergaveBron = { html: p.html ?? '', css: p.css ?? '', js: p.js }, bytes = Buffer.byteLength(bron.html + bron.css + bron.js);
  for (const g of p.gegevens) moet(w.tabellen.lees(g), `Tabel "${g}"`);
  if (!p.gegevens.length) throw ongeldig('Een weergave toont gegevens. Maak eerst een tabel met tel, verbanden, vraag_graaf of verzamel_waarden.');
  if (bytes > 60_000) throw ongeldig('De weergave is te groot (hoogstens 60 kB). Zet gegevens niet in de code maar gebruik GEGEVENS.');
  if (/<\s*(script|iframe|object|embed|link|meta|base|form)\b/i.test(bron.html)) throw ongeldig('Zet in html alleen opmaak; script hoort in js en andere documenten kunnen niet worden geladen.');
  if (/\son[a-z]+\s*=/i.test(bron.html)) throw ongeldig('onclick en andere on-attributen werken hier niet; gebruik addEventListener in js.');
  const ext = EXTERN.exec([bron.html, bron.css, bron.js.replace(/^\s*\/\/.*$/gm, '')].join('\n')) ?? /@import|url\(\s*["']?(?!data:|#)/i.exec(bron.css);
  if (ext) throw ongeldig(`"${ext[0]}" verwijst naar buiten. De weergave heeft geen netwerk; gebruik alleen d3, GEGEVENS en eigen code.`);
  if (/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document\.cookie|import\s*\()/.test(bron.js)) throw ongeldig('fetch, opslag en import werken hier niet; alle gegevens staan in GEGEVENS.');
  const vast = VASTE_KLEUR.exec([bron.html, bron.css, bron.js].join('\n'));
  if (vast) throw ongeldig(`De vaste kleur "${vast[1]}" valt weg in de lichte of de donkere weergave. Gebruik in css var(--tekst), var(--zacht), var(--rand), var(--vlak) of var(--accent), en in js KLEUR en KLEUREN.`);
  if (!/\bGEGEVENS\b/.test(bron.js)) throw ongeldig('De code gebruikt GEGEVENS niet. Toon alleen gegevens uit de tabellen, geen zelf ingevulde getallen.');
  const fouten = await codefouten(bron.js, new Map(p.gegevens.map(g => [g, w.tabellen.lees(g)!.kolommen.map(k => k.naam)])));
  if (fouten.length) throw ongeldig(`De code werkt zo niet: ${fouten.join('; ')}. Herstel dit en stuur de hele weergave opnieuw.`);
  return klaar(w.resultaten.bewaar({ ...basis(w, p), soort: 'weergave', gegevens: p.gegevens, bytes }, bron), { let_op: 'De code is nagelezen, niet uitgevoerd. Zeg de gebruiker niet dat zij getest is.' });
}

export function schrijfRapport(w: Werkruimte, p: Kop & { tekst: string }): Uit {
  const v = { gebruikt: new Set<string>(), vervallen: new Set<string>() };
  const tekst = p.tekst.replace(/\[([^\[\]\n]*)\]\(([^)\s]+)\)/g, (_a, t: string, doel: string) => { if (w.v.mag(doel)) { v.gebruikt.add(doel); return `[${t}](${doel})`; } v.vervallen.add(doel); return t; });
  const c = controleer(tekst, [...w.gelezen, w.korpus], w.vraag, v, 1, 1);
  if ((c.nietGevonden.length || v.vervallen.size) && w.teruggegeven++ < 1) {
    throw ongeldig(`Nog niet opgeslagen. ${c.nietGevonden.length ? `Deze getallen staan niet in wat u las: ${c.nietGevonden.join(', ')}. ` : ''}${v.vervallen.size ? `Deze verwijzingen bestaan niet: ${[...v.vervallen].slice(0, 6).join(', ')}. ` : ''}Lees de bron, verbeter het of haal het weg, en stuur het hele rapport opnieuw.`);
  }
  return klaar(w.resultaten.bewaar({ ...basis(w, p), soort: 'rapport', tekst, controle: c }), c.etiket === 'onderbouwd' || c.etiket === 'geteld' ? {} : { let_op: `Opgeslagen als "${c.etiket}"; meld dit in uw antwoord.` });
}

export function toetsStelling(w: Werkruimte, p: { tekst: string; toelichting?: string; vervangt?: string; bewijs: { uitspraak: string; houding: Houding; kracht: Kracht; let_op?: string }[] }): Uit {
  if (tokens(p.tekst).length < 3) throw ongeldig('Formuleer de stelling als een hele zin die waar of onwaar kan zijn.');
  const uniek = new Map(p.bewijs.map(b => [stil(b.uitspraak), b]));
  const bewijs = [...uniek].map(([id, b], i): Bewijs => {
    const u = w.G.uitspraak.get(id);
    if (!u || !w.v.mag(`uitspraak:${id}`)) throw ongeldig(`Uitspraak "${id}" is in dit gesprek niet gelezen. Zoek eerst met zoek_uitspraken.`);
    return { id: `a${i + 1}`, werk: u.werk, pagina: u.pagina, citaat: u.citaat, houding: b.houding, kracht: b.kracht, groep: w.groep(u.werk), jaar: w.G.werk.get(u.werk)!.jaar, taal: u.taal, uitspraak: id, ...(b.let_op ? { let_op: b.let_op } : {}) };
  });
  const x = weegBewijs('concept', bewijs), eenzijdig = !selecteer(bewijs).some(b => b.bewijs.houding === 'weerspreekt');
  return klaar(w.resultaten.bewaar({ ...basis(w, { titel: p.tekst, toelichting: p.toelichting, vervangt: p.vervangt }), soort: 'stelling', concept: { tekst: p.tekst, status: x.status, steun: x.steun, tegen: x.tegen, groepen: x.groepen, bewijs } }), {
    status: x.status, steun: x.steun, tegenspraak: x.tegen, onafhankelijke_bronnen: x.groepen, telt_niet_extra: x.bewijs.filter(b => b.reden !== 'telt').map(b => `${b.bewijs.uitspraak}: ${b.reden}`),
    ...(eenzijdig ? { let_op: 'Er zit geen tegenspraak bij. Zoek daar gericht naar, of meld in uw antwoord dat u die niet vond.' } : {}),
  });
}

/** Een eerder resultaat of een tabel teruglezen, bijvoorbeeld om erop voort te bouwen. */
export function leesResultaat(w: Werkruimte, p: { id: string }): Uit {
  const id = p.id.replace(/^resultaat:/, '');
  if (/^g\d+$/.test(id)) { const t = moet(w.tabellen.lees(id), `Tabel "${id}"`); return { gevonden: t.rijen.length, data: tabelUit(t, 150) }; }
  const r = moet(w.resultaten.lees(id), `Resultaat "${id}"`), { op: _o, beurt: _b, ...rest } = r;
  return { sleutels: [`resultaat:${id}`], data: r.soort === 'weergave' ? { ...rest, bron: w.resultaten.bron(id) } : rest };
}

// ---- wat de voorkant bij een verwijzing toont
export function verwijzing(G: Gegevens, stellingen: Stelling[], sleutel: string): Verwijzing | undefined {
  const i = sleutel.indexOf(':'), soort = sleutel.slice(0, i), id = sleutel.slice(i + 1);
  const bij = (werk: string, pagina?: number) => { const k = G.kort(werk); return { werk, publicatie: k.titel, ...(pagina !== undefined ? { pagina } : {}), jaar: k.jaar, instituut: k.instituut, uitgever: k.uitgever.naam || INSTITUUT[k.instituut], taal: k.taal, ...(k.document ? { document: true as const } : {}), ...(k.vrij ? { vrij: true as const } : {}), ...(k.pdf ? { pdf: k.pdf } : {}) }; };
  if (soort === 'werk') { const x = G.werk.get(id); return x && { soort, id, titel: x.titel, onder: `${x.instituut}, ${x.jaar}`, kort: `${x.instituut} ${x.jaar}`, ...bij(id) }; }
  if (soort === 'bladzijde') { const m = /^(.+)\/(\d{1,4})$/.exec(id), x = m && G.werk.get(m[1]!), p = Number(m?.[2]); return x && p >= 1 && p <= aantalPaginas(G, x.id) ? { soort, id, titel: x.titel, onder: `${x.instituut}, ${x.jaar}, p. ${p}`, kort: `${x.instituut} ${x.jaar}, p. ${p}`, ...bij(x.id, p) } : undefined; }
  if (soort === 'uitspraak') { const u = G.uitspraak.get(id), x = u && G.werk.get(u.werk); return u && x && { soort, id, titel: u.citaat, onder: `${x.titel} (${x.instituut}, ${x.jaar})${u.pagina ? `, p. ${u.pagina}` : ', samenvatting'}`, kort: `${x.instituut} ${x.jaar}${u.pagina ? `, p. ${u.pagina}` : ''}`, ...bij(u.werk, u.pagina), ...(u.bewijs ? {} : { aard: `${u.soort}${u.stellig ? '' : ', met voorbehoud'}` }) }; }
  if (soort === 'stelling') { const s = stellingen.find(x => x.id === id), g = s && weegStelling(s); return s && g && { soort, id, titel: s.tekst, onder: g.status, kort: 'stelling', aard: `steun ${g.steun}, tegenspraak ${g.tegen}, ${g.groepen} ${g.groepen === 1 ? 'onafhankelijke bron' : 'onafhankelijke bronnen'}` }; }
  if (soort === 'begrip') { const b = G.begrip.get(id); return b && { soort, id, titel: b.nl, onder: b.en, kort: b.nl }; }
  if (soort === 'term') { const t = G.term.get(id); return t && { soort, id, titel: t.nl, onder: kortTerm(t).uitleg.slice(0, 200), kort: t.nl }; }
  if (soort === 'keten') { const k = G.d.ketens.ketens.find(x => x.id === id); if (k) return { soort, id, titel: k.titel, onder: 'Effectketen', kort: 'effectketen' }; const l = ketenWerken(G, id); return l && { soort, id, titel: l.length === 1 ? G.werk.get(l[0]!)!.titel : `Effectketen uit ${l.length} publicaties`, onder: 'Effectketen door een taalmodel', kort: 'effectketen' }; }
  return undefined;
}
/** Gegevens als gewone regels: een stuk hiervan kan als citaat op het scherm komen, dus zonder haakjes en veldnamen om lange teksten. */
export const alsRegels = (x: unknown, naam = ''): string[] => (x === null || x === undefined || x === '' ? [] : Array.isArray(x) ? x.flatMap(y => alsRegels(y, naam)) : typeof x === 'object' ? Object.entries(x).flatMap(([k, y]) => alsRegels(y, k)) : typeof x === 'string' && x.length > 40 ? [x] : [`${naam.replaceAll('_', ' ')}: ${x}`]);
/** De tekst achter een verwijzing, voor het nakijken. Bij een heel rapport de passages die het dichtst bij de zin liggen. */
export async function bronTekst(w: Werkruimte, sleutel: string, zin: string, stop?: AbortSignal): Promise<BronTekst | undefined> {
  const v = verwijzing(w.G, w.stellingen(), sleutel), id = sleutel.slice(sleutel.indexOf(':') + 1);
  if (!v) return undefined;
  const open = w.document?.id === v.werk ? w.document : undefined;
  // Een document dat er in een eerdere beurt bij kwam, kan intussen weer weg zijn.
  if (!open && v.werk && (v.soort === 'bladzijde' || v.soort === 'werk') && w.passages.leesbaar(v.werk)) await w.passages.haalBij(v.werk);
  const kop = v.soort === 'uitspraak' ? v.onder! : `${v.titel}${v.onder ? ` (${v.onder})` : ''}`;
  if (v.soort === 'bladzijde') { const t = open?.paginas[v.pagina! - 1] || w.passages.blad(v.werk!, v.pagina!); return t ? { kop, tekst: t.slice(0, 8000) } : undefined; }
  if (v.soort === 'uitspraak') return { kop, citaat: v.titel, tekst: `${v.titel}\n\n[de rest van de bladzijde]\n${(w.passages.blad(v.werk!, v.pagina!) ?? '').slice(0, 6000)}` };
  if (v.soort === 'werk') {
    const x = w.G.werk.get(id)!, deel = w.passages.leesbaar(id) ? (await w.passages.zoek([{ nl: zin.slice(0, 600), en: '' }], 4, { werken: [id] }, stop)).passages : [];
    return { kop: `${kop}, ${apa(x)}`, tekst: [`[samenvatting]\n${x.samenvatting ?? 'geen'}`, ...deel.filter(p => p.pagina).map(p => `[p. ${p.pagina}]\n${p.tekst}`), ...(deel.length ? [] : (w.G.uitsprakenVan.get(id) ?? []).slice(0, 30).map(u => u.citaat))].join('\n\n').slice(0, 9000) };
  }
  const data = v.soort === 'stelling' ? leesStelling(w, { id }).data : v.soort === 'keten' ? (ketenWerken(w.G, id) ? await maakKeten(w, { publicaties: id.split('/') }, stop) : leesKeten(w, { id })).data : leesBegrip(w, { id }).data;
  return { kop, tekst: alsRegels(data).join('\n').slice(0, 9000), ...(v.soort === 'stelling' ? { citaat: `${v.titel} Status: ${v.onder}.` } : {}) };
}
