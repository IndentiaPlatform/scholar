// RDF 1.2 in N-Triples-vorm. Termen zijn hier al geserialiseerde tekst; alleen deze functies maken ze.
export const NS = {
  isch: 'https://id.indentia.ai/scholar/', idoc: 'https://id.indentia.ai/document/', iglos: 'https://id.indentia.ai/glossary/', iid: 'https://id.indentia.ai/identity/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', rdfs: 'http://www.w3.org/2000/01/rdf-schema#', xsd: 'http://www.w3.org/2001/XMLSchema#', owl: 'http://www.w3.org/2002/07/owl#',
  skos: 'http://www.w3.org/2004/02/skos/core#', prov: 'http://www.w3.org/ns/prov#', dcterms: 'http://purl.org/dc/terms/', fabio: 'http://purl.org/spar/fabio/', cito: 'http://purl.org/spar/cito/', foaf: 'http://xmlns.com/foaf/0.1/',
} as const;
export const PREFIXEN = Object.entries(NS).map(([p, i]) => `PREFIX ${p}: <${i}>`).join('\n');

const FOUT = /[\u0000-\u0020<>"{}|^`\\[\]]/;
export function iri(s: string): string {
  if (!/^https?:\/\//.test(s)) throw new Error(`geen absolute IRI: ${s.slice(0, 80)}`);
  const v = FOUT.test(s) ? s.replace(/[\u0000-\u0020<>"{}|^`\\[\]]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`) : s;
  return `<${v}>`;
}
export const q = (p: keyof typeof NS, naam: string) => `<${NS[p]}${naam}>`;
const esc = (s: string) => s.replace(/[\\"\n\r\t\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, c =>
  ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' })[c] ?? `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
export const tekst = (s: string, taal?: string) => `"${esc(s)}"${taal ? `@${taal.toLowerCase()}` : ''}`;
export const getal = (n: number) => (Number.isInteger(n) ? `"${n}"^^${q('xsd', 'integer')}` : `"${n}"^^${q('xsd', 'double')}`);
export const dubbel = (n: number) => `"${n}"^^${q('xsd', 'double')}`;
export const waarheid = (b: boolean) => `"${b}"^^${q('xsd', 'boolean')}`;
export const datumTijd = (s: string) => `"${s}"^^${q('xsd', 'dateTime')}`;
export function datum(s: string): string {
  return `"${s}"^^${q('xsd', s.length === 4 ? 'gYear' : s.length === 7 ? 'gYearMonth' : 'date')}`;
}
/** RDF 1.2-tripelterm: de tripel wordt genoemd, niet beweerd. */
export const tripelterm = (s: string, p: string, o: string) => `<<( ${s} ${p} ${o} )>>`;
export const regel = (s: string, p: string, o: string) => `${s} ${p} ${o} .\n`;
export const slug = (s: string) => encodeURIComponent(s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
