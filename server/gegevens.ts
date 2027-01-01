// Leest de goudlaag en legt de verbanden die de API nodig heeft. Alles in geheugen: een paar duizend werken.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Hoofdstuk } from '../shared/opbouw.ts';
import { INGEST, type Begrip, type Dataset, type DocumentMeta, type Stelling, type Term, type Treffer, type Uitgelezen, type UitgelezenWerk, type Uitspraak, type VerwijzingPlek, type Werk, type WerkKort, type Woordindex } from '../shared/types.ts';
import { raadTaal } from '../shared/taal.ts';
import { namen, uitgeverVan } from '../shared/uitgever.ts';
import { tekstHier } from './documenten.ts';
import { plat } from './tekst.ts';
import { Zoeker, type IndexDocument } from './zoek.ts';

const lees = <T>(p: string): T => JSON.parse(gunzipSync(readFileSync(p)).toString('utf8')) as T;
/** Verwijzingen uit alle volledige teksten, naast wat de goudlaag in de 52 gelezen rapporten vond. */
function voegVerwijzingenToe(d: Dataset, v: Record<string, Record<string, VerwijzingPlek>>): void {
  for (const w of d.werken) { const x = v[w.id]; if (x) { w.verwijst = [...new Set([...(w.verwijst ?? []), ...Object.keys(x)])].sort(); w.verwijstOp = x; } }
}
export interface AuteurKaart { naam: string; sleutel: string; werken: string[] }

/** Woorden waaraan een korte Nederlandse titel te herkennen is, nagelopen op alle titels waar `raadTaal` niet uitkomt. */
const NL_TITEL = /nederland|rapport(?:age)?\b|waterstof|enqu[eê]te|collectieve|luchtkwaliteit|interviewdata|voertuigen|energiebesparing|destructieve|verkenning|overheids|rondom|woningeigenaren|belgisch|zansteen/i;

export class Gegevens {
  readonly d: Dataset;
  readonly werk = new Map<string, Werk>();
  readonly begrip = new Map<string, Begrip>();
  readonly stelling = new Map<string, Stelling>();
  readonly uitspraak = new Map<string, Uitspraak>();
  readonly uitsprakenVan = new Map<string, Uitspraak[]>();
  readonly geciteerdDoor = new Map<string, string[]>();
  /** Werk → stellingen en ketenonderdelen waarin het als bewijs dient. */
  readonly inStelling = new Map<string, Set<string>>();
  readonly auteur = new Map<string, AuteurKaart>();
  zoeker: Zoeker;
  /** Wordt na elke herbouw van de zoekindex aangeroepen, om de index in IndentiaDB bij te werken. */
  bijNieuweZoeker?: (z: Zoeker, nieuw?: IndexDocument[]) => void;
  /** Wat via de berichtenbus binnenkwam (server/ingest.ts). Staat niet in `d`: dat blijft de vaste verzameling. */
  #ingest: Werk[] = []; #nieuwer = new Map<string, string[]>(); #woorden?: Woordindex; #onderAantal = 0;
  /** Begrippen en metadata die Lexicon uit de gelezen rapporten haalde. */
  readonly u: Uitgelezen;
  readonly term = new Map<string, Term>();
  readonly termenVan = new Map<string, Term[]>();
  readonly gelezen = new Map<string, UitgelezenWerk>();
  /** De hoofdstukken van elk omgezet document (pipeline/opbouw.ts). */
  opbouw: Record<string, Hoofdstuk[]> = {};
  /** Rapporten waarvan de PDF, Markdown en DocLang hier te openen zijn; leeg als er geen opslag is ingesteld. */
  documenten: { has: (id: string) => boolean; get: (id: string) => Pick<DocumentMeta, 'id' | 'paginas' | 'url' | 'doclang' | 'ingest' | 'delen' | 'besloten'> | undefined } = new Map();
  /** Waar een AI-samenvatting van een publicatie op kan steunen; de samenvatter weet dat. */
  samenBasis: (id: string) => WerkKort['samen'] = () => undefined;

