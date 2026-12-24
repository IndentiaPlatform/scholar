// OVERGENOMEN uit indentia/schaduw apps/demos/effectketen/engine.ts, ongewijzigd (de regels van contract C5).
// De beoordelingsregels van de Effectgraaf, geport naar TypeScript voor de browser. Puur: geen I/O, geen klok, geen
// toeval, geen taalmodel. Zelfde invoer geeft hetzelfde oordeel.
//
// Herkomst (repository effectgraaf, lokale checkout op commit 0e322b9):
//  - server/assess.ts en crates/effect-engine/src/{assess,rules}.rs: weigh, statusOf, rateDropP, assess, dependencies
//    (contract C5). Van de Rust-poort komen de totale sorteringen (gelijke datum: op id, ids op tekenvolgorde), het
//    weigeren van dubbele ids en de regelset als invoer met versie (c5-default-1).
//  - crates/effect-tms/src/lib.rs: de herbeoordelingscascade (R-HB-01 … R-HB-04, regels G-01 … G-22).
//  - crates/effect-variants/src/lib.rs, functie `without` (origin/main, commit aaf59a0): de wereld waarin een aanname
//    wegvalt (R-SC-02).
// Niet overgenomen, omdat de oefencasus ze niet gebruikt en de uitkomst daarzonder gelijk is: bewijslijnen,
// Admiralty-codes en alsoAbout uit de nieuwere engine (R-BW-01, R-BW-03, R-BW-05; origin/main 09bc44f), en `review`
// (de vergelijking van een besluit toen en nu: deze demo heeft één peildatum).

export interface El {
  id: string;
  type: string;
  label: string;
  [field: string]: unknown;
}
/** Gewichten en drempels (R-EN-02), in de vorm die ook de Rust-engine leest. */
export interface RuleSet {
  version: string;
  weights: { weak: number; moderate: number; strong: number };
  thresholds: { supported: number; refuted: number; significance: number };
}
/** De ingebouwde regelset: de waarden van contract C5. */
export const DEFAULT_RULES: RuleSet = {
  version: 'c5-default-1',
  weights: { weak: 1, moderate: 2, strong: 3 },
  thresholds: { supported: 3, refuted: 3, significance: 0.05 },
};
export interface World {
  date: string;
  elements: El[];
  ruleSet?: RuleSet | null;
}

export type Status = 'verondersteld' | 'zwak ondersteund' | 'ondersteund' | 'betwist' | 'zwak weersproken' | 'weerlegd';
export type Verdict =
  | 'onvoldoende-gegevens'
  | 'geen-verbetering-waargenomen'
  | 'verbetering-toeschrijving-onzeker'
  | 'verbetering-toeschrijving-onbewezen'
  | 'verbetering-toeschrijving-aannemelijk';
/** De statussen waarmee een aanname haar hypothese een vlag geeft. */
export const CONTRADICTED: Status[] = ['betwist', 'zwak weersproken', 'weerlegd'];

const DAY = 86_400_000;
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;
export const refs = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : []);
/** Ids en datums vergelijken op tekenvolgorde, nooit op taal (zoals de Rust-engine). */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const weightOf = (rules: RuleSet, strength: unknown) =>
  strength === 'moderate' ? rules.weights.moderate : strength === 'strong' ? rules.weights.strong : rules.weights.weak;
