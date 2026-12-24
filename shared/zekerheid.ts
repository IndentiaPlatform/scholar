// Wat "zekerheid" in Scholar betekent. Eén plek voor de niveaus, de gemeten percentages en de uitleg ernaast.
// Een percentage komt hier alleen in als het gemeten is: het deel van een steekproef dat klopte, met de omvang erbij.
import type { AntwoordZin } from './gesprek.ts';

export type Niveau = 'hoog' | 'redelijk' | 'deels' | 'niet' | 'geen-bron';
export const NIVEAUS: Record<Niveau, { naam: string; kort: string; uitleg: string }> = {
  hoog: { naam: 'Staat in de bron', kort: 'in de bron', uitleg: 'Een tweede ronde vond in de genoemde bron een letterlijke zin die dit draagt, en elk getal staat daar ook.' },
  redelijk: { naam: 'Waarschijnlijk in de bron', kort: 'waarschijnlijk', uitleg: 'De tweede ronde vond de zin gedekt door de genoemde bron, maar gaf geen letterlijk citaat dat we konden terugvinden.' },
  deels: { naam: 'Deels in de bron', kort: 'deels', uitleg: 'De hoofdzaak staat in de bron, maar een deel van de zin niet.' },
  niet: { naam: 'Niet in de bron gevonden', kort: 'niet gevonden', uitleg: 'De genoemde bron zegt dit niet, of iets anders. Ga er niet van uit voordat u het zelf heeft nagelezen.' },
  'geen-bron': { naam: 'Zonder bron', kort: 'zonder bron', uitleg: 'De zin beweert iets, maar er staat geen bron bij en die is ook niet gevonden.' },
};
/** Niveaus waarbij de lezer het beste zelf kijkt. */
export const TWIJFEL: ReadonlySet<Niveau> = new Set(['deels', 'niet', 'geen-bron']);
export const VOLGORDE: Niveau[] = ['hoog', 'redelijk', 'deels', 'niet', 'geen-bron'];

export interface Meting { goed: number; n: number }
/**
 * Hoe vaak een zin met dit merk helemaal door zijn bron werd gedragen. Gemeten op 23 december 2026 op de antwoorden op 86 vragen
 * (meten/vragen.json en meten/maken.py); de zinnen en het oordeel staan in meten/zekerheid.json. Een niveau zonder cijfer kwam te weinig voor.
 */
export const GEMETEN: { op: string; vragen: number; per: Partial<Record<Niveau, Meting>>; gezien: Partial<Record<Niveau, number>> } = {
  op: '2026-12-23', vragen: 86, per: { hoog: { goed: 97, n: 100 }, deels: { goed: 28, n: 53 } }, gezien: { hoog: 317, redelijk: 16, deels: 53, niet: 1, 'geen-bron': 3 },
};
/** Goede en foute antwoorden op de 48 vragen die niet voor het afstellen zijn gebruikt, in zes metingen op 23 december 2026: 46, 46, 46, 43, 45 en 46 goed. Het oordeel gaf een ander taalmodel. */
export const ANTWOORDEN = { vragen: 48, nu: { metingen: 6, minst: 43, meest: 46 }, eerst: { goed: 22, deels: 3, fout: 11, niet: 12 } } as const;
/** Zinnen uit AI-samenvattingen die helemaal uit hun citaten volgden, nagelezen naast de citaten. */
export const SAMENGEVAT: Meting = { goed: 78, n: 80 };
/** Het deel dat klopte, en tussen welke grenzen het echte deel met 95% kans ligt (Wilson). Bij weinig zinnen is dat een breed gebied. */
export function aandeel({ goed, n }: Meting): { p: number; van: number; tot: number } | undefined {
  if (!n) return undefined;
  const z = 1.96, p = goed / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return { p, van: Math.max(0, m - h), tot: Math.min(1, m + h) };
}
export const procent = (x: number) => `${Math.round(x * 100)}%`;

export function telNiveaus(zinnen: readonly Pick<AntwoordZin, 'niveau'>[]): Record<Niveau, number> {
  const t: Record<Niveau, number> = { hoog: 0, redelijk: 0, deels: 0, niet: 0, 'geen-bron': 0 };
  for (const z of zinnen) if (z.niveau) t[z.niveau]++;
  return t;
}

/** De cijfers die Lexicon zichzelf geeft, naast wat de site van het instituut zegt. Alleen velden die de site ook noemt, doen mee. */
export function ijk(velden: Iterable<{ zekerheid?: number; oordeel?: string }>): { naam: string; van: number; meting: Meting }[] {
  const banden = [{ naam: '100%', van: 1, goed: 0, n: 0 }, { naam: '95 tot 99%', van: 0.945, goed: 0, n: 0 }, { naam: 'onder 95%', van: 0, goed: 0, n: 0 }];
  for (const v of velden) {
    if (v.zekerheid === undefined || !v.oordeel || v.oordeel === 'alleen-document') continue;
    const b = banden.find(x => v.zekerheid! >= x.van)!;
    b.n++; if (v.oordeel !== 'anders') b.goed++;
  }
  return banden.map(({ naam, van, goed, n }) => ({ naam, van, meting: { goed, n } }));
}
