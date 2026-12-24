// Van effectketen naar de wereld van de rekenkern, en terug naar een oordeel in gewone taal. Puur.
import { assess, cascade, CONTRADICTED, without, type AssessmentResult, type El, type HypothesisView, type Status, type World } from './engine.ts';
import { alsBewijs, selecteer } from './weeg.ts';
import type { Bewijs, Keten, Stelling } from './types.ts';

export interface KetenOpties { jaar?: number; uit?: string[] }
export interface KetenOordeel {
  uitslag: AssessmentResult;
  aannames: Map<string, { status: Status; steun: number; tegen: number }>;
  /** Wat opnieuw bekeken moet worden door de uitgezette aannames. */
  geraakt: Set<string>;
  effecten: Map<string, { kop: string; uitleg: string; toon: 'goed' | 'let-op' | 'open' }>;
}

function bewijsVan(x: { stelling?: string; bewijs?: Bewijs[] }, stellingen: Map<string, Stelling>, jaar: number): Bewijs[] {
  const bron = x.stelling ? stellingen.get(x.stelling)?.bewijs ?? [] : x.bewijs ?? [];
  return selecteer(bron, { jaar }).filter(b => b.reden === 'telt').map(b => b.bewijs);
}

export function wereld(k: Keten, stellingen: Map<string, Stelling>, jaar = 9999): World {
  const el: El[] = [{ id: k.id, type: 'Goal', label: k.doel }];
  for (const e of k.effecten) el.push({ id: e.id, type: 'Effect', label: e.tekst });
  for (const a of k.activiteiten) el.push({ id: a.id, type: 'Activity', label: a.tekst, ...(a.jaar ? { date: `${a.jaar}-01-01` } : {}) });
  for (const a of k.aannames) { el.push({ id: a.id, type: 'Assumption', label: a.tekst }); el.push(...bewijsVan(a, stellingen, jaar).map(b => alsBewijs(a.id, b))); }
  for (const h of k.hypothesen) {
    el.push({ id: h.id, type: 'Hypothesis', label: h.tekst, hypothesisKind: h.soort === 'alternatief' ? 'alternative' : 'effect', cause: h.oorzaak, effect: h.effect, dependsOn: h.aannames });
    el.push(...bewijsVan(h, stellingen, jaar).map(b => alsBewijs(h.id, b)));
  }
  for (const i of k.indicatoren) {
    el.push({ id: i.id, type: 'Indicator', label: i.tekst, unit: i.eenheid, measures: i.effect, aggregation: 'observations', indicatorKind: i.soort === 'model' ? 'model' : 'moe', direction: i.richting === 'lager' ? 'lower-is-better' : 'higher-is-better' });
    for (const w of i.waarden) el.push({ id: w.id, type: 'Observation', label: w.label, ofIndicator: i.id, value: w.waarde, date: w.label.slice(0, 4) + '-01-01' });
  }
  for (const d of k.besluiten) el.push({ id: d.id, type: 'Decision', label: d.tekst, basedOn: d.op });
  return { date: `${Math.min(jaar, 2026)}-12-31`, elements: el };
}

export function beoordeel(k: Keten, stellingen: Map<string, Stelling>, { jaar = 9999, uit = [] }: KetenOpties = {}): KetenOordeel {
  let w = wereld(k, stellingen, jaar);
  for (const a of uit) w = without(w, a);
  const uitslag = assess(w);
  const aannames = new Map<string, { status: Status; steun: number; tegen: number }>();
  for (const h of uitslag.hypotheses) for (const a of h.assumptions) aannames.set(a.id, { status: a.status, steun: a.support, tegen: a.contradict });
  const op = new Map<string, string[]>();
  for (const a of k.aannames) op.set(a.id, []);
  for (const h of k.hypothesen) op.set(h.id, h.aannames);
  for (const e of k.effecten) op.set(e.id, k.hypothesen.filter(h => h.effect === e.id).map(h => h.id));
  for (const d of [...k.besluiten, ...k.lessen]) op.set(d.id, d.op);
  const geraakt = new Set(cascade({ elements: [...op].map(([id, basedOn]) => ({ id, basedOn })), changed: uit }).marked.map(m => m.id));
  const effecten = new Map<string, { kop: string; uitleg: string; toon: 'goed' | 'let-op' | 'open' }>();
  for (const e of uitslag.effects) {
    const eigen = uitslag.hypotheses.filter(h => h.effect === e.id && h.kind === 'effect');
    const wankel = eigen.filter(h => h.flags.length > 0);
    const gemeten = k.indicatoren.some(i => i.effect === e.id && i.soort === 'meting');
    const model = k.indicatoren.some(i => i.effect === e.id && i.soort === 'model');
    if (k.gemaakt) { effecten.set(e.id, uitBewijs(eigen)); continue; }
    if (e.verdict === 'onvoldoende-gegevens') {
      effecten.set(e.id, {
        kop: 'Nog niet aangetoond', toon: wankel.length === eigen.length && eigen.length > 0 ? 'let-op' : 'open',
        uitleg: `${model ? 'Er zijn alleen modeluitkomsten, geen metingen.' : gemeten ? 'Er is nog geen meting na de start.' : 'Er is nog niets gemeten.'} ${
          wankel.length ? `${eigen.length === 1 ? 'De hypothese rust' : wankel.length === eigen.length ? 'Alle hypothesen rusten' : `${wankel.length} van de ${eigen.length} hypothesen ${wankel.length === 1 ? 'rust' : 'rusten'}`} op een aanname die wordt tegengesproken.` : 'Geen van de aannames wordt tegengesproken.'}`,
      });
    } else effecten.set(e.id, { kop: e.verdict.replaceAll('-', ' '), uitleg: e.reading, toon: e.verdict === 'verbetering-toeschrijving-aannemelijk' ? 'goed' : 'let-op' });
  }
  return { uitslag, aannames, geraakt, effecten };
}

