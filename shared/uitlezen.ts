// Van wat Indentia Lexicon uit een document haalt naar iets wat na te lopen is. Hier komt geen taalmodel aan te pas:
//  - elk citaat wordt teruggezocht in de paginatekst; we tonen de tekst van de pagina zelf, niet de versie van het model;
//  - staat een begrip nergens in het document, dan vervalt het;
//  - een metadataveld krijgt de pagina waar de waarde staat, en een vergelijking met wat het instituut op zijn site vermeldt.
// Dezelfde functies draaien over het corpus (pipeline/uitgelezen.ts) en over een document van een gebruiker (server/uitlezen.ts).
import type { Term, TermIn, Veld } from './types.ts';

/** Een begrip zoals Lexicon het teruggeeft. */
export interface LexiconBegrip { begrip: string; begrip_nl?: string; omschrijving?: string; omschrijving_nl?: string; afkorting?: string; bron?: string; confidence?: string; evidence?: string }
export interface LexiconVeld { label: string; value: string }
export type LexiconZeker = Record<string, { value: string; confidence: number }>;

// ---- Tekst van een pagina, met een kale versie om in te zoeken
export interface Pagina { nr: number; tekst: string; kaal: string; plek: number[]; laag: string }
const LETTER = /[\p{L}\p{N}]/u;
export const netjes = (s: string) => s.normalize('NFC').replace(/\u00ad/g, '').replace(/-\s*\n\s*/g, '-').replace(/\s+/g, ' ').trim();
/** Letters en cijfers zonder accent, met per teken de plaats in de nette tekst. Zo maakt een afbreking of een rare spatie niet uit. */
function kaalMet(t: string): { kaal: string; plek: number[] } {
  let kaal = '';
  const plek: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!LETTER.test(t[i]) && !/[\ud800-\udfff]/.test(t[i])) continue;
    for (const c of t[i].normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) { kaal += c; plek.push(i); }
  }
  return { kaal, plek };
}
export const kaal = (s: string) => kaalMet(netjes(s)).kaal;
export const paginas = (ruw: readonly string[]): Pagina[] => ruw.map((p, i) => { const tekst = netjes(p); return { nr: i + 1, tekst, laag: tekst.toLowerCase(), ...kaalMet(tekst) }; });

export interface Plek { pagina: number; van: number; tot: number }
/** Eerste plaats waar `wat` letterlijk staat, op letters en cijfers na. */
export function vind(p: readonly Pagina[], wat: string, vanaf = 0): Plek | undefined {
  const k = kaal(wat);
  if (k.length < 2) return undefined;
  for (const x of p.slice(vanaf)) {
    for (let i = x.kaal.indexOf(k); i >= 0; i = x.kaal.indexOf(k, i + 1)) {
      const van = x.plek[i], tot = x.plek[i + k.length - 1] + 1;
      // Korte waarden moeten hele woorden zijn: "IMO" niet in "nimodipine".
      if (k.length < 12 && ((van > 0 && LETTER.test(x.tekst[van - 1])) || (tot < x.tekst.length && LETTER.test(x.tekst[tot]) && !/^(s|en|e)\b/.test(x.tekst.slice(tot, tot + 3))))) continue;
      return { pagina: x.nr, van, tot };
    }
  }
  return undefined;
}