function round(n: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export interface Weighing {
  support: number;
  contradict: number;
  status: Status;
  supporting: string[];
  contradicting: string[];
}

/** Status uit de gewogen steun en tegenspraak (C5 §3.5), met de drempels van de regelset. */
export function statusOf(support: number, contradict: number, rules: RuleSet = DEFAULT_RULES): Status {
  if (support === 0 && contradict === 0) return 'verondersteld';
  if (contradict === 0) return support >= rules.thresholds.supported ? 'ondersteund' : 'zwak ondersteund';
  if (support === 0) return contradict >= rules.thresholds.refuted ? 'weerlegd' : 'zwak weersproken';
  return 'betwist';
}

/** Weegt het bewijs over één hypothese of aanname. Per onafhankelijkheidsgroep telt alleen het sterkste stuk (ADR-277). */
export function weigh(targetId: string, evidence: El[], rules: RuleSet = DEFAULT_RULES): Weighing {
  const best = { supports: new Map<string, number>(), contradicts: new Map<string, number>() };
  const supporting: string[] = [];
  const contradicting: string[] = [];
  for (const e of evidence) {
    if (e.about !== targetId) continue;
    const stance = e.stance === 'contradicts' ? 'contradicts' : 'supports';
    (stance === 'supports' ? supporting : contradicting).push(e.id);
    const group = typeof e.independenceGroup === 'string' && e.independenceGroup ? e.independenceGroup : `solo:${e.id}`;
    best[stance].set(group, Math.max(best[stance].get(group) ?? 0, weightOf(rules, e.strength)));
  }
  // In groepsvolgorde optellen: gewichten met decimalen geven dan voor elke invoervolgorde dezelfde som.
  const sum = (m: Map<string, number>) => [...m.entries()].sort(([a], [b]) => cmp(a, b)).reduce((n, [, w]) => n + w, 0);
  const support = sum(best.supports);
  const contradict = sum(best.contradicts);
  return {
    support,
    contradict,
    status: statusOf(support, contradict, rules),
    supporting: supporting.sort(cmp),
    contradicting: contradicting.sort(cmp),
  };
}

/**
 * Eenzijdige exacte toets op een daling van een gebeurtenisfrequentie: gegeven k1 gebeurtenissen in t1 en k2 in t2 is
 * onder gelijke frequentie k2 ~ Binomiaal(k1+k2, t2/(t1+t2)). Geeft P(X <= k2).
 */
export function rateDropP(k1: number, t1: number, k2: number, t2: number): number | null {
  const n = k1 + k2;
  if (n === 0 || t1 <= 0 || t2 <= 0) return null;
  const p = t2 / (t1 + t2);
  let cdf = 0;
  for (let x = 0; x <= k2; x++) cdf += choose(n, x) * p ** x * (1 - p) ** (n - x);
  return Math.min(1, cdf);
}
function choose(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

export interface Period {
  from: string;
  to: string;
  count: number;
  years: number;
  /** Bij gebeurtenissen: per jaar. Bij metingen: het gemiddelde. */
  ratePerYear: number;
}
export interface Comparison {
  interventionDate: string;
  interventionLabel: string;
  before: Period;
  after: Period;
  improved: boolean;
  pValue: number | null;
  distinguishable: boolean;
  reading: string;
}
export interface IndicatorView {
  id: string;
  label: string;
  kind: string;
  unit: string;
  measures: string | null;
  aggregation: string;
  series: { period: string; value: number; valueText?: string; ids: string[] }[];
  comparison: Comparison | null;
}
export interface HypothesisView extends Weighing {
  id: string;
  label: string;
  kind: string;
  cause: string | null;
  effect: string | null;
  rivalOf: string | null;
  assumptions: ({ id: string; label: string } & Weighing)[];
  flags: string[];
}
export interface EffectView {
  id: string;
  label: string;
  verdict: Verdict;
  reading: string;
  hypotheses: string[];
  indicators: string[];
}
export interface AssessmentResult {
  date: string;
  indicators: IndicatorView[];
  hypotheses: HypothesisView[];
  effects: EffectView[];
  /** Alle element-id's waarop dit oordeel rust, gesorteerd. */
  inputs: string[];
  ruleSetVersion: string;
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v));

export function assess(world: World): AssessmentResult {
  const rules = world.ruleSet ?? DEFAULT_RULES;
  const seen = new Set<string>();
  for (const e of world.elements) {
    if (seen.has(e.id)) throw new Error(`het id ${e.id} komt meer dan één keer voor`);
    seen.add(e.id);
  }
  const of = (type: string) => world.elements.filter((e) => e.type === type);
  const byId = new Map(world.elements.map((e) => [e.id, e]));
  const evidence = of('Evidence');

  const hypotheses: HypothesisView[] = of('Hypothesis')
    .map((h) => {
      const w = weigh(h.id, evidence, rules);
      const assumptions = refs(h.dependsOn)
        .map((id) => byId.get(id))
        .filter((a): a is El => !!a && a.type === 'Assumption')
        .map((a) => ({ id: a.id, label: a.label, ...weigh(a.id, evidence, rules) }));
      const flags = assumptions
        .filter((a) => CONTRADICTED.includes(a.status))
        .map((a) => `rust op een aanname die wordt tegengesproken: ${a.label}`);
      return {
        id: h.id,
        label: h.label,
        kind: str(h.hypothesisKind, 'effect'),
        cause: typeof h.cause === 'string' ? h.cause : null,
        effect: typeof h.effect === 'string' ? h.effect : null,
        rivalOf: typeof h.rivalOf === 'string' ? h.rivalOf : null,
        assumptions,
        flags,
        ...w,
      };
    })
    .sort((a, b) => cmp(a.id, b.id));

  // De ingreep: de vroegste oorzaak-activiteit van een effecthypothese op wat de indicator meet; gelijke datum op id.
  const earliestCause = (measures: string | null) =>
    hypotheses
      .filter((h) => h.kind === 'effect' && h.effect === measures)
      .map((h) => byId.get(h.cause ?? ''))
      .filter((c): c is El => !!c && typeof c.date === 'string')
      .sort((a, b) => cmp(str(a.date), str(b.date)) || cmp(a.id, b.id))[0];

  const events = of('Event');
  const observations = of('Observation');
  const indicators: IndicatorView[] = of('Indicator')
    .map((ind) => {
      const aggregation = str(ind.aggregation, 'observations');
      const measures = typeof ind.measures === 'string' ? ind.measures : null;
      const lower = str(ind.direction, 'lower-is-better') === 'lower-is-better';
      let series: IndicatorView['series'] = [];
      let comparison: Comparison | null = null;
      if (aggregation === 'event-count') {
        const mine = events
          .filter((e) => refs(e.countsFor).includes(ind.id) && typeof e.date === 'string')
          .sort((a, b) => cmp(str(a.date), str(b.date)) || cmp(a.id, b.id));
        const start = typeof ind.baselineStart === 'string' ? ind.baselineStart : str(mine[0]?.date, world.date);
        for (let y = Number(start.slice(0, 4)); y <= Number(world.date.slice(0, 4)); y++) {
          const inYear = mine.filter((e) => str(e.date).startsWith(String(y)) && str(e.date) >= start);
          series.push({ period: String(y), value: inYear.length, ids: inYear.map((e) => e.id) });
        }
        const cause = earliestCause(measures);
        if (cause && str(cause.date) > start && str(cause.date) < world.date) {
          const at = str(cause.date);
          const k1 = mine.filter((e) => str(e.date) >= start && str(e.date) < at).length;
          const k2 = mine.filter((e) => str(e.date) >= at && str(e.date) <= world.date).length;
          const t1 = days(start, at) / 365.25;
          const t2 = days(at, world.date) / 365.25;
          const r1 = k1 / t1;
          const r2 = k2 / t2;
          const improved = lower ? r2 < r1 : r2 > r1;
          const pValue = lower ? rateDropP(k1, t1, k2, t2) : rateDropP(k2, t2, k1, t1);
          const distinguishable = improved && pValue !== null && pValue < rules.thresholds.significance;
          comparison = {
            interventionDate: at,
            interventionLabel: cause.label,
            before: { from: start, to: at, count: k1, years: round(t1), ratePerYear: round(r1) },
            after: { from: at, to: world.date, count: k2, years: round(t2), ratePerYear: round(r2) },
            improved,
            pValue: pValue === null ? null : round(pValue, 4),
            distinguishable,
            reading: !improved
              ? 'geen verbetering ten opzichte van de nulmeting'
              : distinguishable
                ? 'verbetering, en groter dan toeval bij deze aantallen aannemelijk maakt'
                : 'verbetering, maar met deze aantallen niet van toeval te onderscheiden',
          };
        }
      } else {
        const mine = observations
          .filter((o) => o.ofIndicator === ind.id)
          .sort((a, b) => cmp(str(a.periodStart ?? a.date), str(b.periodStart ?? b.date)) || cmp(a.id, b.id));
        series = mine.map((o) => ({
          period: periodLabel(o),
          value: Number(o.value ?? NaN),
          ...(typeof o.valueText === 'string' ? { valueText: o.valueText } : {}),
          ids: [o.id],
        }));
        // Metingen met een getal: gemiddelde vóór en na de vroegste oorzaak-activiteit. Geen toets: losse metingen
        // zonder spreiding zijn daarvoor te mager, dus het verschil heet nooit onderscheidbaar van toeval.
        const obs = observations
          .filter((o) => o.ofIndicator === ind.id && Number.isFinite(Number(o.value ?? NaN)) && typeof o.date === 'string')
          .sort((a, b) => cmp(str(a.date), str(b.date)) || cmp(a.id, b.id));
        const cause = earliestCause(measures);
        if (cause && str(ind.indicatorKind, 'moe') === 'moe') {
          const at = str(cause.date);
          const before = obs.filter((o) => str(o.date) < at);
          const after = obs.filter((o) => str(o.date) >= at);
          if (before.length && after.length) {
            const mean = (xs: El[]) => xs.reduce((n, o) => n + Number(o.value), 0) / xs.length;
            const m1 = mean(before);
            const m2 = mean(after);
            const improved = lower ? m2 < m1 : m2 > m1;
            const first = str(before[0].date);
            comparison = {
              interventionDate: at,
              interventionLabel: cause.label,
              before: { from: first, to: at, count: before.length, years: round(days(first, at) / 365.25), ratePerYear: round(m1) },
              after: { from: at, to: world.date, count: after.length, years: round(days(at, world.date) / 365.25), ratePerYear: round(m2) },
              improved,
              pValue: null,
              distinguishable: false,
              reading: improved
                ? `gemiddelde waarde verbeterd van ${round(m1)} naar ${round(m2)}, op ${before.length + after.length} losse metingen: geen toets mogelijk`
                : 'geen verbetering ten opzichte van de metingen vóór de ingreep',
            };
          }
        }
      }
      return {
        id: ind.id,
        label: ind.label,
        kind: str(ind.indicatorKind, 'moe'),
        unit: str(ind.unit),
        measures,
        aggregation,
        series,
        comparison,
      };
    })
    .sort((a, b) => cmp(a.id, b.id));

  // Het oordeel per effect rust alleen op MOE's (R-EN-07). Een rivaal met steun (R-EN-06), een verschil dat niet van
  // toeval te onderscheiden is (R-EN-05) of een MOE die niet verbetert (R-EN-08) houdt het hooguit op onzeker.
  const effects: EffectView[] = of('Effect')
    .map((effect) => {
      const mine = hypotheses.filter((h) => h.effect === effect.id);
      const own = mine.filter((h) => h.kind === 'effect');
      const rivals = mine.filter((h) => h.kind === 'alternative');
      const moes = indicators.filter((i) => i.kind === 'moe' && i.measures === effect.id);
      const compared = moes.filter((i) => i.comparison);
      let verdict: Verdict;
      let reading: string;
      if (compared.length === 0) {
        verdict = 'onvoldoende-gegevens';
        reading = moes.length === 0
          ? 'Er is geen MOE aan dit effect gekoppeld.'
          : 'Er is nog geen meting na de start van een activiteit die dit effect moet bereiken.';
      } else if (!compared.some((i) => i.comparison!.improved)) {
        verdict = 'geen-verbetering-waargenomen';
        reading = 'De MOE laat geen verbetering zien ten opzichte van de nulmeting.';
      } else {
        const supportedRivals = rivals.filter((r) => r.support > 0);
        const chance = compared.every((i) => !i.comparison!.distinguishable);
        const worse = compared.filter((i) => !i.comparison!.improved);
        if (supportedRivals.length > 0 || chance || worse.length > 0) {
          verdict = 'verbetering-toeschrijving-onzeker';
          const why = [
            worse.length
              ? `${worse.length} van de ${compared.length} MOE-definities laat geen verbetering zien (${worse.map((i) => i.label).join(', ')})`
              : '',
            supportedRivals.length ? `${supportedRivals.length} alternatieve verklaring(en) met steun in de bronnen` : '',
            chance ? 'het verschil is bij deze aantallen niet van toeval te onderscheiden' : '',
          ]
            .filter(Boolean)
            .join('; ');
          reading = `${worse.length ? 'Eén MOE-definitie verbetert' : 'De MOE verbetert'}, maar de toeschrijving aan de eigen activiteit staat open: ${why}.`;
        } else if (own.some((h) => h.status === 'ondersteund')) {
          verdict = 'verbetering-toeschrijving-aannemelijk';
          reading = 'De MOE verbetert, de effecthypothese is ondersteund en geen alternatieve verklaring heeft steun.';
        } else {
          verdict = 'verbetering-toeschrijving-onbewezen';
          reading = 'De MOE verbetert, maar de effecthypothese is niet met onafhankelijk bewijs ondersteund.';
        }
      }
      return { id: effect.id, label: effect.label, verdict, reading, hypotheses: mine.map((h) => h.id), indicators: moes.map((i) => i.id) };
    })
    .sort((a, b) => cmp(a.id, b.id));

  const inputs = [
    ...new Set([
      ...hypotheses.flatMap((h) => [h.id, ...h.supporting, ...h.contradicting, ...h.assumptions.flatMap((a) => [a.id, ...a.supporting, ...a.contradicting])]),
      ...indicators.flatMap((i) => [i.id, ...i.series.flatMap((s) => s.ids)]),
      ...effects.map((e) => e.id),
    ]),
  ].sort(cmp);
  return { date: world.date, indicators, hypotheses, effects, inputs, ruleSetVersion: rules.version };
}

function periodLabel(o: El): string {
  const a = str(o.periodStart ?? o.date);
  const b = str(o.periodEnd);
  return b && b !== a ? `${a} t/m ${b}` : a;
}

/** Transitieve afhankelijkheden van een element langs dependsOn / basedOn / derivedFrom / about / assesses. */
export function dependencies(id: string, world: World): string[] {
  const byId = new Map(world.elements.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    const e = byId.get(todo.pop()!);
    if (!e) continue;
    for (const f of ['dependsOn', 'basedOn', 'derivedFrom', 'about', 'assesses'])
      for (const r of refs(e[f]))
        if (!seen.has(r)) {
          seen.add(r);
          todo.push(r);
        }
  }
  return [...seen].sort(cmp);
}

/**
 * De wereld waarin aanname `a` wegvalt, oftewel niet meer geldt (C5: weerlegd): elk bewijsstuk over `a` gaat opzij en
 * `a` krijgt één sterke tegenspraak in een eigen onafhankelijkheidsgroep. Een berekening op een kopie.
 */
export function without(world: World, a: string): World {
  const taken = new Set(world.elements.map((e) => e.id));
  let cid = `variants-without-${a}`;
  while (taken.has(cid)) cid += '_';
  const kept = world.elements.filter((e) => !(e.type === 'Evidence' && e.about === a));
  kept.push({
    id: cid,
    type: 'Evidence',
    label: 'the assumption no longer holds (counterfactual of effect-variants)',
    about: a,
    stance: 'contradicts',
    strength: 'strong',
    independenceGroup: cid,
    provenance: 'synthetic',
    date: world.date,
    knownFrom: world.date,
  });
  return { ...world, elements: kept };
}

// ---- Herbeoordelingscascade (effect-tms)

export interface CascadeElement {
  id: string;
  basedOn: string[];
  review?: boolean;
}
export interface Marking {
  id: string;
  via: string;
}
export interface CascadeOutput {
  marked: Marking[];
  cycles: string[][];
  review: string[];
}

/**
 * Markeert elk element dat direct of indirect rust op een gewijzigd element, elk hoogstens één keer, met per markering
 * het element waarlangs de wijziging het bereikte (`via`). Berekent geen status en haalt nooit een vlag weg.
 */
export function cascade(input: { elements: CascadeElement[]; changed: string[] }): CascadeOutput {
  const els = input.elements;
  const n = els.length;
  const index = new Map<string, number>();
  els.forEach((e, i) => {
    if (index.has(e.id)) throw new Error(`id "${e.id}" staat twee keer in "elements"`);
    index.set(e.id, i);
  });
  // basedOn als indexen, in lijstvolgorde; dubbelen tellen één keer (G-17).
  const basedOn = els.map((e) => {
    const v: number[] = [];
    for (const b of e.basedOn) {
      const j = index.get(b);
      if (j === undefined) throw new Error(`element "${e.id}": "basedOn" noemt "${b}", dat niet in "elements" staat`);
      if (!v.includes(j)) v.push(j);
    }
    return v;
  });
  const changed = new Array<boolean>(n).fill(false);
  for (const c of input.changed) {
    const j = index.get(c);
    if (j === undefined) throw new Error(`"changed" noemt "${c}", dat niet in "elements" staat`);
    changed[j] = true;
  }
  // Afhankelijken: E is afhankelijk van B als B in E.basedOn staat (alleen die richting, G-03).
  const dependents: number[][] = Array.from({ length: n }, () => []);
  basedOn.forEach((bs, e) => bs.forEach((b) => dependents[b].push(e)));

  // Breedte-eerst vanaf alle gewijzigde elementen op niveau 0 (G-02 … G-05, G-11).
  const NONE = -1;
  const dist = new Array<number>(n).fill(NONE);
  const level = (i: number) => (changed[i] ? 0 : dist[i]);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) if (changed[i]) queue.push(i);
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q];
    for (const v of dependents[u])
      if (dist[v] === NONE) {
        dist[v] = level(u) + 1;
        if (!changed[v]) queue.push(v);
      }
  }
  const marked = dist.map((d) => d !== NONE);

  // via: het eerste element van basedOn dat gewijzigd of gemarkeerd is, met het laagste niveau (G-06).
  const via = new Array<number>(n).fill(NONE);
  for (let e = 0; e < n; e++) {
    if (!marked[e]) continue;
    let best: [number, number] | null = null;
    for (const b of basedOn[e])
      if (changed[b] || marked[b]) {
        const lb = level(b);
        if (!best || lb < best[0]) best = [lb, b];
      }
    via[e] = best![1];
  }

  // Tekenvolgorde (G-08): UTF-16-code-eenheden, en dat is precies hoe JavaScript tekenreeksen vergelijkt.
  const order = [...Array(n).keys()].sort((a, b) => cmp(els[a].id, els[b].id));
  const rank = new Array<number>(n);
  order.forEach((i, r) => (rank[i] = r));
  const out: CascadeOutput = { marked: [], cycles: [], review: [] };
  for (const i of order) {
    if (marked[i]) out.marked.push({ id: els[i].id, via: els[via[i]].id });
    if (marked[i] || els[i].review) out.review.push(els[i].id); // G-12 … G-14
  }
  // Bereikte kringgroepen (G-09, G-10).
  out.cycles = strongly(n, dependents, marked)
    .filter((g) => g.length > 1 || basedOn[g[0]].includes(g[0]))
    .map((g) => g.sort((a, b) => rank[a] - rank[b]))
    .sort((a, b) => rank[a[0]] - rank[b[0]])
    .map((g) => g.map((i) => els[i].id));
  return out;
}

