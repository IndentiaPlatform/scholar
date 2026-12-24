// Begrippen en metadata uit de gelezen rapporten, voor de API en de assistent. De gegevens komen uit dataset/uitgelezen.json.gz.
import type { Term, TermIn, TermKort, VeldOordeel } from '../shared/types.ts';
import type { Gegevens } from './gegevens.ts';
import { soortVan } from '../shared/soort.ts';
import { plat, tokens } from './tekst.ts';

export function uitleg(v: TermIn): Pick<TermKort, 'uitleg' | 'soort'> {
  const soort = soortVan(v);
  return { uitleg: soort === 'model' ? v.omschrijving! : soort === 'genoemd' ? '' : v.citaat, soort };
}
export function kortTerm(t: Term, werk?: string): TermKort {
  const v = (werk ? t.in.find(x => x.werk === werk) : undefined) ?? t.in[0];
  return {
    id: t.id, nl: t.nl, ...(t.en ? { en: t.en } : {}), ...(t.zonderNl ? { zonderNl: true } : {}), ...(t.afkorting ? { afkorting: t.afkorting } : {}), ...(t.begrip ? { begrip: t.begrip } : {}), kern: t.kern,
    rapporten: t.in.length, aantal: werk ? v.aantal : t.in.reduce((n, x) => n + x.aantal, 0), ...uitleg(v), pagina: v.pagina, werk: v.werk,
  };
}
export const letterVan = (t: Term) => { const c = plat(t.nl).replace(/^[^a-z0-9]+/, '').charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };

export interface TermVraag { q?: string; letter?: string; alles?: boolean; werk?: string; alleen?: 'letterlijk' | 'meer' | 'afkorting'; volgorde?: 'naam' | 'rapporten'; pagina?: number; per?: number }
/** Wat bij elke vraag hetzelfde is: namen zonder accenten, het aantal keer genoemd, en per woord de termen met dat woord in de naam of de uitleg. */
interface Wijzer { namen: Map<Term, string[]>; som: Map<Term, number>; letter: Map<Term, string>; inNaam: Map<string, Set<Term>>; inUitleg: Map<string, Set<Term>> }
const WIJZER = new WeakMap<Gegevens, Wijzer>();
function wijzer(G: Gegevens): Wijzer {
  const er = WIJZER.get(G);
  if (er) return er;
  const w: Wijzer = { namen: new Map(), som: new Map(), letter: new Map(), inNaam: new Map(), inUitleg: new Map() };
  const zet = (m: Map<string, Set<Term>>, woord: string, t: Term) => { const s = m.get(woord); if (s) s.add(t); else m.set(woord, new Set([t])); };
  for (const t of G.u.termen) {
    const namen = [t.nl, t.en ?? '', t.afkorting ?? '', ...t.ook].filter(Boolean).map(plat);
    w.namen.set(t, namen); w.letter.set(t, letterVan(t)); w.som.set(t, t.in.reduce((n, x) => n + x.aantal, 0));
    for (const n of namen) for (const x of tokens(n)) zet(w.inNaam, x, t);
    for (const i of t.in) for (const x of tokens(`${i.omschrijving ?? ''} ${i.citaat}`)) zet(w.inUitleg, x, t);
  }
  WIJZER.set(G, w);
  return w;
}
const NAAM = new Intl.Collator('nl');
export function zoekTermen(G: Gegevens, v: TermVraag) {
  const q = plat(v.q ?? '').trim(), woorden = tokens(v.q ?? ''), W = wijzer(G), eerste = (t: Term) => W.letter.get(t)!;
  const rang = (t: Term): number => {
    if (!q) return 1;
    const l = W.namen.get(t)!;
    if (l.includes(q)) return 5;
    if (l.some(x => x.startsWith(q))) return 4;
    if (l.some(x => x.includes(` ${q}`) || x.includes(q))) return 3;
    if (!woorden.length) return 0;
    if (woorden.every(w => W.inNaam.get(w)?.has(t))) return 2;
    return woorden.every(w => W.inUitleg.get(w)?.has(t)) ? 1 : 0;
  };
  const basis = (v.werk ? G.termenVan.get(v.werk) ?? [] : G.u.termen).map(t => ({ t, r: rang(t) })).filter(x => x.r > 0);
  const zeef = basis.filter(({ t }) => (v.alles || q || t.kern) && (v.alleen === 'letterlijk' ? t.in.some(x => x.bepaling) : v.alleen === 'meer' ? t.in.length > 1 : v.alleen === 'afkorting' ? !!t.afkorting : true));
  const letters = new Map<string, number>();
  for (const { t } of zeef) letters.set(eerste(t), (letters.get(eerste(t)) ?? 0) + 1);
  const l = v.letter ? zeef.filter(({ t }) => eerste(t) === v.letter) : zeef, som = (t: Term) => W.som.get(t)!, hier = (t: Term) => { const x = t.in.find(y => y.werk === v.werk); return x ? (x.bepaling ? 1e6 : 0) + x.aantal : 0; };
  l.sort((a, b) => b.r - a.r || (v.werk && v.volgorde === 'rapporten' ? hier(b.t) - hier(a.t) : 0) || (v.volgorde === 'rapporten' || q ? b.t.in.length - a.t.in.length || som(b.t) - som(a.t) : 0) || Number(eerste(a.t) === '#') - Number(eerste(b.t) === '#') || NAAM.compare(a.t.nl, b.t.nl));
  const per = v.per ?? 60, pagina = Math.min(v.pagina ?? 1, Math.max(1, Math.ceil(l.length / per)));
  return { totaal: l.length, pagina, per, letters: [...letters].map(([letter, aantal]) => ({ letter, aantal })).sort((a, b) => (a.letter === '#' ? 1 : b.letter === '#' ? -1 : a.letter < b.letter ? -1 : 1)), termen: l.slice((pagina - 1) * per, pagina * per).map(({ t }) => kortTerm(t, v.werk)) };
}
/** Tellingen voor de kop van de pagina's; één keer berekend. */
export function termCijfers(G: Gegevens) {
  const t = G.u.termen, velden = G.u.werken.flatMap(w => w.velden), o = (x: VeldOordeel) => velden.filter(v => v.oordeel === x).length;
  return {
    lexicon: G.u.lexicon, model: G.u.model, rapporten: G.d.werken.filter(w => w.volledig).length, metMetadata: G.u.werken.length, termen: t.length, kern: t.filter(x => x.kern).length, letterlijk: t.filter(x => x.in.some(v => v.bepaling)).length, meer: t.filter(x => x.in.length > 1).length, afkortingen: t.filter(x => x.afkorting).length,
    gekoppeld: t.filter(x => x.begrip).length, vervallen: G.u.werken.reduce((n, w) => n + w.vervallen, 0), ruis: G.u.werken.reduce((n, w) => n + w.ruis, 0),
    velden: velden.length, veldenLetterlijk: velden.filter(v => v.letterlijk).length, gelijk: o('gelijk'), vollediger: o('vollediger'), anders: o('anders'), alleenDocument: o('alleen-document'),
  };
}
/** Begrippen die vaak in dezelfde rapporten staan. Pas vanaf twee gedeelde rapporten; één rapport zegt niets. */
export function buren(G: Gegevens, t: Term, max = 12): { id: string; nl: string; samen: number }[] {
  const n = new Map<Term, number>();
  for (const v of t.in) for (const x of G.termenVan.get(v.werk) ?? []) if (x !== t && x.kern) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].filter(([, k]) => k > 1).sort((a, b) => b[1] - a[1] || a[0].in.length - b[0].in.length || a[0].nl.localeCompare(b[0].nl, 'nl')).slice(0, max).map(([x, samen]) => ({ id: x.id, nl: x.nl, samen }));
}
