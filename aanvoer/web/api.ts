// Wat de server (aanvoer/app.py) teruggeeft, en hoe de pagina erom vraagt.
import { useCallback, useEffect, useRef, useState } from 'react';

export type StaatNaam = 'geen' | 'wacht' | 'bezig' | 'gereed' | 'verstuurd' | 'mislukt' | 'intrekken' | 'ingetrokken';
export interface Omzetting { docling: Record<string, string>; paginas: number; ocr: boolean; /** Bladzijden waar Docling op vastliep; daar staat de kale tekstlaag. */ kaal: number[]; seconden: number }
export interface Regel {
  id: string; titel: string; auteurs?: string[]; instituut: string; jaar: number; soort: string; nummer?: string; paginas: number; bytes: number; licentie?: string; /** Het rapport noemt zichzelf vertrouwelijk of beperkt verspreidbaar. */ besloten?: true;
  staat: StaatNaam; gedaan?: number; fout?: string; verstuurd?: string; bericht?: string; omzetting?: Omzetting;
}
export interface Stand {
  tel: Partial<Record<StaatNaam, number>>; pauze: boolean; nu: { id: string; titel: string; paginas: number; gedaan: number; ocr: boolean }[];
  /** Nog om te zetten. */ bladzijden: number; /** Bladzijden per minuut. */ tempo?: number; seconden?: number;
  pulsar: { staat: 'zoekt' | 'verbonden' | 'weg'; url: string; topic: string; melding?: string | null }; rechten: string[]; omzetters: number;
  verzameling: { datum?: string; publicaties?: number; weggelaten?: { zonder_pdf?: number }; besloten: number; proef?: boolean; documenten: number; paginas: number; bij_de_bron?: boolean };
}
export interface Lijst { totaal: number; per: number; paginas: number; teVersturen: number; documenten: Regel[]; facetten: { instituut: Record<string, number>; soort: Record<string, number>; staat: Partial<Record<StaatNaam, number>> } }
export interface Detail { document: Regel & { datum: string; url: string; samenvatting?: string; trefwoorden?: string[]; bron?: string; sha256: string }; tekst: string | null; voorbeeld: unknown }
export type Doe = 'versturen' | 'omzetten' | 'stoppen' | 'intrekken';
export interface Keuze { q?: string; instituut?: string; soort?: string; van?: string; tot?: string; staat?: string }

export async function vraag<T>(pad: string, inhoud?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`api/${pad}`, inhoud === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhoud) }); } catch { throw new Error('De app antwoordt niet. Draait de container nog?'); }
  // Verloopt de aanmelding, dan stuurt oauth2-proxy een 401; opnieuw laden brengt u bij het inloggen.
  if (r.status === 401) { location.reload(); throw new Error('Uw aanmelding is verlopen.'); }
  const d = await r.json().catch(() => ({})) as T & { fout?: string };
  if (!r.ok) throw new Error(d.fout ?? `De app gaf fout ${r.status}.`);
  return d;
}

/** Haalt iets op en ververst het om de zoveel tijd, ook na `nu()`. Een oud antwoord overschrijft nooit een nieuwer. */
export function useVers<T>(pad: string | null, elke: (d?: T) => number): { d?: T; fout?: string; nu: () => void } {
  const [s, zet] = useState<{ pad?: string | null; d?: T; fout?: string }>({}), beurt = useRef(0), [tik, zetTik] = useState(0), ritme = useRef(elke);
  ritme.current = elke;
  useEffect(() => {
    if (!pad) return;
    let klok: ReturnType<typeof setTimeout> | undefined, weg = false;
    const haal = async () => {
      const n = ++beurt.current;
      let d: T | undefined;
      try { d = await vraag<T>(pad); if (!weg && n === beurt.current) zet({ pad, d }); } catch (e) { if (!weg && n === beurt.current) zet(o => ({ ...o, fout: (e as Error).message })); }
      if (!weg) klok = setTimeout(haal, document.hidden ? 15_000 : ritme.current(d));
    };
    void haal();
    return () => { weg = true; clearTimeout(klok); };
  }, [pad, tik]);
  return { d: s.d, fout: s.fout, nu: useCallback(() => zetTik(t => t + 1), []) };
}
