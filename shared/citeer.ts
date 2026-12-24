// Verwijzingen in APA, BibTeX en RIS. Alleen velden die echt in de metadata staan; niets wordt aangevuld.
import type { Werk } from './types.ts';

type Bron = Pick<Werk, 'id' | 'instituut' | 'titel' | 'auteurs' | 'jaar' | 'datum' | 'soort' | 'nummer' | 'url' | 'doi' | 'bron'>;
export const INSTITUUT: Record<string, string> = {
  TNO: 'TNO', MARIN: 'Maritime Research Institute Netherlands (MARIN)', NLR: 'Koninklijk Nederlands Lucht- en Ruimtevaartcentrum (NLR)',
};
/** Een document van de berichtenbus noemt soms zelf een uitgever; anders geldt de naam van de bron. */
const huis = (w: Bron): string => INSTITUUT[w.instituut] ?? w.bron ?? w.instituut;
const link = (w: Bron) => (w.doi ? `https://doi.org/${w.doi}` : w.url);
/** 'Doorn, J. van' → 'van Doorn, J.' (APA zet het voorvoegsel vooraan). */
const apaNaam = (a: string) => a.replace(/^([^,]+), ((?:[^\s.]+\.)+)\s+([a-z' ]+)$/i, (_, f, v, t) => `${t} ${f}, ${v}`).replace(/\.(?=[A-Z])/g, '. ');

export function apa(w: Bron): string {
  const n = (w.auteurs ?? []).map(apaNaam);
  const wie = n.length === 0 ? huis(w) : n.length === 1 ? n[0]
    : n.length <= 20 ? `${n.slice(0, -1).join(', ')}, & ${n[n.length - 1]}` : `${n.slice(0, 19).join(', ')}, … ${n[n.length - 1]}`;
  const rapport = ['rapport', 'overig', 'presentatie', 'boek', 'proefschrift'].includes(w.soort);
  const deel = [w.titel.replace(/\.$/, ''), w.nummer ? ` (${w.nummer})` : ''].join('');
  const waar = rapport ? (n.length ? ` ${huis(w)}.` : '') : w.bron ? ` ${w.bron.replace(/\.$/, '')}.` : '';
  return `${wie.replace(/\.$/, '')}. (${w.jaar}). ${deel}.${waar} ${link(w)}`;
}

const tex = (s: string) => s.replace(/[\\{}]/g, '').replace(/([&%$#_])/g, '\\$1');
export function bibtex(w: Bron): string {
  const soort = w.soort === 'artikel' || w.soort === 'vakblad' ? 'article' : w.soort === 'congresbijdrage' ? 'inproceedings' : w.soort === 'boek' ? 'book' : w.soort === 'proefschrift' ? 'phdthesis' : 'techreport';
  const velden: [string, string | undefined][] = [
    ['title', `{${tex(w.titel)}}`], ['author', w.auteurs?.length ? w.auteurs.map(tex).join(' and ') : `{${tex(huis(w))}}`], ['year', String(w.jaar)],
    [soort === 'article' ? 'journal' : soort === 'inproceedings' ? 'booktitle' : soort === 'phdthesis' ? 'school' : 'institution', soort === 'article' || soort === 'inproceedings' ? w.bron && tex(w.bron) : tex(huis(w))],
    ['number', w.nummer && tex(w.nummer)], ['doi', w.doi], ['url', w.url],
  ];
  return `@${soort}{${w.id.replace(/[^a-z0-9-]/gi, '')},\n${velden.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

export function ris(w: Bron): string {
  const ty = w.soort === 'artikel' ? 'JOUR' : w.soort === 'vakblad' ? 'MGZN' : w.soort === 'congresbijdrage' ? 'CONF' : w.soort === 'proefschrift' ? 'THES' : w.soort === 'boek' ? 'BOOK' : 'RPRT';
  const r: [string, string | undefined][] = [
    ['TY', ty], ...(w.auteurs?.length ? w.auteurs : [huis(w)]).map((a): [string, string] => ['AU', a]), ['TI', w.titel], ['PY', String(w.jaar)], ['DA', w.datum.replaceAll('-', '/')],
    ['T2', ['JOUR', 'MGZN', 'CONF'].includes(ty) ? w.bron : undefined], ['PB', huis(w)], ['M1', w.nummer], ['DO', w.doi], ['UR', w.url],
  ];
  return `${r.filter(([, v]) => v).map(([k, v]) => `${k}  - ${v!.replace(/\s+/g, ' ')}`).join('\r\n')}\r\nER  - \r\n`;
}
