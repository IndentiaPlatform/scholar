// Weging van een stelling, voor server en browser. Bouwt op de rekenkern van de Effectgraaf (engine.ts): per
// onafhankelijke groep telt alleen het sterkste stuk (ADR-277). Hier komt de tijd bij: een oordeel op jaar J ziet
// alleen wat toen gepubliceerd was, en een nieuwere uitgave van dezelfde reeks vervangt de oudere.
import { weigh, type El, type Status } from './engine.ts';
import type { Bewijs, Stelling, Werk } from './types.ts';

export type Reden = 'telt' | 'zelfde-groep' | 'vervangen' | 'telt-niet' | 'later' | 'uitgezet';
export interface GewogenBewijs { bewijs: Bewijs; reden: Reden; door?: string }
export interface Weging { status: Status; steun: number; tegen: number; groepen: number; bewijs: GewogenBewijs[] }
export interface WeegOpties { jaar?: number; uit?: ReadonlySet<string>; extra?: Bewijs[] }

export const GEWICHT: Record<Bewijs['kracht'], number> = { weak: 1, moderate: 2, strong: 3 };

/** Het bewijs dat in jaar J meedoet, en waarom de rest niet. */
export function selecteer(bewijs: Bewijs[], { jaar = 9999, uit, extra = [] }: WeegOpties = {}): GewogenBewijs[] {
  const alles = [...bewijs, ...extra];
  const vervangen = new Map<string, string>();
  for (const b of alles) if (b.jaar <= jaar && !uit?.has(b.id)) for (const v of b.vervangt ?? []) vervangen.set(v, b.id);
  return alles.map((b): GewogenBewijs => {
    if (b.jaar > jaar) return { bewijs: b, reden: 'later' };
    if (uit?.has(b.id)) return { bewijs: b, reden: 'uitgezet' };
    if (b.telt === false) return { bewijs: b, reden: 'telt-niet' };
    const door = vervangen.get(b.id);
    if (door) return { bewijs: b, reden: 'vervangen', door };
    return { bewijs: b, reden: 'telt' };
  });
}

export const alsBewijs = (over: string, b: Bewijs): El => ({
  id: `${over}:${b.id}`, type: 'Evidence', label: b.citaat, about: over, stance: b.houding === 'weerspreekt' ? 'contradicts' : 'supports',
  strength: b.kracht, independenceGroup: b.groep, date: `${b.jaar}-01-01`,
});

export function weegBewijs(over: string, bewijs: Bewijs[], opties: WeegOpties = {}): Weging {
  const lijst = selecteer(bewijs, opties);
  const mee = lijst.filter(x => x.reden === 'telt');
  const w = weigh(over, mee.map(x => alsBewijs(over, x.bewijs)));
  // Binnen een groep telt per kant alleen het sterkste stuk; bij gelijke kracht het eerste in de lijst.
  const beste = new Map<string, GewogenBewijs>();
  for (const x of mee) {
    const k = `${x.bewijs.houding}|${x.bewijs.groep}`;
    const nu = beste.get(k);
    if (!nu || GEWICHT[x.bewijs.kracht] > GEWICHT[nu.bewijs.kracht]) beste.set(k, x);
  }
  for (const x of mee) {
    const b = beste.get(`${x.bewijs.houding}|${x.bewijs.groep}`)!;
    if (b !== x) { x.reden = 'zelfde-groep'; x.door = b.bewijs.id; }
  }
  return { status: w.status, steun: w.support, tegen: w.contradict, groepen: new Set(mee.map(x => x.bewijs.groep)).size, bewijs: lijst };
}

export const weegStelling = (s: Stelling, o: WeegOpties = {}): Weging => weegBewijs(s.id, s.bewijs, o);

/** Het oordeel per jaar waarin bewijs verscheen: zo is te zien wanneer het omsloeg. */
export function tijdlijn(bewijs: Bewijs[], extra: Bewijs[] = []): { jaar: number; status: Status; steun: number; tegen: number }[] {
  return [...new Set([...bewijs, ...extra].map(b => b.jaar))].sort((a, b) => a - b)
    .map(jaar => { const w = weegBewijs('s', bewijs, { jaar, extra }); return { jaar, status: w.status, steun: w.steun, tegen: w.tegen }; });
}

/** Hoe goed is de bron na te lopen? Zegt niets over gelijk hebben, en telt daarom nooit mee in de weging. */
export function bronControles(w: Werk): { naam: string; ok: boolean }[] {
  return [
    { naam: 'Vaste verwijzing (handle, DOI of resolver)', ok: !!w.doi || /hdl\.handle\.net|resolver\.tno\.nl/.test(w.url) },
    { naam: 'Rapportnummer', ok: !!w.nummer },
    { naam: 'Volledige tekst openbaar en gelezen', ok: !!w.volledig && w.tekstlaag !== false },
    { naam: 'Auteurs vermeld in de metadata', ok: (w.auteurs?.length ?? 0) > 0 },
  ];
}

export const STATUS_UITLEG: Record<Status, string> = {
  verondersteld: 'Nog geen bewijs dat meetelt.',
  'zwak ondersteund': 'Er is steun, maar te weinig onafhankelijke steun om erop te bouwen.',
  ondersteund: 'Genoeg steun en geen tegenspraak die meetelt.',
  betwist: 'De bronnen spreken elkaar tegen.',
  'zwak weersproken': 'Er is tegenspraak, maar te weinig om de stelling te verwerpen.',
  weerlegd: 'Genoeg tegenspraak en geen steun die meetelt.',
};
