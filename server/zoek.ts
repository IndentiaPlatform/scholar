// Zoeken in werken en uitspraken: Scholar stelt de clausules samen (met begrippen/SKOS als brug tussen
// Nederlands en Engels), rekent de trefferlijst samen, filtert en markeert. De woorden- en zinsscores komen
// altijd uit IndentiaDB (/rdf-search/query) via `ig`. Er is geen eigen BM25- of woordenindex in Node.
import { GEBIED, gebiedVan, type Gebied } from '../shared/gebied.ts';
import type { Begrip, Facet, Treffer, Uitspraak, UitspraakTreffer, Werk, WerkKort, Woordindex, ZoekAntwoord } from '../shared/types.ts';
import { NogNietKlaar } from './http.ts';
import { fragment, isStop, markeer, plat, stam, tokens } from './tekst.ts';

/** Een zoeker buiten dit proces (de persistente index in IndentiaDB) voor werken, uitspraken en volledige tekst. */
export interface BibliografieZoeker {
  /** Is de index in IndentiaDB geladen en klaar voor vragen? */
  readonly klaar?: boolean;
  /** Score per werk- of uitspraak-id voor één clausule (AND over de stammen, met voorvoegseluitbreiding). */
  zoekWoorden(soort: 'werken' | 'uitspraken', stammen: readonly string[]): Promise<Map<string, number>>;
  /** Ids van werken of uitspraken waarin de exacte zin staat (titel, samenvatting en citaten). */
  zoekZin(soort: 'werken' | 'uitspraken', zin: string): Promise<Set<string>>;
  /** Per werk-id de bladzijden waarop alle stammen samen staan (volledige tekst in IndentiaDB). */
  paginasPerWerk(stammen: readonly string[], werkIds?: readonly string[]): Promise<Map<string, number[]>>;
}

export interface IndexDocument { id: string; lengte: number; termen: [string, number][]; /** Platte tekst voor exacte zin-zoekopdrachten in IndentiaDB. */ zinTekst: string }
export interface IndexInhoud { werken: IndexDocument[]; uitspraken: IndexDocument[] }