// ---- Zinnen en citaten
const MAX_CITAAT = 320;
const EINDE = /[.!?](?=["'”’)\]]?\s+["'“‘(]?[A-ZÀ-Ý0-9])/g;
/** De hele zin rond een plek, als die kort genoeg is; anders het stuk zelf. Nooit meer dan 320 tekens: kort citeren. */
function zinRond(t: string, van: number, tot: number): [number, number] {
  let a = 0, z = t.length;
  for (const m of t.matchAll(EINDE)) { const e = m.index + 1; if (e <= van) a = e; else if (e >= tot) { z = e; break; } }
  while (a < van && /[\s"'”’)\]•▪–-]/.test(t[a])) a++;
  if (/["'”’)\]]/.test(t[z] ?? '')) z++;
  if (z - a <= MAX_CITAAT) return [a, z];
  if (tot - van > MAX_CITAAT) tot = van + MAX_CITAAT;
  return [van, tot];
}
const ROMMEL = /\.{5,}|_{3,}|(?:\s\d[\d.,]*){6,}/;
/** Titelblad, kop of tabel: twee lange woorden in hoofdletters achter elkaar horen niet in een gewone zin. */
const KOPTEKST = /(?:\b\p{Lu}{4,}\b[\s:|/-]*){2,}|\b(?:REPORT NUMBER|AUTHOR\(S\))/u;
const leeg = (s: string) => s.replace(/^(?:\.{3}|…)\s*|\s*(?:\.{3}|…)$/g, '').trim();

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Zegt deze zin zelf wat het begrip is? Geeft de plaats waar de bepaling begint, of -1. Alleen vaste zinsvormen met het begrip
 * als onderwerp; liever een definitie gemist dan een gewone bewering voor een definitie aangezien.
 */
export function bepalingIn(zin: string, termen: readonly string[]): number {
  const t = `(?:${termen.filter(x => x.length > 1).sort((a, b) => b.length - a.length).map(esc).join('|')})(?:s|en|e)?["'”’]?(?:\\s*\\([^)]{1,60}\\))?\\s*,?\\s+`, begin = `(?:^["'“‘(]?|(?:^|(?<=\\s))(?:De|Het|Een|The|An?)\\s+["'“‘]?)`;
  // Hoofdletters tellen alleen bij het lidwoord: een hoofdletter midden in de tekst is een nieuwe zin na een kop.
  const re = new RegExp(`${begin}$`, 'u'), los = [...zin.matchAll(new RegExp(t, 'giu'))].map(m => ({ van: m.index, tot: m.index + m[0].length }));
  for (const { van, tot } of los) {
    const voor = zin.slice(0, van), na = zin.slice(tot), kop = re.exec(voor);
    if (kop && /^(?:is|zijn|are)\s+(?:een|an?)\s+(?!stuk\b|beetje\b|paar\b|van de\b|key\b|major\b|significant\b|important\b|good\b|goede?\b|belangrijke?\b|grote?\b|gevolg\b|result\b|lot\b|few\b|combinatie\b|(?:\S+ )?(?:feedstock|example|voorbeeld|beperkende|limiting|veelbelovende|promising|primary)\b)/i.test(na)) return kop.index;
    if (kop && /^(?:is|zijn|are|wordt|worden)\s+(?:gedefinieerd als|defined as|also known as|known as|referred to as|ook wel)\b/i.test(na)) return kop.index;
    if (kop && /^(?:betekent|betekenen|staat voor|stands? for|means|refers? to)\b/i.test(na)) return kop.index;
    if (/\b(?:onder|met|over)\s+(?:de |het |een )?["'“‘]?$/i.test(voor) && /^(?:wordt|worden|verstaan we|bedoelen we|verstaan wij)\b/i.test(na) && /\b(?:verstaan|bedoeld|bedoelen)\b/i.test(na.slice(0, 90))) return 0;
    if (/\bdefini(?:tie|tion) (?:van|of) (?:the |de |het |een )?["'“‘]?$/i.test(voor) && /^(?:is|luidt)\b/i.test(na)) return 0;
  }
  return -1;
}

// ---- Begrippen
export interface TermRuw { nl: string; en?: string; ook: string[]; afkorting?: string; vermelding: TermIn }
const NLW = new Set('de het een van en in is dat op te voor met zijn niet aan er om ook als bij door wordt worden naar deze die waar'.split(' ')), ENW = new Set('the of and to in is that for with are on as by this be from at an which was were has have used'.split(' '));
export function taalVan(s: string, terugval: 'nl' | 'en'): 'nl' | 'en' {
  const w = s.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [], n = w.filter(x => NLW.has(x)).length, e = w.filter(x => ENW.has(x)).length;
  return n === e ? terugval : n > e ? 'nl' : 'en';
}
/** Geen begrip maar een kop, een code, een meetwaarde of een halve zin. */
export function isRuis(t: string): boolean {
  const w = t.split(/\s+/), letters = (t.match(/\p{L}/gu) ?? []).length;
  return letters < 2 || letters / t.length < 0.55 || w.length > 7 || t.length > 80 || /[;:=<>]|^\W|\d+\s?(?:m|km|kW|MW|%|uur|jaar)\b/.test(t) || /^(?:tabel|table|figuur|figure|bijlage|appendix|hoofdstuk|chapter)\b/i.test(t);
}
/** Een toelichting uit een woordenlijst die in werkelijkheid een buurcel van een tabel is ("LH2 Agree"). */
const isOmschrijving = (s: string) => s.split(/\s+/).length >= 4 && /[a-z]{3}/.test(s) && !/\b(?:strongly |sterk (?:mee )?)?(?:dis)?agree\b/i.test(s);

function tel(p: readonly Pagina[], vormen: readonly string[]): number {
  const l = [...new Set(vormen.filter(v => v.length > 1).map(v => (v === v.toUpperCase() && v.length < 7 ? v : v.toLowerCase())))];
  if (!l.length) return 0;
  const klein = l.filter(v => v !== v.toUpperCase() || v.length >= 7), groot = l.filter(v => !klein.includes(v));
  const re = (x: string[], f: string) => (x.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${x.sort((a, b) => b.length - a.length).map(esc).join('|')})(?:s|en|e)?(?![\\p{L}\\p{N}])`, f) : null), a = re(klein, 'gu'), b = re(groot, 'gu');
  return p.reduce((n, x) => n + (a ? (x.laag.match(a) ?? []).length : 0) + (b ? (x.tekst.match(b) ?? []).length : 0), 0);
}

/** Staat het begrip zelf in deze zin? Meervoud en afbreking maken niet uit; een zin die er alleen over gaat, telt niet. */
export function noemt(zin: string, vormen: readonly string[]): boolean {
  const k = kaal(zin);
  if (vormen.some(v => kaal(v).length > 1 && k.includes(kaal(v)))) return true;
  const woorden = netjes(zin).split(/[^\p{L}\p{N}]+/u).map(termSleutel).filter(Boolean);
  return vormen.some(v => { const l = v.split(/[^\p{L}\p{N}]+/u).map(termSleutel).filter(x => x.length > 1); return l.length > 0 && l.every(x => woorden.some(w => w === x || (x.length > 5 && (w.startsWith(x) || (w.length > 5 && x.startsWith(w)))))); });
}
/** Een omschrijving is kort. Wat langer is, is een overgeschreven alinea; dan blijven de eerste hele zinnen staan. */
function kortOmschreven(s: string): string {
  if (s.length <= MAX_CITAAT) return s;
  let e = 0;
  for (const m of s.matchAll(EINDE)) { if (m.index + 1 > MAX_CITAAT) break; e = m.index + 1; }
  return e > 40 ? s.slice(0, e) : `${s.slice(0, MAX_CITAAT).replace(/\s\S*$/, '')} …`;
}

export function leesBegrippen(records: readonly LexiconBegrip[], p: readonly Pagina[], werk: string, taal: 'nl' | 'en'): { termen: TermRuw[]; vervallen: number; ruis: number } {
  const termen: TermRuw[] = [];
  let vervallen = 0, ruis = 0;
  for (const r of records) {
    const ruwTerm = netjes(r.begrip ?? ''), onder = ruwTerm.charAt(0).toLowerCase() + ruwTerm.slice(1), laag = onder !== ruwTerm && ruwTerm !== ruwTerm.toUpperCase() && p.some(x => x.tekst.includes(onder));
    // Een kop of tabel schrijft een gewoon woord met een hoofdletter. Staat het elders in het document klein, dan is dat de vorm.
    const term = laag ? onder : ruwTerm, ruwNl = netjes(r.begrip_nl || '') || term, nl = laag && ruwNl.slice(1) === ruwNl.slice(1).toLowerCase() ? ruwNl.charAt(0).toLowerCase() + ruwNl.slice(1) : ruwNl, afk = netjes(r.afkorting ?? '');
    if (!term || isRuis(term)) { ruis++; continue; }
    const lijst = !/^body/i.test(r.bron ?? ''), afkorting = afk && afk.length <= 14 && kaal(afk) !== kaal(term) && !term.split(/[\s-]+/).includes(afk) ? afk : undefined, vormen = [term, ...(kaal(nl) !== kaal(term) ? [nl] : []), ...(afkorting ? [afkorting] : [])];
    // 1. het citaat dat Lexicon gaf, 2. anders de term zelf. Staat geen van beide in het document, dan vervalt het begrip.
    const stukken = leeg(netjes(r.evidence ?? '')).split(/\s*(?:…|\.{3})\s*/).sort((a, b) => b.length - a.length), bewijs = lijst ? '' : stukken[0] ?? '';
    let plek = bewijs.length >= 12 ? vind(p, bewijs) : undefined;
    const zelf = vind(p, term) ?? (afkorting ? vind(p, afkorting) : undefined);
    if (!plek && !zelf) { vervallen++; continue; }
    plek ??= zelf!;
    let blz = p[plek.pagina - 1], bepaling = false;
    const [a, z] = zinRond(blz.tekst, plek.van, plek.tot), knip = (c: string) => { const i = ROMMEL.test(c) ? -1 : bepalingIn(c, vormen); if (i >= 0) bepaling = true; return i > 0 ? c.slice(i) : c; };
    let citaat = knip(blz.tekst.slice(a, z));
    // Zegt een andere zin in het document zelf wat het is, of is het citaat alleen een kop of tabelcel? Dan is die zin beter.
    if (!bepaling) {
      const zoek = term.toLowerCase();
      let reserve: { nr: number; c: string } | undefined;
      zoeken: for (const x of p) for (let i = x.laag.indexOf(zoek), n = 0; i >= 0 && n < 12; i = x.laag.indexOf(zoek, i + zoek.length), n++) {
        const [b, e] = zinRond(x.tekst, i, i + zoek.length), c = x.tekst.slice(b, e);
        if (c.length < 50 || ROMMEL.test(c) || !/[.!?]["'”’)\]]?$/.test(c) || !/^["'“‘(]?[\p{Lu}\d]/u.test(c) || KOPTEKST.test(c)) continue;
        const g = knip(c);
        if (bepaling) { blz = x; citaat = g; break zoeken; }
        reserve ??= { nr: x.nr, c };
      }
      const los = !noemt(citaat, vormen);
      if (!bepaling && reserve && (los || citaat.length < 45 || ROMMEL.test(citaat) || KOPTEKST.test(citaat) || kaal(citaat) === kaal(term))) { blz = p[reserve.nr - 1]; citaat = reserve.c; }
      else if (!bepaling && los) {
        // De zin gaat erover maar noemt het begrip niet, en er is geen hele zin die dat wel doet. Dan de plek waar het woord staat, of niets.
        if (!zelf) { vervallen++; continue; }
        blz = p[zelf.pagina - 1];
        const [b, e] = zinRond(blz.tekst, zelf.van, zelf.tot);
        citaat = blz.tekst.slice(b, e);
      }
    }
    const o = netjes(r.omschrijving ?? ''), oNl = netjes(r.omschrijving_nl ?? ''), goed = (s: string) => s.length > 12 && (!lijst || isOmschrijving(s));
    const vol = goed(oNl) ? oNl : goed(o) ? o : undefined, omschrijving = vol && kortOmschreven(vol), ot = vol === oNl && oNl ? 'nl' as const : vol ? taalVan(vol, 'en') : undefined;
    termen.push({
      nl, ...(taal === 'en' ? { en: term } : {}), ook: kaal(nl) !== kaal(term) ? [term] : [], ...(afkorting ? { afkorting } : {}),
      vermelding: { werk, pagina: blz.nr, citaat: ROMMEL.test(citaat) ? citaat.slice(0, 120) : citaat, bepaling, aantal: Math.max(1, tel(p, vormen)), ...(omschrijving ? { omschrijving, taal: ot } : {}), ...(lijst ? { woordenlijst: true } : {}) },
    });
  }
  return { termen, vervallen, ruis };
}

/** Enkelvoud en schrijfwijze gelijk trekken. Alleen voor het samenvoegen; op het scherm staat de gewone vorm. */
export function termSleutel(s: string): string {
  return netjes(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !['de', 'het', 'een', 'the', 'a', 'an'].includes(w))
    .map(w => (w.length < 5 ? w : w.replace(/(?:sen|ses)$/, 's').replace(/([^aeiou])\1en$/, '$1').replace(/(?<=[^e])en$/, '').replace(/(?<=[^su])s$/, '').replace(/([aou])\1(?=[^aeiou]$)/, '$1'))).join('');
}
const slugVan = (s: string) => netjes(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'begrip';

/** Voegt gelijke begrippen uit verschillende documenten samen. Een afkorting alleen is nooit genoeg om samen te voegen. */
export function voegSamen(ruw: readonly TermRuw[], eigen: ReadonlyMap<string, string> = new Map()): Term[] {
  const ouder = new Map<string, string>();
  const wortel = (k: string): string => { let x = k; while (ouder.get(x) !== x) x = ouder.get(x)!; ouder.set(k, x); return x; };
  const sleutels = (t: TermRuw) => [...new Set([t.nl, ...(t.en ? [t.en] : []), ...t.ook].map(termSleutel).filter(k => k.length > 1))];
  for (const t of ruw) { const l = sleutels(t); for (const k of l) if (!ouder.has(k)) ouder.set(k, k); for (const k of l.slice(1)) ouder.set(wortel(k), wortel(l[0])); }
  const groep = new Map<string, TermRuw[]>();
  for (const t of ruw) { const [k] = sleutels(t); if (!k) continue; const w = wortel(k); groep.set(w, [...(groep.get(w) ?? []), t]); }
  const uit: Term[] = [], gebruikt = new Set<string>();
  const vaakst = (l: string[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0]?.[0]; };
  for (const [k, l] of [...groep].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const nl = vaakst(l.filter(t => t.en !== t.nl).map(t => t.nl)) ?? l[0].nl, en = vaakst(l.flatMap(t => (t.en ? [t.en] : []))), afkorting = vaakst(l.flatMap(t => (t.afkorting ? [t.afkorting] : [])));
    // Per document één vermelding: een bepaling gaat voor, dan de langste omschrijving.
    const per = new Map<string, TermIn>();
    for (const { vermelding: v } of l) { const o = per.get(v.werk); if (!o || (v.bepaling ? 1 : 0) - (o.bepaling ? 1 : 0) > 0 || (v.bepaling === o.bepaling && (v.omschrijving?.length ?? 0) > (o.omschrijving?.length ?? 0))) per.set(v.werk, { ...v, aantal: Math.max(v.aantal, o?.aantal ?? 0) }); else o.aantal = Math.max(o.aantal, v.aantal); }
    const verm = [...per.values()].sort((a, b) => Number(b.bepaling) - Number(a.bepaling) || b.aantal - a.aantal || (a.werk < b.werk ? -1 : 1));
    let id = slugVan(nl), n = 2;
    while (gebruikt.has(id)) id = `${slugVan(nl)}-${n++}`;
    gebruikt.add(id);
    const begrip = eigen.get(k) ?? l.flatMap(t => sleutels(t)).map(s => eigen.get(s)).find(Boolean), ook = [...new Set(l.flatMap(t => [t.nl, ...(t.en ? [t.en] : []), ...t.ook]))].filter(x => termSleutel(x) !== termSleutel(nl) && (!en || kaal(x) !== kaal(en))).sort().slice(0, 6);
    uit.push({ id, nl, ...(en && kaal(en) !== kaal(nl) ? { en } : en ? { zonderNl: true } : {}), ook, ...(afkorting ? { afkorting } : {}), ...(begrip ? { begrip } : {}), kern: !!begrip || !!afkorting || verm.length > 1 || verm[0].bepaling || verm[0].aantal >= 4, in: verm });
  }
  return uit.sort((a, b) => a.nl.localeCompare(b.nl, 'nl'));
}

// ---- Metadata
/** Engelse en Nederlandse veldnamen op één naam. Wat hier niet staat, houdt de naam uit het document. */
const VELD: [RegExp, string, string][] = [
  [/^titel$|^title$/i, 'titel', 'Titel'], [/^(?:auteurs?|authors?(?:\(s\))?)$/i, 'auteur', 'Auteurs'], [/^(?:datum|date|publicatiedatum|date of publication|datum van uitgifte)$/i, 'datum', 'Datum'], [/^(?:documentnummer|document number|rapportnummer|report number|kenmerk)$/i, 'documentnummer', 'Documentnummer'],
  [/^(?:organisatie|organi[sz]ation)$/i, 'organisatie', 'Organisatie'], [/^(?:documenttype|type|document type)$/i, 'documenttype', 'Soort document'], [/^(?:rubricering|classification|security classification|classificatie)$/i, 'rubricering', 'Rubricering'], [/^(?:status)$/i, 'status', 'Status'], [/^(?:versie|version|revisie|revision)$/i, 'versie', 'Versie'],
  [/^(?:opdrachtgever|klant|customer|client|sponsor|ordered by|in opdracht van)$/i, 'opdrachtgever', 'Opdrachtgever'], [/^(?:contract\s?(?:nummer|number))$/i, 'contractnummer', 'Contractnummer'], [/^(?:\w{2,6} )?project\s?(?:nummer|number|no\.?)$/i, 'projectnummer', 'Projectnummer'], [/^(?:projectnaam|project ?name)$/i, 'projectnaam', 'Projectnaam'], [/^(?:eigenaar|owner)$/i, 'eigenaar', 'Eigenaar'],
  [/^(?:nlr )?divi[sz]i(?:e|on)(?: nlr)?$|^afdeling$|^department$/i, 'divisie', 'Divisie'], [/^(?:verspreiding|distribution|distributie)$/i, 'verspreiding', 'Verspreiding'], [/^(?:kennisgebied(?:en)?|knowledge areas?(?:\(s\))?)$/i, 'kennisgebied', 'Kennisgebied'], [/^(?:trefwoorden|descriptors?|descriptor\(s\)|keywords?|keyword\(s\)|sleutelwoorden)$/i, 'trefwoorden', 'Trefwoorden'],
  [/^(?:onderwerp|subject)$/i, 'onderwerp', 'Onderwerp'], [/^(?:aantal pagina'?s|number of pages|pages)$/i, 'paginas', "Aantal pagina's"], [/^(?:aantal bijlagen|number of appendices)$/i, 'bijlagen', 'Aantal bijlagen'], [/^(?:zaaknummer|case number)$/i, 'zaaknummer', 'Zaaknummer'],
  [/^(?:gecontroleerd door|voor gezien|checked by|reviewed? by|reviewer)$/i, 'controle', 'Gecontroleerd door'], [/^(?:goedgekeurd door|vrijgegeven door|approved by|released by)$/i, 'goedkeuring', 'Goedgekeurd door'], [/^(?:opmerking|general note|note)$/i, 'opmerking', 'Opmerking'],
  [/^(?:beherende afdeling|managing department)$/i, 'beheer', 'Beherende afdeling'], [/^(?:\w{2,6} )?(?:projectleider|project manager)$/i, 'projectleider', 'Projectleider'], [/^(?:\w{2,6} )?order\s?(?:nummer|number|no\.?)$/i, 'ordernummer', 'Ordernummer'], [/^(?:externe beoordelaars|external reviewers?)$/i, 'beoordelaars', 'Externe beoordelaars'],
  [/^(?:looptijd|project period)$/i, 'looptijd', 'Looptijd'], [/^(?:wijzigingen|change ?log|veranderingen .*)$/i, 'wijzigingen', 'Wijzigingen'], [/^(?:jaargang|volume)$/i, 'jaargang', 'Jaargang'], [/^(?:nummer|issue)$/i, 'nummer', 'Nummer'], [/^(?:referentie|reference)$/i, 'referentie', 'Referentie'], [/^(?:vormgeving|design)$/i, 'vormgeving', 'Vormgeving'],
  [/^(?:schaal|modelschaal|model scale ratio)$/i, 'modelschaal', 'Modelschaal'], [/^(?:scheepsmodel|ship model no\.?)$/i, 'scheepsmodel', 'Scheepsmodel'], [/^(?:orderdocument|order document)$/i, 'orderdocument', 'Orderdocument'],
];
const VOLGORDE = VELD.map(v => v[1]);
const MAANDEN = ['jan', 'feb', 'maa|mar|mrt', 'apr', 'mei|may', 'jun', 'jul', 'aug', 'sep', 'okt|oct', 'nov', 'dec'];
/** Datum in woorden of cijfers → jjjj, jjjj-mm of jjjj-mm-dd. */
export function leesDatum(s: string): string {
  const jaar = /\b(1[89]\d\d|20\d\d)\b/.exec(s)?.[1];
  if (!jaar) return '';
  const iso = /\b(\d{4})-(\d{2})(?:-(\d{2}))?\b/.exec(s);
  if (iso) return iso[0];
  const m = MAANDEN.findIndex(x => new RegExp(`(?<![a-z])(?:${x})[a-z]*`, 'i').test(s)), d = /\b(\d{1,2})(?:st|nd|rd|th)?\b(?!\d)/.exec(s.replace(jaar, ''))?.[1];
  if (m >= 0) return `${jaar}-${String(m + 1).padStart(2, '0')}${d && Number(d) <= 31 ? `-${d.padStart(2, '0')}` : ''}`;
  const c = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(s);
  return c && Number(c[2]) <= 12 ? `${c[3]}-${c[2].padStart(2, '0')}-${c[1].padStart(2, '0')}` : jaar;
}
const hoofd = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const LIJST = new Set(['auteur', 'organisatie', 'trefwoorden', 'kennisgebied', 'controle', 'goedkeuring']);
const delen = (s: string) => s.split(/\s*[;,]\s*(?![A-Z]\.)|\s+(?:en|and|&)\s+/).map(x => x.trim()).filter(x => x.length > 1);
const achternaam = (s: string) => { const w = s.replace(/\(.*?\)/g, '').replace(/,.*$/, '').replace(/\b(?:van|de|den|der|ten|ter|te|op|het|von|ir|dr|drs|ing|prof|msc|phd|bsc|mr)\b\.?/gi, ' ').replace(/(?:\b[A-ZÀ-Ý][a-z]?\.-?\s?)+/g, ' ').trim().split(/\s+/); return kaal(w.at(-1) ?? ''); };

const OPDRACHT_VOOR = /(?:opdrachtgever|in opdracht van|customer|client|ordered by)\s*:?\s*$/i;

export interface Catalogus { titel?: string; auteurs?: string[]; datum?: string; nummer?: string; instituut?: string }

export function leesVelden(zeker: LexiconZeker, los: readonly LexiconVeld[], p: readonly Pagina[], cat?: Catalogus): Veld[] {
  const per = new Map<string, { naam: string; waarde: string; zekerheid?: number }>();
  const voeg = (label: string, ruw: unknown, zekerheid?: number) => {
    const waarde = netjes(String(ruw ?? '')), v = VELD.find(([re]) => re.test(label.trim()));
    if (!waarde || waarde.length > 1200 || /^(?:onbekend|unknown|n\.?v\.?t\.?|n\/a|none|null|-)$/i.test(waarde)) return;
    const id = v?.[1] ?? slugVan(label), oud = per.get(id);
    if (!oud) per.set(id, { naam: v?.[2] ?? hoofd(label.trim()), waarde, ...(zekerheid !== undefined ? { zekerheid } : {}) });
    // De tweede ronde leest meer pagina's en vindt soms meer namen; die lijst wint als ze de eerste bevat.
    else if (LIJST.has(id) && delen(waarde).length > delen(oud.waarde).length) per.set(id, { naam: oud.naam, waarde });
  };
  for (const [k, v] of Object.entries(zeker)) voeg(k, v?.value, typeof v?.confidence === 'number' ? Math.min(1, Math.max(0, v.confidence)) : undefined);
  for (const v of los) voeg(v.label, v.value);
  const uit: Veld[] = [];
  for (const [veld, x] of per) {
    // Onderwerp en soort zijn samenvattingen van het model; die hoeven nergens letterlijk te staan.
    let plek = vind(p, x.waarde), deels = false;
    const stukken = LIJST.has(veld) ? delen(x.waarde) : [];
    if (!plek && stukken.length) { const s = stukken.map(d => vind(p, d) ?? (veld === 'auteur' && achternaam(d).length > 2 ? vind(p, achternaam(d)) : undefined)); plek = s.find(Boolean); deels = s.some(y => !y); }
    if (!plek && veld === 'datum') { const d = leesDatum(x.waarde).split('-'); plek = d[0] ? vind(p, x.waarde.replace(/^\w+dag\s+/i, '')) ?? vind(p.slice(0, 6), d[0]) : undefined; deels = !!plek; }
    // Het model noemt de opdrachtgever soms de organisatie achter het rapport. Staat er "Opdrachtgever:" voor, dan is dat de waarheid.
    const klant = veld === 'organisatie' && plek && !per.has('opdrachtgever') && OPDRACHT_VOOR.test(p[plek.pagina - 1].tekst.slice(Math.max(0, plek.van - 40), plek.van));
    const v: Veld = { ...(klant ? { veld: 'opdrachtgever', naam: 'Opdrachtgever' } : { veld, naam: x.naam }), waarde: x.waarde, letterlijk: !!plek && !deels, ...(x.zekerheid !== undefined ? { zekerheid: x.zekerheid } : {}) };
    if (plek) { const t = p[plek.pagina - 1].tekst, tot = Math.min(plek.tot, plek.van + 160); v.pagina = plek.pagina; v.fragment = [`${plek.van > 60 ? '… ' : ''}${t.slice(Math.max(0, plek.van - 60), plek.van).replace(/^\S*\s/, '')}`, t.slice(plek.van, tot), `${t.slice(tot, tot + 60).replace(/\s\S*$/, '')}${tot + 60 < t.length ? ' …' : ''}`]; }
    if (cat) Object.assign(v, vergelijk(v.veld, x.waarde, cat));
    uit.push(v);
  }
  const plaats = (v: Veld) => { const i = VOLGORDE.indexOf(v.veld); return i < 0 ? 99 : i; };
  return uit.sort((a, b) => plaats(a) - plaats(b) || (a.naam < b.naam ? -1 : 1));
}

/** Wat zegt het document, wat zegt de site van het instituut? */
export function vergelijk(veld: string, waarde: string, cat: Catalogus): Pick<Veld, 'oordeel' | 'catalogus' | 'verschil'> {
  const zeg = (oordeel: Veld['oordeel'], catalogus: string, verschil?: string) => ({ oordeel, catalogus, ...(verschil ? { verschil } : {}) });
  if (veld === 'titel' && cat.titel) {
    const a = kaal(waarde), b = kaal(cat.titel);
    return a === b ? zeg('gelijk', cat.titel) : a.includes(b) ? zeg('vollediger', cat.titel, 'Het document geeft een langere titel.') : b.includes(a) ? zeg('gelijk', cat.titel, 'De site geeft een langere titel.') : zeg('anders', cat.titel, 'De titels verschillen.');
  }
  if (veld === 'auteur') {
    if (!cat.auteurs?.length) return zeg('alleen-document', '');
    const hier = new Set(delen(waarde).map(achternaam).filter(x => x.length > 1)), daar = new Map(cat.auteurs.map(a => [achternaam(a), a])), meer = [...hier].filter(x => !daar.has(x)), minder = [...daar].filter(([k]) => !hier.has(k)).map(([, a]) => a), namen = cat.auteurs.join('; ');
    if (!meer.length && !minder.length) return zeg('gelijk', namen);
    if (!minder.length) return zeg('vollediger', namen, `Het document noemt ${meer.length} ${meer.length === 1 ? 'naam' : 'namen'} meer.`);
    return zeg('anders', namen, meer.length === hier.size ? 'Geen enkele naam komt overeen.' : `Niet in het document gevonden: ${minder.slice(0, 4).join('; ')}${minder.length > 4 ? ` en ${minder.length - 4} anderen` : ''}.`);
  }
  if (veld === 'datum' && cat.datum) {
    const a = leesDatum(waarde), b = cat.datum;
    if (!a) return {};
    if (a === b || b.startsWith(a)) return zeg('gelijk', b);
    if (a.startsWith(b)) return zeg('vollediger', b, 'Het document is preciezer.');
    return zeg('anders', b, a.slice(0, 4) === b.slice(0, 4) ? 'Zelfde jaar, andere maand of dag.' : 'Een ander jaar.');
  }
  if (veld === 'documentnummer') {
    // Zonder rapportnummer op de site gebruikt Scholar het volgnummer van de catalogus; dat is geen documentnummer.
    if (!cat.nummer || /^TNO-id/i.test(cat.nummer)) return zeg('alleen-document', '');
    const a = kaal(waarde), b = kaal(cat.nummer);
    return a === b || a.includes(b) || b.includes(a) ? zeg('gelijk', cat.nummer) : zeg('anders', cat.nummer, 'De nummers verschillen.');
  }
  if (veld === 'organisatie' && cat.instituut) return kaal(waarde).includes(kaal(cat.instituut)) || (cat.instituut === 'NLR' && /ruimtevaart|aerospace/i.test(waarde)) || (cat.instituut === 'MARIN' && /maritime research|maritiem/i.test(waarde)) ? zeg('gelijk', cat.instituut) : zeg('anders', cat.instituut, 'Een andere organisatie.');
  return { oordeel: 'alleen-document' };
}
