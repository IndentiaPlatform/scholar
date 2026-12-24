// In welke taal staat een tekst, en is een vertaling na te rekenen? Zonder taalmodel; de browser en de server gebruiken hetzelfde.
export type Taal = 'nl' | 'en';
export const TAALNAAM: Record<Taal, string> = { nl: 'Nederlands', en: 'Engels' };
export const ander = (t: Taal): Taal => (t === 'nl' ? 'en' : 'nl');

const NL = new Set('de het een van en op te voor met zijn niet aan er om ook als bij door wordt worden naar deze dit die tot uit werd kan kunnen hebben heeft dan maar meer moet nog wel geen ze zij we tussen onder zonder volgens waarbij welke deel onderzoek schip schepen veiligheid ministerie en/of zoals hoe wat dat omdat na uit tussen waarin waarmee waarop gebruikt gebruik gebruikte uitgedrukt bepaalde bepaald zowel tijdens binnen tegen tijd vaak worden'.split(' '));
const EN = new Set('the and to a for that are on as by this be from at which were has have it its with can will we our their these not or an been between under without during into than more should would could may such within based using study research ship ships safety report ministry how what because used through each when where who all any two'.split(' '));

/** Lettergroepen die in de ene taal gewoon zijn en in de andere zeldzaam, voor korte teksten zonder lidwoord of voegwoord. */
const NL_VORM = /ij|sch|aa|uu|oe[krtdnm]|ee[rnldst]|oo[rnlst]|lijke?\b|heid\b|ties?\b|eren\b|baar\b|ische\b/g, EN_VORM = /th|wh|ck|sh|tions?\b|ing\b|ough|ments?\b|ly\b|ity\b|ea|ous\b|ble\b/g;

/** Alleen een antwoord als het duidelijk is; anders geldt `terugval`, meestal de taal van het rapport. */
export function raadTaal(t: string, terugval?: string): Taal | undefined {
  let n = 0, e = 0;
  // Geen losse letters uit A-gewogen of e-mail: die zijn van geen van beide talen.
  for (const w of t.toLowerCase().match(/(?<![\p{L}\d-])[a-zà-ÿ/]+(?![\p{L}\d]|-\p{L})/gu) ?? []) { if (NL.has(w)) n++; if (EN.has(w)) e++; }
  if (n > e * 1.5 && (n > 1 || e === 0) && n > 0) return 'nl';
  if (e > n * 1.5 && (e > 1 || n === 0) && e > 0) return 'en';
  if (Math.abs(n - e) < 2) {
    const k = t.toLowerCase(), vn = n + (k.match(NL_VORM)?.length ?? 0), ve = e + (k.match(EN_VORM)?.length ?? 0);
    if (vn > ve * 1.5 && vn > 1) return 'nl';
    if (ve > vn * 1.5 && ve > 1) return 'en';
  }
  return terugval === 'nl' || terugval === 'en' ? terugval : undefined;
}
/** Langer dan dit gaat niet in één keer naar het model. */
export const MAX_TEKST = 8000;
/** Een code, naam in hoofdletters of getal heeft geen vertaling nodig. */
export const isVertaalbaar = (t: string): boolean => t.length <= MAX_TEKST && (/[a-zà-ÿ]{3}/.test(t) || /\p{L}{3,}\s+\p{L}{3,}/u.test(t));

/** Getallen zonder scheidingstekens: 1,250.5 en 1.250,5 worden allebei 12505. */
export function getallen(t: string): string[] {
  const s = t.replace(/(?<![\d.,])(\d{1,3})((?:[ \u00a0\u202f]\d{3})+)(?!\d)/g, (_, a: string, b: string) => a + b.replace(/\D/g, ''));
  return (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map(x => x.replace(/[.,]/g, '')).sort();
}
const verschil = (a: string[], b: string[]): string[] => { const r = [...b]; return a.filter(x => { const i = r.indexOf(x); if (i < 0) return true; r.splice(i, 1); return false; }); };
const verwijzingen = (t: string): string[] => [...t.matchAll(/\]\(([^)\s]+)\)/g)].map(m => m[1]!).sort();

/** Wat er aan een vertaling niet klopt. `weg`: niet bruikbaar. Anders een zin voor de lezer. */
export function keur(bron: string, vertaling: string): { weg?: string; let_op?: string } {
  if (!vertaling.trim()) return { weg: 'leeg' };
  if (verwijzingen(bron).join() !== verwijzingen(vertaling).join()) return { weg: 'verwijzingen' };
  if (bron.length > 60 && (vertaling.length < bron.length * 0.4 || vertaling.length > bron.length * 2.6)) return { weg: 'lengte' };
  const mist = verschil(getallen(bron), getallen(vertaling)), extra = verschil(getallen(vertaling), getallen(bron));
  if (mist.length || extra.length) return { let_op: 'De getallen in de vertaling wijken af. Lees het origineel.' };
  return {};
}