  /** `metIngest` houdt de woordindex vast, want die is nodig als er een document bij komt. */
  constructor(d: Dataset, woorden: Woordindex, u: Uitgelezen = { lexicon: '', model: '', werken: [], termen: [] }, metIngest = false) {
    this.d = d; this.u = u; if (metIngest) this.#woorden = woorden;
    for (const w of u.werken) this.gelezen.set(w.id, w);
    for (const t of u.termen) { this.term.set(t.id, t); for (const v of t.in) { const l = this.termenVan.get(v.werk); if (l) l.push(t); else this.termenVan.set(v.werk, [t]); } }
    // De catalogus van NLR noemt een paar honderd Engelse publicaties Nederlands. Bij een gelezen rapport is de taal al uit de tekst bepaald.
    // Titels zonder lidwoord of voegwoord (137) beslist de lijst hieronder; het taalveld van NLR telt daarbij niet mee.
    for (const w of d.werken) if (!(w.volledig && w.tekstlaag)) w.taal = raadTaal(`${w.titel}. ${w.samenvatting ?? ''}`) ?? (NL_TITEL.test(w.titel) ? 'nl' : w.instituut === 'NLR' ? 'en' : w.taal);
    for (const w of d.werken) this.werk.set(w.id, w);
    for (const b of d.begrippen) this.begrip.set(b.id, b);
    for (const u of d.uitspraken) { this.uitspraak.set(u.id, u); const l = this.uitsprakenVan.get(u.werk); if (l) l.push(u); else this.uitsprakenVan.set(u.werk, [u]); }
    for (const w of d.werken) for (const v of w.verwijst ?? []) this.geciteerdDoor.set(v, [...(this.geciteerdDoor.get(v) ?? []), w.id]);
    for (const s of d.stellingen.stellingen) {
      this.stelling.set(s.id, s);
      for (const b of s.bewijs) { const x = this.inStelling.get(b.werk) ?? new Set<string>(); x.add(s.id); this.inStelling.set(b.werk, x);
        if (!this.uitspraak.has(b.uitspraak)) this.uitspraak.set(b.uitspraak, { id: b.uitspraak, werk: b.werk, pagina: b.pagina, citaat: b.citaat, soort: 'bevinding', stellig: true, getal: /\d/.test(b.citaat), taal: b.taal, begrippen: [], bewijs: true }); }
    }
    this.#auteurs();
    this.zoeker = this.#index([woorden]);
  }
  #auteurs(): void {
    this.auteur.clear();
    for (const w of this.alle) for (const a of w.auteurs ?? []) {
      const k = plat(a), x = this.auteur.get(k);
      if (x) x.werken.push(w.id); else this.auteur.set(k, { naam: a, sleutel: k, werken: [w.id] });
    }
  }
  #index(woorden: readonly Woordindex[]): Zoeker {
    const z = new Zoeker({ werken: this.alle, uitspraken: this.d.uitspraken, begrippen: this.d.begrippen, woorden, kort: id => this.kort(id) });
    // Dezelfde externe index in IndentiaDB blijft gelden over een herbouw heen; `bijNieuweZoeker` ververst de inhoud.
    if (this.zoeker?.ig) z.ig = this.zoeker.ig;
    return z;
  }
  /** Alle publicaties: de vaste verzameling en wat er via de berichtenbus binnenkwam. */
  get alle(): Werk[] { return this.#ingest.length ? [...this.d.werken, ...this.#ingest] : this.d.werken; }
  /** Vervangt alles wat er via de berichtenbus binnenkwam en bouwt de zoekindex opnieuw op. */
  zetIngest(l: readonly { werk: Werk; woorden: Woordindex; /** Alleen de tekst is nieuw: hij hoort bij deze publicatie. */ onder?: string }[]): void {
    if (!this.#woorden) throw new Error('Gegevens.lees kreeg niet mee dat er documenten bij komen');
    const oud = this.#ingest, lijst = l.filter(x => !x.onder), nieuw = lijst.map(x => x.werk), onderNu = l.length - lijst.length;
    const alleenToevoegen = onderNu === 0 && this.#onderAantal === 0 && nieuw.length >= oud.length && oud.every((w, i) => nieuw[i] === w);
    this.#onderAantal = onderNu;
    for (const w of this.#ingest) this.werk.delete(w.id);
    this.#ingest = nieuw; this.#nieuwer.clear();
    for (const w of this.#ingest) { this.werk.set(w.id, w); for (const v of w.versies ?? []) this.#nieuwer.set(v, [...(this.#nieuwer.get(v) ?? []), w.id]); }
    this.#auteurs();
    if (alleenToevoegen) {
      const toe = lijst.slice(oud.length);
      if (toe.length) {
        const documenten = this.zoeker.voegToe(toe.map(x => x.werk), toe.map(x => x.woorden));
        this.bijNieuweZoeker?.(this.zoeker, documenten);
      }
      return;
    }
    this.zoeker = this.#index([this.#woorden, ...l.filter(x => !x.onder || !this.werk.get(x.onder)?.volledig).map(x => (x.onder ? { ...x.woorden, documenten: [x.onder] } : x.woorden))]);
    this.bijNieuweZoeker?.(this.zoeker);
  }
  /** Andere versies van dezelfde publicatie, ook als die via de berichtenbus kwamen. */
  versies(id: string): string[] { return [...(this.werk.get(id)?.versies ?? []), ...(this.#nieuwer.get(id) ?? [])]; }
  static lees(map: string, metIngest = false): Gegevens {
    const d = lees<Dataset>(join(map, 'scholar.json.gz')), v = join(map, 'verwijzingen.json.gz');
    if (existsSync(v)) voegVerwijzingenToe(d, lees<Record<string, Record<string, VerwijzingPlek>>>(v));
    const G = new Gegevens(d, lees<Woordindex>(join(map, 'woordindex.json.gz')), lees<Uitgelezen>(join(map, 'uitgelezen.json.gz')), metIngest), o = join(map, 'opbouw.json.gz');
    if (existsSync(o)) G.opbouw = lees<Record<string, Hoofdstuk[]>>(o);
    return G;
  }

  kort(id: string): WerkKort {
    const w = this.werk.get(id)!, doc = this.documenten.get(id), ingest = id.startsWith(INGEST), pdf = ingest ? undefined : w.pdf ?? doc?.url, samen = this.samenBasis(id), velden = this.gelezen.get(id)?.velden, opdracht = velden?.find(v => v.veld === 'opdrachtgever')?.waarde;
    return {
      id: w.id, instituut: w.instituut, gebied: this.zoeker.gebied(id), titel: w.titel, auteurs: w.auteurs ?? [], jaar: w.jaar, datum: w.datum, soort: w.soort, taal: w.taal, url: w.url,
      ...(w.nummer ? { nummer: w.nummer } : {}), ...(w.bron ? { bron: w.bron } : {}), ...(pdf ? { pdf } : {}),
      volledig: !!w.volledig, ...(doc ? { document: true as const } : {}), ...(doc && tekstHier(doc) ? { vrij: true as const } : {}), ...(doc?.doclang && tekstHier(doc) ? { doclang: true as const } : {}), ...(doc?.delen ? { delen: true as const } : {}), ...(w.zonderAdres ? { zonderAdres: true as const } : {}), ...(samen ? { samen } : {}), geciteerdDoor: this.geciteerdDoor.get(id)?.length ?? 0, versies: this.versies(id).length, uitspraken: this.uitsprakenVan.get(id)?.length ?? 0, stellingen: this.inStelling.get(id)?.size ?? 0,
      begrippen: (w.begrippen ?? []).slice(0, 4).map(b => ({ id: b, nl: this.begrip.get(b)!.nl })),
      uitgever: uitgeverVan(w, velden), ...(opdracht ? { opdrachtgever: opdracht } : {}),
      ...(!w.auteurs?.length && velden ? ((l: string[]) => (l.length ? { auteursRapport: l } : {}))(namen(velden.find(v => v.veld === 'auteur')?.waarde ?? '')) : {}),
    };
  }
  /** Wat Lexicon uit dit rapport las, met de begrippen die er het meest toe doen. */
  lexicon(id: string): Treffer['lexicon'] {
    const g = this.gelezen.get(id);
    if (!g?.velden.length) return undefined;
    const kern = (this.termenVan.get(id) ?? []).map(t => ({ t, v: t.in.find(v => v.werk === id)! })).sort((a, b) => Number(b.v.bepaling) - Number(a.v.bepaling) || b.v.aantal - a.v.aantal).slice(0, 10).sort((a, b) => b.v.aantal - a.v.aantal);
    return { velden: g.velden.map(({ fragment: _f, ...v }) => v), termen: g.termen, kern: kern.map(({ t, v }) => ({ id: t.id, nl: t.nl, ...(t.en && t.en !== t.nl ? { en: t.en } : {}), aantal: v.aantal })) };
  }
}
