// De wiki: wat de wiki-motor (wiki/, Rust op IndentiaDB) teruggeeft en wat Scholar eraan toevoegt.
export interface WikiWerk { id: string; iri: string; instituut: string; titel: string; jaar: number; nummer?: string; url: string; pdf?: string; /** Scholar kent het document. */ document?: true; /** De tekst is in Scholar te lezen. */ vrij?: true }
/** Een letterlijk citaat. Pagina 0 is de samenvatting op de vindplaats. */
export interface WikiClaim { id: string; iri: string; werk: string; pagina: number; citaat: string; taal: string; voor: string; na: string; groep: string; let_op?: string | null }
/** Hoe een zin op de pagina staat. Leeg: zij loopt door in het blok ervoor. In een tabelrij scheidt | de cellen. */
export type Vorm = '' | 'alinea' | 'punt' | 'nummer' | 'tabelkop' | 'tabelrij';
export interface Zin {
  id: string; hash: string; tekst: string; ruw: string; claims: string[]; stand: 'gecontroleerd' | 'mens' | 'deels' | 'geteld' | 'eigen'; toelichting: string; door: string; van: string; op: string; reeks: string; telling: string; orde: string;
  vorm: Vorm; /** Tekst van de redactie zelf, zonder bron. */ eigen: boolean;
  /** Wat het bekeken voorstel of de bekeken versie met deze zin doet. */
  voorstel?: 'nieuw' | 'gewijzigd' | 'verplaatst';
}
/** `orde` is de sleutel van de kop en blijft gelijk als de tekst ervan verandert. Sleutel 0 is de inleiding, zonder kop. */
export interface Sectie { kop: string; orde: string; niveau: 2 | 3; zinnen: Zin[] }
export interface Artikel { id: string; hash: string; type: string; titel: string; beschrijving: string; categorieen: string[]; andere_namen: string[]; op: string; secties: Sectie[] }
export interface Kopverschil { veld: string; oud: string; nu: string }
export interface Verband { id: string; hash: string; van: string; soort: string; naar: string; claims: string[]; oordeel: string }
export interface Tegenspraak { id: string; hash: string; vraag: string; stand: string; uitleg: string; labels: [string, string]; voor: string[]; tegen: string[] }
export interface Controle { ok: boolean; bron: boolean; cijfers: string[]; reden: string }
export interface Deel {
  hash: string; soort: 'kop' | 'zin' | 'verband' | 'tegenspraak'; plek: string; pagina: string | null; sectie: string; tekst: string; ruw: string; claims: string[]; tegen: string[]; oud: string | null; ingetrokken: string; geteld: boolean;
  hoe: 'nieuw' | 'gewijzigd' | 'verplaatst' | 'weg'; vorm: Vorm; eigen: boolean; kop: Kopverschil[];
  oordeel: string; toelichting: string; controle: Controle; leesnodig: boolean; bezwaar: string | null;
}
export interface Voorstel { id: string; aanleiding: string; reden: string; soort: string; door: string; zelf: boolean; op: string; titel: string; paginas: string[]; delen: Deel[] }
/** Een opmerking bij een zin of een artikel, of een antwoord daarop. `zin` is de tekst waar het over gaat. */
export interface Melding { id: string; plek: string; over: 'zin' | 'artikel'; antwoord_op: string; tekst: string; op: string; door: string; gesloten: boolean; pagina: string | null; zin: string | null }
export interface Besluit { pagina: string | null; op: string; door: string; besluit: 'goed' | 'af'; waar: string; aantal: number; reden: string; van: string | null; naar: string | null; terug: { soort: string; plek: string } | null }
export type Rol = 'lezer' | 'redacteur' | 'beoordelaar';
/** Hoe vaak een mens het eens was met de keurder, per oordeel van de keurder. */
export type Keuring = Record<string, { goed: number; af: number }>;
export interface Wiki {
  kb: string; titel: string; beschrijving: string; ik: { id: string; naam: string; rol: Rol }; maken: boolean;
  werken: Record<string, WikiWerk>; claims: Record<string, WikiClaim>; paginas: Artikel[]; relaties: Verband[]; tegenspraken: Tegenspraak[]; gewenst: { id: string; titel: string }[];
  voorstellen: Voorstel[]; meldingen: Melding[]; log: Besluit[]; geknoeid: { soort: string; plek: string; waar: string | null; tekst: string }[]; keuring: Keuring;
}
/** Wat Scholar bij de wiki weet: begrippen per artikel en stellingen waar hetzelfde citaat meeweegt. */
export interface WikiAntwoord extends Wiki {
  begrippen: Record<string, { id: string; nl: string }[]>; stellingen: Record<string, { id: string; tekst: string }[]>;
  personen?: { id: string; naam: string; rol: Rol }[];
}
export interface Kaft { id: string; titel: string; instituut: string; jaar: number; paginas: number }
export interface Maakstand { stap: number; regels: string[]; weg: { tekst: string; reden: string }[]; klaar: boolean; fout?: string | null; voorstel?: string | null }
export interface OkfUitslag { naam: string; titel?: string; voorstel?: string | null; gewijzigd?: number; nieuw?: number; weg?: number; verplaatst?: number; kop?: boolean; afgevallen?: { tekst: string; reden: string }[]; fout?: string }

