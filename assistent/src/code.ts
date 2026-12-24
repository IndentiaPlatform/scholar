// Leest de code van een vrije weergave zonder haar uit te voeren. Modelcode draait alleen in de afgeschermde pagina bij de
// gebruiker, nooit op de server; daarom zoekt dit de fouten die uit de tekst zelf blijken: een schrijffout, een naam die
// niet bestaat, een onbekende d3-functie, een tabel of kolom die er niet is.
import { parse, type Node } from 'acorn';
import { analyze } from 'eslint-scope';

const TAAL = 'Array ArrayBuffer BigInt Boolean DataView Date Error Float32Array Float64Array Infinity Int32Array Intl JSON Map Math NaN Number Object Promise Proxy RangeError Reflect RegExp Set String Symbol TypeError Uint8Array Uint8ClampedArray Uint16Array Uint32Array WeakMap WeakRef WeakSet arguments decodeURIComponent encodeURIComponent globalThis isFinite isNaN parseFloat parseInt structuredClone undefined';
const PAGINA = 'AbortController AnimationEvent Blob CSS CanvasGradient CustomEvent DOMMatrix DOMParser DOMPoint DOMRect Document DocumentFragment Element Event EventTarget FocusEvent HTMLButtonElement HTMLCanvasElement HTMLElement HTMLInputElement HTMLSelectElement Image ImageData InputEvent IntersectionObserver KeyboardEvent MouseEvent MutationObserver Node NodeFilter NodeList OffscreenCanvas Option Path2D PointerEvent Range ResizeObserver SVGElement SVGSVGElement Text TextDecoder TextEncoder TouchEvent TransitionEvent URL URLSearchParams WheelEvent XMLSerializer addEventListener cancelAnimationFrame clearInterval clearTimeout console devicePixelRatio document event getComputedStyle innerHeight innerWidth matchMedia performance queueMicrotask removeEventListener requestAnimationFrame requestIdleCallback setInterval setTimeout window';
const VAN_ONS = 'GEGEVENS KLEUREN KLEUR bijMaat breedte d3 doel openBron';
const BEKEND = new Set(`${TAAL} ${PAGINA} ${VAN_ONS}`.split(' '));
type Knoop = Node & Record<string, any>;

function* lopen(k: unknown): Generator<Knoop> {
  if (Array.isArray(k)) { for (const x of k) yield* lopen(x); return; }
  if (!k || typeof k !== 'object' || typeof (k as Knoop).type !== 'string') return;
  yield k as Knoop;
  for (const [n, v] of Object.entries(k)) if (n !== 'parent' && v && typeof v === 'object') yield* lopen(v);
}
const naam = (m: Knoop): string | undefined => (!m.computed && m.property.type === 'Identifier' ? m.property.name : m.property.type === 'Literal' && typeof m.property.value === 'string' ? m.property.value : undefined);

let d3: Set<string> | undefined;
/** @param tabellen per tabel die de weergave krijgt de kolomnamen */
export async function codefouten(js: string, tabellen: Map<string, string[]>): Promise<string[]> {
  let boom: Knoop;
  try { boom = parse(js, { ecmaVersion: 2023, sourceType: 'script', allowReturnOutsideFunction: true, locations: true, ranges: true }) as Knoop; }
  catch (e) { return [`schrijffout: ${(e as Error).message} (regel:teken)`]; }
  d3 ??= new Set(Object.keys(await import('d3' as string) as object));
  const uit = new Set<string>(), regel = (k: Knoop) => `regel ${k.loc?.start.line}`;
  const s = analyze(boom as never, { ecmaVersion: 2023, sourceType: 'script' });
  for (const r of s.globalScope!.through) {
    const n = r.identifier as unknown as Knoop;
    if (!BEKEND.has(n.name) && !isTypeof(boom, n)) uit.add(`${n.name} bestaat niet (${regel(n)})`);
  }
  for (const sc of s.scopes) for (const v of sc.variables) if (v.defs.some(d => d.type === 'Variable' && (d.parent as unknown as Knoop)?.kind === 'const')) {
    for (const r of v.references) if (r.isWrite() && !r.init) uit.add(`${v.name} is een const en krijgt een nieuwe waarde (${regel(r.identifier as unknown as Knoop)})`);
  }
  const woorden = new Set<string>();
  let algemeen = false;
  for (const k of lopen(boom)) {
    if (k.type === 'Identifier') woorden.add(k.name); else if (k.type === 'Literal' && typeof k.value === 'string') woorden.add(k.value); else if (k.type === 'TemplateElement') woorden.add(k.value.cooked ?? '');
    if (k.type !== 'MemberExpression') continue;
    const n = naam(k), o = k.object as Knoop;
    if (o.type === 'Identifier' && o.name === 'Object' && n && /^(keys|entries|values)$/.test(n)) algemeen = true;
    if (n === undefined || o.type !== 'Identifier') continue;
    if (o.name === 'd3' && !d3.has(n)) uit.add(`d3.${n} bestaat niet in d3 versie 7 (${regel(k)})`);
    if (o.name === 'GEGEVENS' && !tabellen.has(n)) uit.add(`GEGEVENS.${n} is niet meegegeven; wel: ${[...tabellen.keys()].join(', ')} (${regel(k)})`);
  }
  if (!algemeen) for (const [g, kolommen] of tabellen) if (woorden.has(g) && !kolommen.some(x => woorden.has(x))) uit.add(`geen enkele kolom van ${g} komt in de code voor; de kolommen heten: ${kolommen.join(', ')}`);
  return [...uit].slice(0, 12);
}
/** `typeof x` op een onbekende naam geeft geen fout. */
const isTypeof = (boom: Knoop, n: Knoop) => [...lopen(boom)].some(k => k.type === 'UnaryExpression' && k.operator === 'typeof' && k.argument === n);
