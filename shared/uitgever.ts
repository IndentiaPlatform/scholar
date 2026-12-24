// Wie gaf een publicatie uit? Het titelblad gaat voor: niet elk rapport in de lijst van een instituut is door dat instituut gemaakt.
import { INGEST, type Instituut, type Uitgever, type Veld, type Werk } from './types.ts';

export const INSTITUUT: Record<string, string> = {
  TNO: 'Nederlandse Organisatie voor toegepast-natuurwetenschappelijk onderzoek', MARIN: 'Maritiem Research Instituut Nederland', NLR: 'Koninklijke NLR, Nederlands Lucht- en Ruimtevaartcentrum',
};
const HERKEN: [Instituut, RegExp][] = [
  ['NLR', /\bNLR\b|Netherlands Aerospace Cent|Lucht-? ?en Ruimtevaart|\bNLL\b/i], ['MARIN', /\bMARIN\b|Mariti(?:me|em) Research Instit/i], ['TNO', /\bTNO\b|toegepast[- ]natuurwetenschappelijk/i],
];
export const welkInstituut = (n: string): Instituut | undefined => HERKEN.find(([, r]) => r.test(n))?.[0];

/** Een lijst van organisaties. Een komma binnen een naam ("Ministerie van A, B en C") mag hem niet in stukken knippen. */
const ADRES = /^\d{4}\s?[A-Z]{2}\b|^(?:Postbus|P\.?O\.? Box)\s|(?:weg|straat|laan|plein|kade|dijk|singel|gracht|hof|road|street|avenue)\s+\d/i;
export function namen(t: string): string[] {
  const uit: string[] = [];
  for (const x of t.split(/\s*[;,]\s*(?:met namens |namens |en het (?=Ministerie))?|\s+en het (?=Ministerie)/).filter((x): x is string => !!x && !ADRES.test(x))) {
    const v = uit.at(-1);
    if (v && (/^(?:Welzijn|Natuur|Directie|Directorate|Directoraat|B\.?V|N\.?V|Verkeer|Landbouw)\b/.test(x) || /^[a-z]/.test(x))) uit[uit.length - 1] = `${v}, ${x}`; else uit.push(x);
  }
  return uit;
}

/** Dezelfde opdrachtgever heet in elk rapport anders. Eén naam per organisatie; wat hier niet staat, blijft zoals het er staat. */
const OPDRACHT: [string, RegExp][] = [
  ['Ministerie van Infrastructuur en Waterstaat', /Infrastructuur (?:en|&) Waterstaat|Infrastructure and Water Management|\bI\s?&\s?W\b|\bIenW\b/i], ['Rijkswaterstaat', /Rijkswaterstaat|\bRWS\b/],
  ['Ministerie van Economische Zaken en Klimaat', /Economische Zaken|Economic Affairs/i], ['Ministerie van Binnenlandse Zaken', /Binnenlandse Zaken/i], ['Ministerie van Volksgezondheid, Welzijn en Sport', /Volksgezondheid, Welzijn/i], ['Ministerie van Defensie', /Ministerie van Defensie|Ministry of Defence|Defence Materiel Organi[sz]ation|Royal Netherlands (?:Air Force|Navy|Army)|Koninklijke (?:Luchtmacht|Marine|Landmacht)/i],
  ['ESA', /European Space Agency|\bESA\b/], ['SESAR (EU)', /\bSESAR\b/], ['NIVR', /\bNIVR\b/],
  ['Rijksdienst voor Ondernemend Nederland', /Ondernemend Nederland|\bRVO\b/], ['RIVM', /\bRIVM\b|Volksgezondheid en Milieu/i], ['Europese Commissie', /European Commission|Europese Commissie/i], ['Clean Sky 2 (EU)', /Clean Sky/i],
  ['Europese luchtvaartorganisaties', /ACI[- ]EUROPE|representatives of European airports/i], ['KLM, Schiphol en BARIN', /\bKLM\b.*\bBARIN\b/], ['World Class Maintenance', /World Class Maintenance/i],
];
/** Noemt een instituut zichzelf als opdrachtgever, dan is dat eigen onderzoek; het heeft daar veel namen voor. */
export function opdrachtgevers(t: string): string[] { const l = OPDRACHT.filter(([, r]) => r.test(t)).map(([n]) => n); return l.length ? l : [...new Set(namen(t).map(n => { const i = welkInstituut(n); return i ? `${i} (eigen onderzoek)` : n; }))]; }
/** Rubriceringen in twee talen teruggebracht tot een paar woorden. */
export const rubriek = (t: string): string => (/confiden|vertrouwelijk/i.test(t) ? 'Vertrouwelijk' : /^unc\w*ied$|unclassified|ongerubriceerd|^u$/i.test(t.trim()) ? 'Ongerubriceerd' : /publi|unlimited|openbaar|open access|^pu$/i.test(t.trim()) ? 'Openbaar' : /project related/i.test(t) ? 'Projectgebonden' : t);

const PLAATS = /^(?:the )?(?:netherlands|nederland|holland|amsterdam|hague|den haag|'s-gravenhage|delft|marknesse|emmeloord|noordoostpolder|wageningen|rotterdam|utrecht|eindhoven|leiden|soesterberg|germany|france|united kingdom|uk|usa|united states|belgium|italy|spain|london|new york|paris|berlin|[A-Z]{2})$/i;
export function uitgeverVan(w: Pick<Werk, 'instituut' | 'soort' | 'bron' | 'nummer'> & { id?: string }, velden: readonly Pick<Veld, 'veld' | 'waarde' | 'pagina'>[] = []): Uitgever {
  const o = velden.find(v => v.veld === 'organisatie'), reeks = w.bron && w.bron !== w.nummer && !/^NLR Technical Publication$/i.test(w.bron) ? w.bron : undefined;
  if (o) {
    // "Amsterdam, The Netherlands" is een adres en geen tweede uitgever; een instituut dat in twee talen genoemd wordt evenmin.
    const alle = namen(o.waarde), l = (alle.filter(n => !PLAATS.test(n)).length ? alle.filter(n => !PLAATS.test(n)) : alle).map(n => ({ naam: n, instituut: welkInstituut(n) })).sort((a, b) => Number(b.instituut === w.instituut) - Number(a.instituut === w.instituut)).filter((x, i, l) => l.findIndex(y => (x.instituut ? y.instituut === x.instituut : y.naam === x.naam)) === i);
    return { ...l[0]!, uit: 'rapport', ...(o.pagina ? { pagina: o.pagina } : {}), ...(l.length > 1 ? { met: l.slice(1).map(x => x.naam) } : {}) };
  }
  // Bij een document van de berichtenbus is de bron een systeem en geen uitgever.
  if (w.id?.startsWith(INGEST)) { const i = w.bron && welkInstituut(w.bron); return { ...(w.bron ? { naam: w.bron } : {}), ...(i ? { instituut: i } : {}), uit: 'lijst' }; }
  // Het huisblad van MARIN heet "MARIN Report 132"; dat is wel een uitgave van het instituut zelf.
  if (w.soort === 'rapport' || (reeks && welkInstituut(reeks) === w.instituut && w.soort === 'vakblad')) return { naam: w.instituut, instituut: w.instituut, uit: 'lijst', ...(reeks ? { reeks } : {}) };
  return { ...(reeks ? { reeks } : {}), uit: 'lijst' };
}