// ---- Een heel artikel bewerken
export interface Aanhaling { werk: string; pagina: number; citaat: string }
export interface BladRegel { plek?: string; tekst: string; vorm: Vorm; eigen: boolean; claims: string[]; citaten: Aanhaling[] }
export interface BladSectie { orde?: string; kop: string; niveau: 2 | 3; regels: BladRegel[] }
/** Wat de schrijver voor zich had: de hash van de kop en van elke zin op de pagina. */
export interface Basis { kop?: string; zinnen: Record<string, string> }
/** Het artikel zoals het moet worden. De motor rekent het verschil met de wiki uit. */
export interface Blad { id?: string; titel: string; beschrijving: string; type: string; categorieen: string[]; andere_namen: string[]; reden?: string; basis: Basis; secties: BladSectie[]; proef?: boolean; vervangt?: string; weg?: boolean }
export interface Regeluitslag { ok: boolean; soort: 'zelfde' | 'nieuw' | 'gewijzigd' | 'verplaatst'; reden: string; cijfers: string[]; /** De tekst van een ander die er intussen staat; leeg als die ander de zin weghaalde. */ nu: string | null }
export interface Telling { nieuw: number; gewijzigd: number; verplaatst: number; weg: number; kop: boolean }
export interface BladUitslag { id: string | null; artikel: string; ok: boolean; regels: Regeluitslag[]; kop: string; telling: Telling; gebleven: string[]; let_op?: string }
/** Eén bijwerking van een artikel. */
export interface Moment extends Omit<Telling, 'kop'> { nr: number; op: string; door: string; van: string | null; aanleiding: string | null; reden: string | null; kop: Kopverschil[] }
export interface Weg { id: string; orde: string; tekst: string; reden: string }
export interface VanToen { moment: Moment; pagina: Artikel; weg: Weg[]; weggehaald: boolean; laatste: boolean }
export type VoorbeeldPagina = { id: string; titel: string; weggehaald: true } | { id: string; titel: string; weggehaald?: undefined; pagina: Artikel; weg: Weg[]; kop: Kopverschil[]; nieuw: boolean };
export interface Voorbeeld { id: string; paginas: VoorbeeldPagina[] }

