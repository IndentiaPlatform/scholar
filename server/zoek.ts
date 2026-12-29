// Zoeken: BM25 over gewogen velden, met begrippen (SKOS) als brug tussen Nederlands en Engels.
import { GEBIED, gebiedVan, type Gebied } from '../shared/gebied.ts';
import type { Begrip, Facet, Treffer, Uitspraak, UitspraakTreffer, Werk, WerkKort, Woordindex, ZoekAntwoord } from '../shared/types.ts';
import { fragment, isStop, markeer, plat, stam, tokens } from './tekst.ts';

const K1 = 1.2, B = 0.6;
type Post = Map<number, number>;

/** Omgekeerde index met gewogen velden. */
export class Index {
  readonly post = new Map<string, Post>();
  readonly lengte: number[] = [];
  #gem = 1;
  #gesorteerd: string[] | undefined;
  add(doc: number, tekst: string | undefined, gewicht: number): void {
    if (!tekst) return;
    for (const t of tokens(tekst)) this.addToken(doc, t, gewicht);
  }
  addToken(doc: number, t: string, gewicht: number, telLengte = true): void {
    let p = this.post.get(t);
    if (!p) { this.post.set(t, (p = new Map())); this.#gesorteerd = undefined; }
    p.set(doc, (p.get(doc) ?? 0) + gewicht);
    if (telLengte) this.lengte[doc] = (this.lengte[doc] ?? 0) + 1;
  }
  klaar(n: number): this {
    for (let i = 0; i < n; i++) this.lengte[i] ??= 0;
    this.#gem = this.lengte.reduce((a, b) => a + b, 0) / Math.max(n, 1) || 1;
    return this;
  }
  idf(df: number): number { return Math.log(1 + (this.lengte.length - df + 0.5) / (df + 0.5)); }
  scores(p: Post, factor = 1): Map<number, number> {
    const idf = this.idf(p.size);
    const uit = new Map<number, number>();
    for (const [d, tf] of p) uit.set(d, factor * idf * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * this.lengte[d] / this.#gem)));
    return uit;
  }
  /** Woorden die met dit voorvoegsel beginnen: vangt samenstellingen als 'windpark' → 'windparkveiligheid'. */
  voorvoegsel(t: string, max = 40): string[] {
    const l = (this.#gesorteerd ??= [...this.post.keys()].sort());
    let a = 0, b = l.length;
    while (a < b) { const m = (a + b) >> 1; if (l[m] < t) a = m + 1; else b = m; }
    const uit: string[] = [];
    for (; a < l.length && l[a].startsWith(t) && uit.length < max; a++) if (l[a] !== t) uit.push(l[a]);
    return uit;
  }
}

/** Een zoeker buiten dit proces (de persistente index in IndentiaDB) voor de bibliografische index. */
export interface BibliografieZoeker {
  /** Score per werk- of uitspraak-id voor één clausule (AND over de stammen). */
  zoekWoorden(soort: 'werken' | 'uitspraken', stammen: readonly string[]): Promise<Map<string, number>>;
}
export interface IndexDocument { id: string; lengte: number; termen: [string, number][] }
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

interface Clausule { naam: string; stammen: string[]; docs: Map<number, number>; begrip?: Begrip }
const SOORTNAAM: Record<string, string> = { rapport: 'Rapport', artikel: 'Artikel of paper', vakblad: 'Vakblad', congresbijdrage: 'Congresbijdrage', proefschrift: 'Proefschrift', presentatie: 'Presentatie', hoofdstuk: 'Hoofdstuk', boek: 'Boek', overig: 'Overig' };

/** Hele milliseconden sinds `t0`, minstens één. */
const verstreken = (t0: number) => Math.max(1, Math.round(performance.now() - t0));

export class Zoeker {
  readonly werken: Werk[];
  readonly #index: Index;
  readonly #tekst: string[];
  readonly #nr = new Map<string, number>();
  readonly #uNr = new Map<string, number>();
  readonly #begrippen: Map<string, Begrip>;
  readonly #smaller = new Map<string, string[]>();
  readonly #labels = new Map<string, Begrip>();
  readonly #perBegrip = new Map<string, Set<number>>();
  readonly #uitspraken: Uitspraak[];
  readonly #uIndex: Index;
  /** begrip → uitspraken uit werken met dat begrip in de titel: de context van een zin die het onderwerp zelf niet noemt. */
  readonly #uContext = new Map<string, number[]>();
  readonly #kort: (id: string) => WerkKort;
  /** stam → document → pagina's, alleen voor werken waarvan de volledige tekst is gelezen. */
  readonly #paginas = new Map<string, Map<number, Set<number>>>();

  /** Per publicatie het vakgebied, in de volgorde van `werken`. */
  readonly #gebied: Gebied[];
  /** Als ingesteld, zoeken de vragen in de persistente index van IndentiaDB; valt terug op de eigen index bij een storing. */
  ig?: BibliografieZoeker;

  constructor(d: { werken: Werk[]; uitspraken: Uitspraak[]; begrippen: Begrip[]; woorden: readonly Woordindex[]; kort: (id: string) => WerkKort }) {
    this.werken = [...d.werken]; this.#uitspraken = d.uitspraken; this.#kort = d.kort;
    this.#begrippen = new Map(d.begrippen.map(b => [b.id, b]));
    d.werken.forEach((w, i) => this.#nr.set(w.id, i));
    d.uitspraken.forEach((u, i) => this.#uNr.set(u.id, i));
    for (const b of d.begrippen) {
      if (b.ruimer) this.#smaller.set(b.ruimer, [...(this.#smaller.get(b.ruimer) ?? []), b.id]);
      for (const l of [b.nl, b.en, ...b.ook]) { const k = tokens(l).join(' '); if (k && !this.#labels.has(k)) this.#labels.set(k, b); }
    }
    const x = (this.#index = new Index());
    this.#tekst = d.werken.map(w => plat(`${w.titel} ${w.titelAlt ?? ''} ${w.samenvatting ?? ''}`));
    d.werken.forEach((w, i) => {
      x.add(i, w.titel, 5); x.add(i, w.titelAlt, 3); x.add(i, w.auteurs?.join(' '), 3); x.add(i, w.trefwoorden?.join(' '), w.instituut === 'MARIN' ? 0.4 : 1.5); x.add(i, w.samenvatting, 1);
      if (w.nummer) { x.addToken(i, plat(w.nummer), 8); x.add(i, w.nummer, 2); }
      for (const b of w.begrippen ?? []) { let s = this.#perBegrip.get(b); if (!s) this.#perBegrip.set(b, (s = new Set())); s.add(i); }
    });
    this.#gebied = d.werken.map(w => gebiedVan(w, b => Math.log(d.werken.length / (this.#perBegrip.get(b)?.size ?? 1))));
    for (const u of d.uitspraken) if (u.pagina > 0) { const i = this.#nr.get(u.werk)!; this.#tekst[i] += ` ${plat(u.citaat)}`; }
    for (const x of d.woorden) {
      const docs = x.documenten.map(id => this.#nr.get(id) ?? -1);
      for (const [woord, plaatsen] of Object.entries(x.woorden)) {
        const s = stam(woord);
        if (isStop(woord)) continue;
        let m = this.#paginas.get(s);
        if (!m) this.#paginas.set(s, (m = new Map()));
        for (const [doc, ...ps] of plaatsen) {
          const i = docs[doc];
          if (i < 0) continue;
          const set = m.get(i) ?? new Set<number>();
          for (const p of ps) set.add(p);
          m.set(i, set);
        }
      }
    }
    for (const [s, m] of this.#paginas) for (const [i, ps] of m) x.addToken(i, s, Math.min(1.6, 0.2 * Math.sqrt(ps.size)), false);
    x.klaar(d.werken.length);
    const u = (this.#uIndex = new Index());
    const labels = d.begrippen.map(b => [b.id, [b.nl, b.en, ...b.ook].map(l => ` ${tokens(l).join(' ')} `)] as const);
    const inTitel = new Map<string, string[]>();
    d.uitspraken.forEach((z, i) => {
      const w = this.werken[this.#nr.get(z.werk)!];
      u.add(i, z.citaat, 1);
      for (const t of new Set(tokens(w.titel))) u.addToken(i, t, 0.3, false);
      let bs = inTitel.get(w.id);
      if (!bs) { const t = ` ${tokens(w.titel).join(' ')} `; inTitel.set(w.id, (bs = labels.filter(([, ls]) => ls.some(l => l.length > 2 && t.includes(l))).map(([b]) => b))); }
      for (const b of bs) if (!z.begrippen.includes(b)) this.#uContext.set(b, [...(this.#uContext.get(b) ?? []), i]);
    });
    u.klaar(d.uitspraken.length);
  }

  #zinDocs(zin: string): Map<number, number> {
    const p = plat(zin), uit = new Map<number, number>();
    this.#tekst.forEach((t, i) => { if (t.includes(p)) uit.set(i, 6); });
    // In de volledige tekst bewaren we alleen per pagina welke woorden er staan: alle woorden op één pagina telt als treffer.
    const ts = tokens(zin).map(t => this.#paginas.get(t));
    if (ts.length && ts.every(Boolean)) for (const i of ts[0]!.keys()) if (!uit.has(i) && [...ts[0]!.get(i)!].some(pg => ts.every(m => m!.get(i)?.has(pg)))) uit.set(i, 2);
    return uit;
  }

  /** Voegt nieuwe werken achteraan toe aan de eigen index, zonder de vaste verzameling opnieuw op te bouwen. */
  voegToe(nieuw: readonly Werk[], woorden: readonly Woordindex[] = []): IndexDocument[] {
    if (!nieuw.length) return [];
    const start = this.werken.length, x = this.#index, termen: Map<string, number>[] = nieuw.map(() => new Map());
    const voeg = (i: number, tekst: string | undefined, gewicht: number, tel = true) => {
      if (!tekst) return;
      for (const t of tokens(tekst)) {
        x.addToken(i, t, gewicht, tel);
        const m = termen[i - start]!; m.set(t, (m.get(t) ?? 0) + gewicht);
      }
    };
    nieuw.forEach((w, j) => {
      const i = start + j;
      this.werken.push(w); this.#nr.set(w.id, i);
      this.#tekst.push(plat(`${w.titel} ${w.titelAlt ?? ''} ${w.samenvatting ?? ''}`));
      voeg(i, w.titel, 5); voeg(i, w.titelAlt, 3); voeg(i, w.auteurs?.join(' '), 3); voeg(i, w.trefwoorden?.join(' '), w.instituut === 'MARIN' ? 0.4 : 1.5); voeg(i, w.samenvatting, 1);
      if (w.nummer) { voeg(i, plat(w.nummer), 8); voeg(i, w.nummer, 2); }
      for (const b of w.begrippen ?? []) { let set = this.#perBegrip.get(b); if (!set) this.#perBegrip.set(b, (set = new Set())); set.add(i); }
    });
    for (const w of woorden) {
      const docs = w.documenten.map(id => this.#nr.get(id) ?? -1);
      for (const [woord, plaatsen] of Object.entries(w.woorden)) {
        const s = stam(woord);
        if (isStop(woord)) continue;
        let m = this.#paginas.get(s);
        if (!m) this.#paginas.set(s, (m = new Map()));
        for (const [doc, ...ps] of plaatsen) {
          const i = docs[doc];
          if (i === undefined || i < start) continue;
          let set = m.get(i);
          if (!set) m.set(i, (set = new Set()));
          for (const p of ps) set.add(p);
        }
      }
    }
    for (const [s, m] of this.#paginas) for (const [i, ps] of m) if (i >= start) {
      const gewicht = Math.min(1.6, 0.2 * Math.sqrt(ps.size));
      x.addToken(i, s, gewicht, false);
      const m2 = termen[i - start]!; m2.set(s, (m2.get(s) ?? 0) + gewicht);
    }
    x.klaar(this.werken.length);
    for (let i = 0; i < this.werken.length; i++) this.#gebied[i] = gebiedVan(this.werken[i], b => Math.log(this.werken.length / (this.#perBegrip.get(b)?.size ?? 1)));
    return nieuw.map((w, j) => ({ id: w.id, lengte: x.lengte[start + j] ?? 0, termen: [...termen[j]!] }));
  }

  /** De termgewichten en lengtes uit de eigen index, om ze in IndentiaDB te indexeren. */
  indexData(): IndexInhoud {
    const docs = (index: Index, ids: string[]): IndexDocument[] => {
      const termen: [string, number][][] = ids.map(() => []);
      for (const [t, p] of index.post) for (const [d, w] of p) termen[d]?.push([t, w]);
      return ids.map((id, i) => ({ id, lengte: index.lengte[i] ?? 0, termen: termen[i]! }));
    };
    return { werken: docs(this.#index, this.werken.map(w => w.id)), uitspraken: docs(this.#uIndex, this.#uitspraken.map(u => u.id)) };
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
    const { begrip } = g;
    if (begrip) {
      const plus = (b: string, factor: number, van = tag) => { const t = van(b); if (!t) return; const l = [...t]; const s = factor * this.#idf(l.length, n) * 2.4; for (const d of l) docs.set(d, (docs.get(d) ?? 0) + s); };
      plus(begrip.id, 1);
      if (rond) plus(begrip.id, 0.35, rond);
      for (const s of this.#smaller.get(begrip.id) ?? []) plus(s, 0.5);
    }
    return { naam: g.naam, stammen: g.stammen, docs, begrip };
  }

  /** Eén clausule per woord, of per woordgroep die een begrip is. */
  #clausules(v: Vraag, index: Index, uitbreiden: boolean, tag: (b: string) => Iterable<number> | undefined, rond?: (b: string) => Iterable<number> | undefined): Clausule[] {
    const n = index.lengte.length;
    return this.#groepen(v, uitbreiden).map(g => {
      const perWoord = g.stammen.map(s => {
        const p = index.post.get(s);
        const m = p ? index.scores(p) : new Map<number, number>();
        if (s.length >= 4) for (const e of index.voorvoegsel(s)) for (const [d, sc] of index.scores(index.post.get(e)!, 0.35)) if (!m.has(d) || m.get(d)! < sc) m.set(d, sc);
        return m;
      });
      const docs = new Map<number, number>();
      for (const [d, s] of perWoord[0]) if (perWoord.every(m => m.has(d))) docs.set(d, perWoord.reduce((a, m) => a + m.get(d)!, s) - perWoord[0].get(d)!);
      return this.#verrijkClausule(g, docs, tag, rond, n);
    });
  }

  /** Dezelfde clausules, maar de woordscore komt uit de persistente index van IndentiaDB. */
  async #clausulesIg(v: Vraag, soort: 'werken' | 'uitspraken', uitbreiden: boolean, tag: (b: string) => Iterable<number> | undefined, rond?: (b: string) => Iterable<number> | undefined): Promise<Clausule[]> {
    const ig = this.ig!;
    const n = soort === 'werken' ? this.werken.length : this.#uitspraken.length;
    return Promise.all(this.#groepen(v, uitbreiden).map(async g => {
      const scores = await ig.zoekWoorden(soort, g.stammen);
      const docs = new Map<number, number>();
      for (const [id, score] of scores) {
        const i = soort === 'werken' ? this.#nr.get(id) : this.#uNr.get(id);
        if (i !== undefined) docs.set(i, score);
      }
      return this.#verrijkClausule(g, docs, tag, rond, n);
    }));
  }

  async #clausulesOfIg(v: Vraag, soort: 'werken' | 'uitspraken', index: Index, uitbreiden: boolean, tag: (b: string) => Iterable<number> | undefined, rond?: (b: string) => Iterable<number> | undefined): Promise<Clausule[]> {
    if (this.ig) {
      try { return await this.#clausulesIg(v, soort, uitbreiden, tag, rond); }
      catch (e) { console.error(`IndentiaDB-zoekindex niet beschikbaar, eigen index gebruikt: ${(e as Error).message.slice(0, 200)}`); }
    }
    return this.#clausules(v, index, uitbreiden, tag, rond);
  }

  async zoek(o: ZoekOpties): Promise<ZoekAntwoord> {
    const t0 = performance.now();
    const v = ontleed(o.q), perPagina = Math.min(o.perPagina ?? 20, 100), pagina = Math.max(o.pagina ?? 1, 1);
    const clausules = await this.#clausulesOfIg(v, 'werken', this.#index, o.uitbreiden !== false, b => this.#perBegrip.get(b));
    const verplicht: Map<number, number>[] = v.zinnen.map(z => this.#zinDocs(z));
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
    if (v.niet.length) for (const n of v.niet) for (const d of this.#index.post.get(n)?.keys() ?? []) score.delete(d);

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
    const jaren = tel('jaar', w => [String(w.jaar)]);
    return {
      vraag: o.q, totaal: ids.length, pagina, perPagina, verruimd,
      uitgebreid: clausules.filter(c => c.begrip).map(c => ({ begrip: c.begrip!.id, naam: c.begrip!.nl, woorden: [...new Set([c.begrip!.nl, c.begrip!.en, ...c.begrip!.ook])].filter(x => plat(x) !== plat(c.naam)).slice(0, 6) })),
      treffers: ids.slice((pagina - 1) * perPagina, pagina * perPagina).map(d => this.#treffer(d, stammen, markeerbaar, clausules)),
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

  #treffer(d: number, stammen: Set<string>, markeerbaar: Set<string>, clausules: Clausule[]): Treffer {
    const w = this.werken[d], over = w.samenvatting ?? w.begin;
    const paginas = this.paginasMet(d, [...stammen]);
    return {
      werk: this.#kort(w.id), titel: markeer(w.titel, markeerbaar), fragment: over ? markeer(fragment(over, markeerbaar), markeerbaar) : [], paginas,
      via: clausules.filter(c => c.begrip && w.begrippen?.includes(c.begrip.id) && !c.stammen.every(s => this.#index.post.get(s)?.has(d))).map(c => c.begrip!.nl),
    };
  }

  /** Pagina's waarop alle zoekwoorden staan (of anders het meest voorkomende woord), hoogstens twaalf. */
  paginasMet(doc: number, stammen: string[]): number[] {
    const sets = stammen.map(s => this.#paginas.get(s)?.get(doc)).filter((s): s is Set<number> => !!s);
    if (!sets.length || !stammen.length) return [];
    const [eerste, ...rest] = sets.sort((a, b) => a.size - b.size);
    const alle = sets.length === stammen.length ? [...eerste].filter(p => rest.every(s => s.has(p))) : [];
    return alle.sort((a, b) => a - b).slice(0, 12);
  }

  async zoekUitspraken(q: string, o: { soort?: string[]; instituut?: string[]; max?: number; begrippen?: string[] } = {}): Promise<{ totaal: number; treffers: UitspraakTreffer[]; ms: number }> {
    const t0 = performance.now(), v = ontleed(q), max = o.max ?? 40;
    const perBegrip = (b: string) => this.#uitspraken.flatMap((u, i) => (u.begrippen.includes(b) ? [i] : []));
    const cl = await this.#clausulesOfIg({ ...v, woorden: [...v.woorden, ...v.zinnen.flatMap(z => z.split(/\s+/))] }, 'uitspraken', this.#uIndex, true, perBegrip, b => this.#uContext.get(b));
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

  /** Verwante werken: de kenmerkendste woorden van dit werk als zoekvraag, plus gedeelde begrippen. */
  verwant(id: string, max = 8): string[] {
    const i = this.#nr.get(id);
    if (i === undefined) return [];
    const w = this.werken[i], n = this.werken.length, tel = new Map<string, number>();
    for (const [t, g] of [[w.titel, 3], [w.samenvatting ?? '', 1], [w.instituut === 'MARIN' ? '' : w.trefwoorden?.join(' ') ?? '', 1]] as const) for (const x of tokens(t)) tel.set(x, (tel.get(x) ?? 0) + g);
    const top = [...tel].map(([t, f]) => [t, Math.sqrt(f) * Math.log(n / (this.#index.post.get(t)?.size ?? n))] as const).sort((a, b) => b[1] - a[1]).slice(0, 18);
    const s = new Map<number, number>();
    for (const [t, g] of top) for (const [d, x] of this.#index.scores(this.#index.post.get(t) ?? new Map())) s.set(d, (s.get(d) ?? 0) + x * g * 0.2);
    for (const b of w.begrippen ?? []) { const l = this.#perBegrip.get(b)!; const g = this.#index.idf(l.size); for (const d of l) if (s.has(d)) s.set(d, s.get(d)! + g); }
    const zelf = new Set([w.id, ...(w.versies ?? [])]);
    return [...s].filter(([d]) => !zelf.has(this.werken[d].id)).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(([d]) => this.werken[d].id);
  }

  gebied(id: string): Gebied { return this.#gebied[this.#nr.get(id)!]; }
  werkenMet(begrip: string): string[] { return [...(this.#perBegrip.get(begrip) ?? [])].map(i => this.werken[i].id); }
}