/** Sterk samenhangende componenten van de deelgraaf op `include`, iteratief (Tarjan). */
function strongly(n: number, edges: number[][], include: boolean[]): number[][] {
  const UNSEEN = -1;
  const index = new Array<number>(n).fill(UNSEEN);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const comps: number[][] = [];
  let next = 0;
  for (let s = 0; s < n; s++) {
    if (!include[s] || index[s] !== UNSEEN) continue;
    const call: [number, number][] = [[s, 0]];
    index[s] = low[s] = next++;
    stack.push(s);
    onStack[s] = true;
    while (call.length) {
      const frame = call[call.length - 1];
      const [v, pos] = frame;
      if (pos < edges[v].length) {
        frame[1]++;
        const w = edges[v][pos];
        if (!include[w]) continue;
        if (index[w] === UNSEEN) {
          index[w] = low[w] = next++;
          stack.push(w);
          onStack[w] = true;
          call.push([w, 0]);
        } else if (onStack[w] && index[w] < low[v]) low[v] = index[w];
      } else {
        call.pop();
        if (call.length) {
          const p = call[call.length - 1][0];
          if (low[v] < low[p]) low[p] = low[v];
        }
        if (low[v] === index[v]) {
          const comp: number[] = [];
          for (;;) {
            const w = stack.pop()!;
            onStack[w] = false;
            comp.push(w);
            if (w === v) break;
          }
          comps.push(comp);
        }
      }
    }
  }
  return comps;
}