export type PuntSoort = 'deels' | 'een-bron' | 'nieuwer' | 'verlopen' | 'los' | 'gewenst' | 'open' | 'gemist' | 'begrip';
export interface Punt {
  soort: PuntSoort; titel: string; uitleg: string; artikel?: string; zin?: string; werk?: string;
  /** Een zin uit een rapport die in het artikel nog ontbreekt. */
  citaat?: { werk: string; pagina: number; tekst: string; taal: string; uitspraak: string; bron: string };
  /** Waarmee de knop "Maak dit artikel" begint. */
  maak?: { onderwerp: string; werken: string[] };
}
export interface Gezondheid { punten: Punt[]; keuring: Keuring; zinnen: number; citaten: number; bronnen: number; onafhankelijk: number }
/** Waar de wiki een publicatie of begrip noemt. */
export interface Vermelding { artikel: string; titel: string; zinnen: { id: string; tekst: string }[] }

// ---- Tekst met verwijzingen en nadruk
/** Een stuk tekst met dezelfde opmaak. `doel` is het artikel waar het naar verwijst. */
export interface Tekstdeel { t: string; doel?: string; vet?: true; cursief?: true }
const letter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c), wit = (c: string | undefined) => !c || /\s/.test(c);
/** Leest `[tekst](artikel)`, `**vet**` en `_cursief_`. Volgt dezelfde regels als `kaal` in wiki/src/tekst.rs. */
export function ontleed(tekst: string, op: Omit<Tekstdeel, 't'> = {}): Tekstdeel[] {
  const uit: Tekstdeel[] = [];
  let los = '';
  const leeg = () => { if (los) uit.push({ t: los, ...op }); los = ''; }, binnen = (t: string, extra: Omit<Tekstdeel, 't'>) => { leeg(); uit.push(...ontleed(t, { ...op, ...extra })); };
  for (let i = 0; i < tekst.length;) {
    if (tekst[i] === '[') {
      const m = /^\[([^[\]]+)\]\(([a-z0-9-]+)\)/.exec(tekst.slice(i));
      if (m) { binnen(m[1], { doel: m[2] }); i += m[0].length; continue; }
    } else if (tekst.startsWith('**', i) && !wit(tekst[i + 2])) {
      let j = tekst.indexOf('**', i + 3);
      while (j > 0 && wit(tekst[j - 1])) j = tekst.indexOf('**', j + 1);
      if (j > 0) { binnen(tekst.slice(i + 2, j), { vet: true }); i = j + 2; continue; }
    } else if (tekst[i] === '_' && !letter(tekst[i - 1]) && !wit(tekst[i + 1]) && tekst[i + 1] !== '_') {
      let j = tekst.indexOf('_', i + 2);
      while (j > 0 && (wit(tekst[j - 1]) || letter(tekst[j + 1]))) j = tekst.indexOf('_', j + 1);
      if (j > 0) { binnen(tekst.slice(i + 1, j), { cursief: true }); i = j + 1; continue; }
    }
    los += tekst[i++];
  }
  leeg();
  return uit;
}
/** Het omgekeerde van `ontleed`. Spaties aan de rand vallen buiten de nadruk, anders leest niemand haar terug. */
export function schrijf(delen: Tekstdeel[]): string {
  const groep = (l: Tekstdeel[], k: 'vet' | 'cursief' | 'doel', om: (t: string, x: Tekstdeel, voor: string, na: string) => string, binnen: (l: Tekstdeel[]) => string): string => {
    const g: Tekstdeel[][] = [];
    for (const d of l) { const v = g.at(-1); if (v && v[0][k] === d[k]) v.push(d); else g.push([d]); }
    const t = g.map(binnen);
    return g.map((x, i) => {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t[i])!;
      return x[0][k] && m[2] ? `${m[1]}${om(m[2], x[0], m[1] || t[i - 1]?.at(-1) || '', m[3] || t[i + 1]?.[0] || '')}${m[3]}` : t[i];
    }).join('');
  };
  return groep(delen, 'vet', t => `**${t}**`, l => groep(l, 'cursief', (t, _, voor, na) => (letter(voor) || letter(na) ? t : `_${t}_`), m => groep(m, 'doel', (t, x) => `[${t.replace(/[[\]]/g, '')}](${x.doel})`, n => n.map(d => d.t).join(''))));
}
export const kaal = (t: string | null | undefined): string => ontleed(t ?? '').map(d => d.t).join('');
/** Het adres dat bij een titel hoort, zoals `slak` in de motor het maakt. */
export const slak = (t: string): string => [...t.toLowerCase()].map(c => (/[a-z0-9]/.test(c) ? c : 'éèëê'.includes(c) ? 'e' : 'ïí'.includes(c) ? 'i' : 'öó'.includes(c) ? 'o' : 'üú'.includes(c) ? 'u' : 'äáà'.includes(c) ? 'a' : '-')).join('').split('-').filter(Boolean).join('-').slice(0, 48).replace(/-+$/, '');