/** Een gemaakte keten kent geen meting voor en na een ingreep. Daar volgt het oordeel uit het bewijs bij de hypothesen. */
function uitBewijs(eigen: readonly HypothesisView[]): { kop: string; uitleg: string; toon: 'goed' | 'let-op' | 'open' } {
  const n = (...s: Status[]) => eigen.filter(h => s.includes(h.status)).length, sterk = eigen.filter(h => h.status === 'ondersteund'), vast = sterk.filter(h => !h.flags.length).length, van = (x: number) => (eigen.length === 1 ? 'De hypothese' : x === eigen.length ? 'Alle hypothesen' : `${x} van de ${eigen.length} hypothesen`), heeft = (x: number) => (eigen.length === 1 || x === 1 ? 'heeft' : 'hebben');
  const tegen = n('betwist'), weg = n('weerlegd', 'zwak weersproken'), zwak = n('zwak ondersteund');
  if (vast) return { kop: 'Onderbouwd', toon: 'goed', uitleg: `${van(vast)} ${heeft(vast)} steun uit meer dan één bron, zonder tegenspraak.` };
  if (sterk.length) return { kop: 'Onderbouwd, maar een aanname wankelt', toon: 'let-op', uitleg: 'Er is steun uit meer dan één bron, maar een aanname eronder wordt tegengesproken.' };
  if (tegen && tegen >= zwak) return { kop: 'Bewijs voor en tegen', toon: 'let-op', uitleg: `${van(tegen)} ${heeft(tegen)} bewijs voor en tegen.` };
  if (weg && !zwak) return { kop: 'De bronnen spreken dit tegen', toon: 'let-op', uitleg: `${van(weg)} ${heeft(weg)} alleen bewijs tegen.` };
  if (zwak) return { kop: 'Eerste aanwijzingen', toon: 'open', uitleg: `${van(zwak)} ${heeft(zwak)} steun, maar nog te weinig om op te bouwen.${tegen ? ` Bij ${tegen} is er bewijs voor en tegen.` : ''}` };
  return { kop: 'Nog niet onderbouwd', toon: 'open', uitleg: 'De publicaties verwachten dit effect, maar geven er geen meting of berekening bij.' };
}
/** Wat een gemaakte keten in één alinea zegt. Geteld, niet geschreven. */
export function kernVan(k: Keten, o: KetenOordeel, publicaties: number): string {
  const w = (n: number, een: string, meer: string) => `${n === 1 ? 'één' : n} ${n === 1 ? een : meer}`, h = o.uitslag.hypotheses, n = (...s: Status[]) => h.filter(x => s.includes(x.status)).length;
  const goed = n('ondersteund'), strijd = n('betwist'), tegen = n('weerlegd', 'zwak weersproken'), zwak = n('zwak ondersteund'), leeg = n('verondersteld');
  const deel = [goed && `${goed} ${goed === 1 ? 'heeft' : 'hebben'} steun uit meer dan één bron`, zwak && `${zwak} ${zwak === 1 ? 'heeft' : 'hebben'} eerste steun`, strijd && `bij ${strijd} is er bewijs voor en tegen`, tegen && `bij ${tegen} is er alleen bewijs tegen`, leeg && `bij ${leeg} staat alleen een verwachting`].filter(Boolean) as string[];
  const lijst = deel.length > 1 ? `${deel.slice(0, -1).join(', ')} en ${deel.at(-1)}` : deel[0];
  return `Uit ${w(publicaties, 'publicatie', 'publicaties')}: ${w(k.activiteiten.length, 'maatregel', 'maatregelen')}, ${w(k.effecten.length, 'effect', 'effecten')} en ${w(h.length, 'hypothese', 'hypothesen')}.${lijst ? ` Van de hypothesen: ${lijst}.` : h.length === 1 ? ' De hypothese heeft nog niet genoeg onafhankelijk bewijs.' : ' Geen van de hypothesen heeft al genoeg onafhankelijk bewijs.'}`;
}
/** Wat er ontbreekt om de keten sterker te maken, met vaste regels bepaald. */
export function hiaten(k: Keten, o: KetenOordeel): { bij: string; tekst: string }[] {
  const uit: { bij: string; tekst: string }[] = [], h = new Map(o.uitslag.hypotheses.map(x => [x.id, x]));
  for (const x of k.hypothesen) {
    const s = h.get(x.id)!.status;
    if (s === 'verondersteld') uit.push({ bij: x.id, tekst: 'Alleen een verwachting. Er is geen meting of berekening van dit verband.' });
    else if (s === 'zwak ondersteund' || s === 'zwak weersproken') uit.push({ bij: x.id, tekst: 'Nog te weinig bewijs. Een onafhankelijke publicatie met een meting zou dit bevestigen of tegenspreken.' });
    else if (s === 'betwist') uit.push({ bij: x.id, tekst: 'Er is bewijs voor en tegen. Onderzoek onder dezelfde omstandigheden kan dat oplossen.' });
  }
  for (const a of k.aannames) { const s = o.aannames.get(a.id)?.status; if (s === 'verondersteld') uit.push({ bij: a.id, tekst: 'Deze aanname is genoemd, maar niet getoetst.' }); }
  return uit;
}

export const tegengesproken = (s: Status) => CONTRADICTED.includes(s);