export interface Vraag { woorden: string[]; zinnen: string[]; niet: string[]; auteur: string[]; nummer?: string }
/** "exacte woorden", auteur:naam, -uitsluiten. De rest is gewoon zoeken. */
export function ontleed(q: string): Vraag {
  const v: Vraag = { woorden: [], zinnen: [], niet: [], auteur: [] };
  for (const m of q.slice(0, 400).matchAll(/(-)?(?:(auteur|author):)?(?:"([^"]+)"|(\S+))/gi)) {
    const tekst = (m[3] ?? m[4] ?? '').trim();
    if (!tekst || tekst === '-') continue;
    if (m[2]) v.auteur.push(plat(tekst));
    else if (m[1]) v.niet.push(...tokens(tekst));
    else if (m[3]) v.zinnen.push(tekst);
    else v.woorden.push(tekst.replace(/["“”]/g, ''));
  }
  return v;
}

export interface Filters { gebied?: string[]; instituut?: string[]; soort?: string[]; taal?: string[]; begrip?: string[]; van?: number; tot?: number; volledig?: boolean }
export interface ZoekOpties extends Filters { q: string; sorteer?: 'relevantie' | 'datum'; pagina?: number; perPagina?: number; uitbreiden?: boolean }

interface Clausule { naam: string; stammen: string[]; docs: Map<number, number>; /** Documenten die op de woorden zelf raakten (zonder begripverrijking). */ woordDocs: Set<number>; begrip?: Begrip }
const SOORTNAAM: Record<string, string> = { rapport: 'Rapport', artikel: 'Artikel of paper', vakblad: 'Vakblad', congresbijdrage: 'Congresbijdrage', proefschrift: 'Proefschrift', presentatie: 'Presentatie', hoofdstuk: 'Hoofdstuk', boek: 'Boek', overig: 'Overig' };

/** Hele milliseconden sinds `t0`, minstens één. */
const verstreken = (t0: number) => Math.max(1, Math.round(performance.now() - t0));

/** Gewichten en documentlengte van één werk, uitsluitend om ze naar de index in IndentiaDB te schrijven. */
function werkTermen(w: Werk, paginasPerStam: Map<string, Set<number>> | undefined): { lengte: number; termen: Map<string, number> } {
  const termen = new Map<string, number>();
  let lengte = 0;
  const add = (s: string | undefined, gewicht: number) => { if (!s) return; for (const t of tokens(s)) { termen.set(t, (termen.get(t) ?? 0) + gewicht); lengte++; } };
  add(w.titel, 5); add(w.titelAlt, 3); add(w.auteurs?.join(' '), 3); add(w.trefwoorden?.join(' '), w.instituut === 'MARIN' ? 0.4 : 1.5); add(w.samenvatting, 1);
  if (w.nummer) { const k = plat(w.nummer); termen.set(k, (termen.get(k) ?? 0) + 8); lengte++; add(w.nummer, 2); }
  if (paginasPerStam) for (const [s, ps] of paginasPerStam) termen.set(s, (termen.get(s) ?? 0) + Math.min(1.6, 0.2 * Math.sqrt(ps.size)));
  return { lengte, termen };
}

/** Pagina's per stam voor elk werk (alleen gebruikt tijdens het opbouwen van de schrijfdata, niet bewaard). */
function stamPaginas(werkIds: readonly string[], woorden: readonly Woordindex[]): Map<number, Map<string, Set<number>>> {
  const nr = new Map(werkIds.map((id, i) => [id, i])), uit = new Map<number, Map<string, Set<number>>>();
  for (const x of woorden) {
    const docs = x.documenten.map(id => nr.get(id) ?? -1);
    for (const [woord, plaatsen] of Object.entries(x.woorden)) {
      const s = stam(woord);
      if (isStop(woord)) continue;
      for (const [doc, ...ps] of plaatsen) {
        const i = docs[doc];
        if (i === undefined || i < 0) continue;
        let m = uit.get(i); if (!m) uit.set(i, (m = new Map()));
        let set = m.get(s); if (!set) m.set(s, (set = new Set()));
        for (const p of ps) set.add(p);
      }
    }
  }
  return uit;
}

const lijstVanTermen = (termen: Map<string, number>): [string, number][] => [...termen];

export class Zoeker {
  readonly werken: Werk[];
  readonly #uitspraken: Uitspraak[];
  readonly #kort: (id: string) => WerkKort;
  readonly #nr = new Map<string, number>();
  readonly #uNr = new Map<string, number>();
  readonly #begrippen: Map<string, Begrip>;
  readonly #smaller = new Map<string, string[]>();
  readonly #labels = new Map<string, Begrip>();
  readonly #perBegrip = new Map<string, Set<number>>();
  readonly #perUitspraakBegrip = new Map<string, number[]>();
  /** begrip → uitspraken uit werken met dat begrip in de titel: de context van een zin die het onderwerp zelf niet noemt. */
  readonly #uContext = new Map<string, number[]>();
  readonly #woorden: readonly Woordindex[];
  /** Laatst berekende termgewichten, uitsluitend als invoer voor de bibliografische index van IndentiaDB. */
  #schrijfData: IndexInhoud;
  /** Per publicatie het vakgebied, in de volgorde van `werken`. */
  #gebied: Gebied[];
  /** De persistente index in IndentiaDB. Zonder `ig` (of als hij nog laadt) geeft zoeken een 503 met Retry-After. */
  ig?: BibliografieZoeker;

  constructor(d: { werken: Werk[]; uitspraken: Uitspraak[]; begrippen: Begrip[]; woorden: readonly Woordindex[]; kort: (id: string) => WerkKort }) {
    this.werken = [...d.werken]; this.#uitspraken = d.uitspraken; this.#kort = d.kort; this.#woorden = d.woorden;
    this.#begrippen = new Map(d.begrippen.map(b => [b.id, b]));
    d.werken.forEach((w, i) => this.#nr.set(w.id, i));
    d.uitspraken.forEach((u, i) => this.#uNr.set(u.id, i));
    for (const b of d.begrippen) {
      if (b.ruimer) this.#smaller.set(b.ruimer, [...(this.#smaller.get(b.ruimer) ?? []), b.id]);
      for (const l of [b.nl, b.en, ...b.ook]) { const k = tokens(l).join(' '); if (k && !this.#labels.has(k)) this.#labels.set(k, b); }
    }
    for (const u of d.uitspraken) for (const b of u.begrippen) this.#perUitspraakBegrip.set(b, [...(this.#perUitspraakBegrip.get(b) ?? []), this.#uNr.get(u.id)!]);
    d.werken.forEach((w, i) => { for (const b of w.begrippen ?? []) { let s = this.#perBegrip.get(b); if (!s) this.#perBegrip.set(b, (s = new Set())); s.add(i); } });
    this.#gebied = d.werken.map(w => this.#berekenGebied(w));
    const labels = d.begrippen.map(b => [b.id, [b.nl, b.en, ...b.ook].map(l => ` ${tokens(l).join(' ')} `)] as const);
    const inTitel = new Map<string, string[]>();
    d.uitspraken.forEach((z, i) => {
      const w = this.werken[this.#nr.get(z.werk)!];
      let bs = inTitel.get(w.id);
      if (!bs) { const t = ` ${tokens(w.titel).join(' ')} `; inTitel.set(w.id, (bs = labels.filter(([, ls]) => ls.some(l => l.length > 2 && t.includes(l))).map(([b]) => b))); }
      for (const b of bs) if (!z.begrippen.includes(b)) this.#uContext.set(b, [...(this.#uContext.get(b) ?? []), i]);
    });
    this.#schrijfData = { werken: this.#werkSchrijfData(this.werken, stamPaginas(this.werken.map(w => w.id), this.#woorden)), uitspraken: this.#uitspraakSchrijfData() };
  }

  #berekenGebied(w: Werk): Gebied { return gebiedVan(w, b => Math.log(Math.max(this.werken.length, 1) / (this.#perBegrip.get(b)?.size ?? 1))); }

  /** Termgewichten van werken voor het vullen van de persistente index in IndentiaDB. */
  #werkSchrijfData(werken: readonly Werk[], stamPaginasPerDoc: Map<number, Map<string, Set<number>>>): IndexDocument[] {
    const citaatPerWerk = new Map<string, string[]>();
    for (const z of this.#uitspraken) if (z.pagina > 0) citaatPerWerk.set(z.werk, [...(citaatPerWerk.get(z.werk) ?? []), z.citaat]);
    return werken.map((w, i) => {
      const { lengte, termen } = werkTermen(w, stamPaginasPerDoc.get(i));
      const zinTekst = `${w.titel} ${w.titelAlt ?? ''} ${w.samenvatting ?? ''} ${(citaatPerWerk.get(w.id) ?? []).join(' ')}`;
      return { id: w.id, lengte, termen: lijstVanTermen(termen), zinTekst };
    });
  }

  #uitspraakSchrijfData(): IndexDocument[] {
    return this.#uitspraken.map(z => {
      const w = this.werken[this.#nr.get(z.werk)!], termen = new Map<string, number>();
      let lengte = 0;
      for (const t of tokens(z.citaat)) { termen.set(t, (termen.get(t) ?? 0) + 1); lengte++; }
      for (const t of new Set(tokens(w?.titel ?? ''))) termen.set(t, (termen.get(t) ?? 0) + 0.3);
      return { id: z.id, lengte, termen: lijstVanTermen(termen), zinTekst: z.citaat };
    });
  }

  get zoekKlaar(): boolean { return !!this.ig && this.ig.klaar !== false; }

  #ig(): BibliografieZoeker {
    if (!this.ig || this.ig.klaar === false) throw new NogNietKlaar('De zoekindex van IndentiaDB wordt nog opgebouwd.');
    return this.ig;
  }

  /** Zet een IndentiaDB-fout om naar een nette 503 met Retry-After, zonder ooit lokaal te zoeken. */
  async #viaIg<T>(f: () => Promise<T>): Promise<T> {
    try { return await f(); }
    catch (e) {
      if (e instanceof NogNietKlaar) throw e;
      console.error(`IndentiaDB-zoekindex niet beschikbaar: ${(e as Error).message.slice(0, 200)}`);
      throw new NogNietKlaar('De zoekindex van IndentiaDB is nu niet bereikbaar. Probeer het zo opnieuw.');
    }
  }

  /** Voegt nieuwe werken toe aan de verzameling en geeft hun termgewichten voor IndentiaDB terug. */
  voegToe(nieuw: readonly Werk[], woorden: readonly Woordindex[] = []): IndexDocument[] {
    if (!nieuw.length) return [];
    const start = this.werken.length;
    for (const w of nieuw) {
      const i = this.werken.length;
      this.werken.push(w); this.#nr.set(w.id, i);
      for (const b of w.begrippen ?? []) { let s = this.#perBegrip.get(b); if (!s) this.#perBegrip.set(b, (s = new Set())); s.add(i); }
      this.#gebied.push(this.#berekenGebied(w));
    }
    const docs = this.#werkSchrijfData(nieuw, stamPaginas(nieuw.map(w => w.id), woorden));
    this.#schrijfData.werken.push(...docs);
    // Vakgebieden hangen af van de verzamelgroottes: werk ze bij de resterende bestaande werken bij.
    for (let i = 0; i < start; i++) this.#gebied[i] = this.#berekenGebied(this.werken[i]);
    return docs.map(d => ({ ...d }));
  }

  /** De termgewichten en lengtes om ze in IndentiaDB te indexeren. */
  indexData(): IndexInhoud {
    return { werken: this.#schrijfData.werken.map(d => ({ ...d })), uitspraken: this.#schrijfData.uitspraken.map(d => ({ ...d })) };
  }

  #groepen(v: Vraag, uitbreiden: boolean): { naam: string; stammen: string[]; begrip?: Begrip }[] {
    const w = v.woorden.flatMap(x => { const t = tokens(x); return t.length ? [{ ruw: x, stam: t[0], alle: t }] : []; });
    const uit: { naam: string; stammen: string[]; begrip?: Begrip }[] = [];
    for (let i = 0; i < w.length;) {
      let n = 1, begrip: Begrip | undefined;
      if (uitbreiden) for (let k = Math.min(4, w.length - i); k >= 1; k--) {
        const b = this.#labels.get(w.slice(i, i + k).map(x => x.stam).join(' ')) ?? (k === 1 ? this.#labels.get(w[i].alle.join(' ')) : undefined);
        if (b) { n = k; begrip = b; break; }
      }
      const deel = w.slice(i, i + n);
      uit.push({ naam: deel.map(x => x.ruw).join(' '), stammen: deel.map(x => x.stam), ...(begrip ? { begrip } : {}) });
      i += n;
    }
    return uit;
  }

  #idf(df: number, n: number): number { return Math.log(1 + (n - df + 0.5) / (df + 0.5)); }

  #verrijkClausule(g: { naam: string; stammen: string[]; begrip?: Begrip }, docs: Map<number, number>, tag: (b: string) => Iterable<number> | undefined, rond: ((b: string) => Iterable<number> | undefined) | undefined, n: number): Clausule {
    const woordDocs = new Set(docs.keys()), { begrip } = g;
    if (begrip) {
      const plus = (b: string, factor: number, van = tag) => { const t = van(b); if (!t) return; const l = [...t]; const s = factor * this.#idf(l.length, n) * 2.4; for (const d of l) docs.set(d, (docs.get(d) ?? 0) + s); };
      plus(begrip.id, 1);
      if (rond) plus(begrip.id, 0.35, rond);
      for (const s of this.#smaller.get(begrip.id) ?? []) plus(s, 0.5);
    }
    return { naam: g.naam, stammen: g.stammen, docs, woordDocs, begrip };
  }

  /** Clausules waarvan elke woordscore uit de persistente index van IndentiaDB komt. */
  #clausulesIg(v: Vraag, soort: 'werken' | 'uitspraken', uitbreiden: boolean, tag: (b: string) => Iterable<number> | undefined, rond?: (b: string) => Iterable<number> | undefined): Promise<Clausule[]> {
    const ig = this.#ig(), n = soort === 'werken' ? this.werken.length : this.#uitspraken.length;
    return Promise.all(this.#groepen(v, uitbreiden).map(async g => {
      const scores = await ig.zoekWoorden(soort, g.stammen), docs = new Map<number, number>();
      for (const [id, score] of scores) { const i = soort === 'werken' ? this.#nr.get(id) : this.#uNr.get(id); if (i !== undefined) docs.set(i, score); }
      return this.#verrijkClausule(g, docs, tag, rond, n);
    }));
  }

  async zoek(o: ZoekOpties): Promise<ZoekAntwoord> {
    const t0 = performance.now(), ig = this.#ig();
    const v = ontleed(o.q), perPagina = Math.min(o.perPagina ?? 20, 100), pagina = Math.max(o.pagina ?? 1, 1);
    const { clausules, zinDocs, nietDocs } = await this.#viaIg(async () => {
      const [clausules, zinDocs, nietDocs] = await Promise.all([
        this.#clausulesIg(v, 'werken', o.uitbreiden !== false, b => this.#perBegrip.get(b)),
        Promise.all(v.zinnen.map(z => this.#zinDocs(z))),
        Promise.all(v.niet.map(async n => new Set((await ig.zoekWoorden('werken', [n])).keys()))),
      ]);
      return { clausules, zinDocs, nietDocs };
    });
    const verplicht: Map<number, number>[] = [...zinDocs];
    for (const a of v.auteur) verplicht.push(new Map(this.werken.flatMap((w, i) => (w.auteurs?.some(n => plat(n).includes(a)) ? [[i, 1] as const] : []))));
    const zoekt = clausules.length + verplicht.length > 0;
    let score = new Map<number, number>(), verruimd = false;
    if (!zoekt) this.werken.forEach((_, i) => score.set(i, 0));
    else {
      const alle = [...verplicht, ...clausules.map(c => c.docs)].sort((a, b) => a.size - b.size);
      for (const d of alle[0].keys()) if (alle.every(m => m.has(d))) score.set(d, alle.reduce((n, m) => n + m.get(d)!, 0));
      if (score.size === 0 && clausules.length > 1) { // geen werk met alle woorden: toon wat het meest overeenkomt
        verruimd = true;
        for (const c of clausules) for (const [d, s] of c.docs) if (verplicht.every(m => m.has(d))) score.set(d, (score.get(d) ?? 0) + s);
        const geraakt = new Map<number, number>();
        for (const c of clausules) for (const d of c.docs.keys()) geraakt.set(d, (geraakt.get(d) ?? 0) + 1);
        const min = Math.ceil(clausules.length / 2);
        score = new Map([...score].filter(([d]) => geraakt.get(d)! >= min).map(([d, s]) => [d, s * geraakt.get(d)! / clausules.length]));
      }
    }
    if (nietDocs.length) {
      const weg = new Set<number>();
      for (const ids of nietDocs) for (const id of ids) { const d = this.#nr.get(id); if (d !== undefined) weg.add(d); }
      for (const d of weg) score.delete(d);
    }

    const eis: Record<string, (w: Werk) => boolean> = {
      gebied: w => !o.gebied?.length || o.gebied.includes(this.gebied(w.id)),
      instituut: w => !o.instituut?.length || o.instituut.includes(w.instituut), soort: w => !o.soort?.length || o.soort.includes(w.soort),
      taal: w => !o.taal?.length || o.taal.includes(w.taal), begrip: w => !o.begrip?.length || o.begrip.every(b => w.begrippen?.includes(b)),
      volledig: w => !o.volledig || !!w.volledig, jaar: w => (!o.van || w.jaar >= o.van) && (!o.tot || w.jaar <= o.tot),
    };
    const tel = (behalve: string, sleutels: (w: Werk) => string[]) => {
      const m = new Map<string, number>(), e = Object.entries(eis).filter(([k]) => k !== behalve).map(([, f]) => f);
      for (const d of score.keys()) { const w = this.werken[d]; if (e.every(f => f(w))) for (const k of sleutels(w)) m.set(k, (m.get(k) ?? 0) + 1); }
      return m;
    };
    const facet = (m: Map<string, number>, naam: (k: string) => string, max = 12): Facet[] =>
      [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max).map(([id, aantal]) => ({ id, naam: naam(id), aantal }));
    const begripTel = tel('', w => w.begrippen ?? []);
    const over = [...score].filter(([d]) => Object.values(eis).every(f => f(this.werken[d])));
    const datum = (a: number, b: number) => (this.werken[a].datum < this.werken[b].datum ? 1 : this.werken[a].datum > this.werken[b].datum ? -1 : a - b);
    // Bij gelijke relevantie wint het nieuwere werk. Een lichte voorkeur voor recent houdt oude titels met één woord uit de top.
    const rang = new Map(over.map(([d, s]) => [d, s * (1 + 0.012 * Math.max(0, Math.min(25, this.werken[d].jaar - 2001))) * (this.werken[d].volledig ? 1.15 : 1)]));
    const ids = over.map(([d]) => d).sort(o.sorteer === 'datum' || !zoekt ? datum : (a, b) => rang.get(b)! - rang.get(a)! || datum(a, b));

    const stammen = new Set([...clausules.flatMap(c => c.stammen), ...v.zinnen.flatMap(tokens)]);
    const markeerbaar = new Set(stammen);
    for (const c of clausules) if (c.begrip) for (const l of [c.begrip.nl, c.begrip.en, ...c.begrip.ook]) { const t = tokens(l); if (t.length === 1) markeerbaar.add(t[0]); }
    const jaren = tel('jaar', w => [String(w.jaar)]), paginaIds = ids.slice((pagina - 1) * perPagina, pagina * perPagina);
    const treffers = await this.#viaIg(() => Promise.all(paginaIds.map(d => this.#treffer(d, stammen, markeerbaar, clausules, ig))));
    return {
      vraag: o.q, totaal: ids.length, pagina, perPagina, verruimd,
      uitgebreid: clausules.filter(c => c.begrip).map(c => ({ begrip: c.begrip!.id, naam: c.begrip!.nl, woorden: [...new Set([c.begrip!.nl, c.begrip!.en, ...c.begrip!.ook])].filter(x => plat(x) !== plat(c.naam)).slice(0, 6) })),
      treffers,
      facetten: {
        gebied: facet(tel('gebied', w => [this.gebied(w.id)]), k => GEBIED[k as Gebied].naam),
        instituut: facet(tel('instituut', w => [w.instituut]), k => k), soort: facet(tel('soort', w => [w.soort]), k => SOORTNAAM[k] ?? k),
        taal: facet(tel('taal', w => [w.taal]), k => (k === 'nl' ? 'Nederlands' : 'Engels')), begrip: facet(begripTel, k => this.#begrippen.get(k)?.nl ?? k, 14),
        volledig: facet(tel('volledig', w => (w.volledig ? ['ja'] : [])), () => 'Volledige tekst gelezen'),
      },
      jaren: [...jaren].map(([j, aantal]) => ({ jaar: Number(j), aantal })).sort((a, b) => a.jaar - b.jaar),
      ms: verstreken(t0), // als laatste, zodat de tellingen en de fragmenten meetellen
    };
  }

  /** Een "exacte zin" in titel, samenvatting en citaten (score 6) of alle woorden ervan op één bladzijde (score 2). */
  async #zinDocs(zin: string): Promise<Map<number, number>> {
    const ig = this.#ig(), ts = tokens(zin), uit = new Map<number, number>();
    const [ids, paginas] = await Promise.all([ig.zoekZin('werken', zin), ts.length ? ig.paginasPerWerk(ts) : Promise.resolve(new Map<string, number[]>())]);
    for (const id of ids) { const d = this.#nr.get(id); if (d !== undefined) uit.set(d, 6); }
    for (const id of paginas.keys()) { const d = this.#nr.get(id); if (d !== undefined && !uit.has(d)) uit.set(d, 2); }
    return uit;
  }

  async #treffer(d: number, stammen: Set<string>, markeerbaar: Set<string>, clausules: Clausule[], ig: BibliografieZoeker): Promise<Treffer> {
    const w = this.werken[d], over = w.samenvatting ?? w.begin;
    const paginas = stammen.size ? ((await ig.paginasPerWerk([...stammen], [w.id])).get(w.id) ?? []).slice(0, 12) : [];
    return {
      werk: this.#kort(w.id), titel: markeer(w.titel, markeerbaar), fragment: over ? markeer(fragment(over, markeerbaar), markeerbaar) : [], paginas,
      via: clausules.filter(c => c.begrip && w.begrippen?.includes(c.begrip.id) && !c.woordDocs.has(d)).map(c => c.begrip!.nl),
    };
  }

  async zoekUitspraken(q: string, o: { soort?: string[]; instituut?: string[]; max?: number; begrippen?: string[] } = {}): Promise<{ totaal: number; treffers: UitspraakTreffer[]; ms: number }> {
    const t0 = performance.now(), v = ontleed(q), max = o.max ?? 40;
    const perBegrip = (b: string) => this.#perUitspraakBegrip.get(b) ?? [];
    const cl = await this.#viaIg(() => this.#clausulesIg({ ...v, woorden: [...v.woorden, ...v.zinnen.flatMap(z => z.split(/\s+/))] }, 'uitspraken', true, perBegrip, b => this.#uContext.get(b)));
    const score = new Map<number, number>(), raak = new Map<number, number>();
    for (const c of cl) for (const [d, s] of c.docs) { score.set(d, (score.get(d) ?? 0) + s); raak.set(d, (raak.get(d) ?? 0) + 1); }
    if (!cl.length) this.#uitspraken.forEach((u, i) => score.set(i, (u.getal ? 1 : 0) + (u.pagina > 0 ? 1 : 0)));
    const stammen = new Set(cl.flatMap(c => c.stammen));
    for (const c of cl) if (c.begrip) for (const l of [c.begrip.nl, c.begrip.en, ...c.begrip.ook]) { const t = tokens(l); if (t.length === 1) stammen.add(t[0]); }
    const min = cl.length <= 2 ? cl.length : Math.ceil(cl.length / 2);
    const l = [...score].filter(([d]) => (raak.get(d) ?? 0) >= min).map(([d, s]) => [d, s * (1 + (raak.get(d) ?? 0) / Math.max(cl.length, 1))] as const)
      .filter(([d]) => (!o.soort?.length || o.soort.includes(this.#uitspraken[d].soort)) && (!o.instituut?.length || o.instituut.includes(this.werken[this.#nr.get(this.#uitspraken[d].werk)!].instituut)))
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return { totaal: l.length, treffers: l.slice(0, max).map(([d]) => { const u = this.#uitspraken[d]; return { uitspraak: u, tekst: markeer(u.citaat, stammen), werk: this.#kort(u.werk) }; }), ms: verstreken(t0) };
  }

  /** Verwante werken: de kenmerkendste woorden van dit werk als zoekvraag in IndentiaDB, plus gedeelde begrippen. */
  async verwant(id: string, max = 8): Promise<string[]> {
    const i = this.#nr.get(id), ig = this.ig;
    if (i === undefined || !ig || (ig.klaar === false)) return [];
    const w = this.werken[i], n = Math.max(this.werken.length, 1), tel = new Map<string, number>();
    for (const [t, g] of [[w.titel, 3], [w.samenvatting ?? '', 1], [w.instituut === 'MARIN' ? '' : w.trefwoorden?.join(' ') ?? '', 1]] as const) for (const x of tokens(t)) tel.set(x, (tel.get(x) ?? 0) + g);
    const kandidaten = [...tel].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 24);
    if (!kandidaten.length) return [];
    const scores = await this.#viaIg(() => Promise.all(kandidaten.map(([t]) => ig.zoekWoorden('werken', [t]))));
    const gewogen = kandidaten.map(([t, f], j) => [j, Math.sqrt(f) * Math.log(n / Math.max(scores[j]!.size, 1))] as const).sort((a, b) => b[1] - a[1]).slice(0, 18);
    const s = new Map<number, number>();
    for (const [j, g] of gewogen) for (const [wid, x] of scores[j]!) { const d = this.#nr.get(wid); if (d !== undefined) s.set(d, (s.get(d) ?? 0) + x * g * 0.2); }
    for (const b of w.begrippen ?? []) { const l = this.#perBegrip.get(b); if (!l) continue; const g = this.#idf(l.size, n); for (const d of l) if (s.has(d)) s.set(d, s.get(d)! + g); }
    const zelf = new Set([w.id, ...(w.versies ?? []), id]);
    return [...s].filter(([d]) => !zelf.has(this.werken[d].id)).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(([d]) => this.werken[d].id);
  }

  gebied(id: string): Gebied { return this.#gebied[this.#nr.get(id)!]; }
  werkenMet(begrip: string): string[] { return [...(this.#perBegrip.get(begrip) ?? [])].map(i => this.werken[i].id); }
}