export const zinnenVan = (a: Artikel): Zin[] => a.secties.flatMap(s => s.zinnen);
/** De cellen van een tabelrij. */
export const cellen = (t: string): string[] => t.split('|').map(c => c.trim());
export type Blok<Z> = { soort: 'alinea'; zinnen: Z[] } | { soort: 'lijst'; genummerd: boolean; punten: Z[][] } | { soort: 'tabel'; kop?: Z; rijen: Z[] };
/** Zinnen onder elkaar als alinea's, lijsten en tabellen. */
export function blokken<Z extends { vorm: Vorm }>(zinnen: Z[]): Blok<Z>[] {
  const uit: Blok<Z>[] = [];
  for (const z of zinnen) {
    const b = uit.at(-1), v = z.vorm || '';
    if (v === 'punt' || v === 'nummer') { if (b?.soort === 'lijst' && b.genummerd === (v === 'nummer')) b.punten.push([z]); else uit.push({ soort: 'lijst', genummerd: v === 'nummer', punten: [[z]] }); }
    else if (v === 'tabelkop') uit.push({ soort: 'tabel', kop: z, rijen: [] });
    else if (v === 'tabelrij') { if (b?.soort === 'tabel') b.rijen.push(z); else uit.push({ soort: 'tabel', rijen: [z] }); }
    else if (v === '' && b?.soort === 'alinea') b.zinnen.push(z);
    else if (v === '' && b?.soort === 'lijst') b.punten.at(-1)!.push(z);
    else uit.push({ soort: 'alinea', zinnen: [z] });
  }
  return uit;
}

/** Een gesprek op de overlegpagina: de eerste opmerking met de antwoorden erop, oudste eerst. */
export interface Draad { begin: Melding; antwoorden: Melding[] }
export const draden = (w: Pick<Wiki, 'meldingen'>, pagina?: string): Draad[] => {
  const op = (a: Melding, b: Melding) => a.op.localeCompare(b.op);
  return w.meldingen.filter(m => !m.antwoord_op && (pagina === undefined || m.pagina === pagina)).sort(op).map(begin => ({ begin, antwoorden: w.meldingen.filter(m => m.antwoord_op === begin.id).sort(op) }));
};
/** Meldingen die nog op iemand wachten. */
export const openMeldingen = (w: Pick<Wiki, 'meldingen'>): Melding[] => w.meldingen.filter(m => !m.gesloten && !m.antwoord_op);

export interface Verschil { soort: 'nieuw' | 'gewijzigd' | 'verplaatst' | 'weg'; id: string; kop: string; oud?: string; nieuw?: string; /** Alleen de bronnen veranderden. */ bron?: true }
/** Wat er per zin anders is tussen twee versies van een artikel, in de volgorde van de nieuwe. */
export function paginaVerschil(oud: Artikel, nieuw: Artikel): { velden: Kopverschil[]; zinnen: Verschil[] } {
  const lijst = (a: Artikel) => a.secties.flatMap(s => s.zinnen.map(z => ({ z, kop: s.kop, sectie: s.orde }))), van = lijst(oud), naar = lijst(nieuw), was = new Map(van.map(x => [x.z.id, x])), is = new Set(naar.map(x => x.z.id));
  const koppen = (a: Artikel) => a.secties.filter(s => s.kop).map(s => `${s.niveau > 2 ? '- ' : ''}${s.kop}`).join('; ');
  const velden = ([['Titel', a => a.titel], ['Samenvatting', a => a.beschrijving], ['Soort', a => a.type], ['Categorieën', a => a.categorieen.join('; ')], ['Andere namen', a => a.andere_namen.join('; ')], ['Koppen', koppen]] as [string, (a: Artikel) => string][]).map(([veld, f]) => ({ veld, oud: f(oud), nu: f(nieuw) })).filter(x => x.oud !== x.nu);
  // Alleen wat uit de volgorde springt is verplaatst; de rest schoof mee. Dat is alles buiten de langste rij die gelijk bleef.
  const rang = new Map(van.map((x, i) => [x.z.id, i])), rij = naar.filter(x => was.has(x.z.id)), n = rij.map(x => rang.get(x.z.id)!), lengte = n.map(() => 1), vorige = n.map(() => -1);
  n.forEach((x, i) => { for (let j = 0; j < i; j++) if (n[j] < x && lengte[j] >= lengte[i]) { lengte[i] = lengte[j] + 1; vorige[i] = j; } });
  const vast = new Set<string>(), zinnen: Verschil[] = [];
  for (let i = lengte.indexOf(Math.max(0, ...lengte)); i >= 0; i = vorige[i]) vast.add(rij[i].z.id);
  for (const { z, kop, sectie } of naar) {
    const o = was.get(z.id)?.z;
    if (!o) zinnen.push({ soort: 'nieuw', id: z.id, kop, nieuw: z.tekst });
    else if (o.tekst !== z.tekst) zinnen.push({ soort: 'gewijzigd', id: z.id, kop, oud: o.tekst, nieuw: z.tekst });
    else if ([...o.claims].sort().join() !== [...z.claims].sort().join() || o.eigen !== z.eigen) zinnen.push({ soort: 'gewijzigd', id: z.id, kop, oud: o.tekst, nieuw: z.tekst, bron: true });
    else if (!vast.has(z.id) || was.get(z.id)!.sectie !== sectie || (o.vorm || 'alinea') !== (z.vorm || 'alinea')) zinnen.push({ soort: 'verplaatst', id: z.id, kop, nieuw: z.tekst });
  }
  return { velden, zinnen: [...zinnen, ...van.filter(x => !is.has(x.z.id)).map(x => ({ soort: 'weg' as const, id: x.z.id, kop: x.kop, oud: x.z.tekst }))] };
}

export interface Stukje { s: '=' | '+' | '-'; t: string }
/** Woord voor woord wat er weg is en wat er bij kwam. */
export function woordDiff(a: string, b: string): Stukje[] {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/), m = x.length, l = y.length;
  const L = Array.from({ length: m + 1 }, () => new Uint16Array(l + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = l - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const uit: Stukje[] = [], zet = (s: Stukje['s'], t: string) => { const v = uit.at(-1); if (v?.s === s) v.t += t; else uit.push({ s, t }); };
  let i = 0, j = 0;
  while (i < m || j < l) {
    if (i < m && j < l && x[i] === y[j]) { zet('=', x[i]); i++; j++; }
    else if (j >= l || (i < m && L[i + 1][j] >= L[i][j + 1])) zet('-', x[i++]);
    else zet('+', y[j++]);
  }
  return uit;
}
/** Welk deel van de langste tekst gelijk bleef. Onder de helft leest een woordverschil niet meer. */
export const gelijk = (d: Stukje[], a: string, b: string): number => d.filter(x => x.s === '=').reduce((t, x) => t + x.t.trim().length, 0) / Math.max(a.length, b.length, 1);
