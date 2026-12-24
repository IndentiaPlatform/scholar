// RDF lezen en opschrijven voor de RDF-weergaven: van N-Triples (met de tripelterm van RDF 1.2) naar een tabel, Turtle en JSON-LD.
// Werkt op de server en in de browser. Alleen N-Triples komt binnen; dat maakt de server zelf.
export type RdfTerm = { soort: 'iri'; waarde: string } | { soort: 'leeg'; waarde: string } | { soort: 'tekst'; waarde: string; taal?: string; type?: string } | { soort: 'tripel'; s: RdfTerm; p: RdfTerm; o: RdfTerm };
export interface Tripel { s: RdfTerm; p: RdfTerm; o: RdfTerm }

export const VOORVOEGSEL: Record<string, string> = {
  isch: 'https://id.indentia.ai/scholar/', idoc: 'https://id.indentia.ai/document/', iglos: 'https://id.indentia.ai/glossary/', iid: 'https://id.indentia.ai/identity/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', rdfs: 'http://www.w3.org/2000/01/rdf-schema#', xsd: 'http://www.w3.org/2001/XMLSchema#', owl: 'http://www.w3.org/2002/07/owl#', skos: 'http://www.w3.org/2004/02/skos/core#',
  prov: 'http://www.w3.org/ns/prov#', dcterms: 'http://purl.org/dc/terms/', fabio: 'http://purl.org/spar/fabio/', cito: 'http://purl.org/spar/cito/', foaf: 'http://xmlns.com/foaf/0.1/',
};
const XSD = VOORVOEGSEL.xsd!, RDF = VOORVOEGSEL.rdf!;
const ONTSNAP: Record<string, string> = { t: '\t', b: '\b', n: '\n', r: '\r', f: '\f', '"': '"', "'": "'", '\\': '\\' };
const los = (s: string) => s.replace(/\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})|\\(.)/g, (_, a: string, b: string, c: string) => (a ? String.fromCharCode(parseInt(a, 16)) : b ? String.fromCodePoint(parseInt(b, 16)) : ONTSNAP[c] ?? c));

export function leesTripels(nt: string): Tripel[] {
  const uit: Tripel[] = [];
  for (const regel of nt.split('\n')) {
    let i = 0;
    const wit = () => { while (regel[i] === ' ' || regel[i] === '\t') i++; };
    const fout = (): never => { throw new Error(`geen N-Triples: ${regel.slice(0, 120)}`); };
    const term = (): RdfTerm => {
      wit();
      if (regel.startsWith('<<(', i)) { i += 3; const s = term(), p = term(), o = term(); wit(); if (!regel.startsWith(')>>', i)) fout(); i += 3; return { soort: 'tripel', s, p, o }; }
      const m = /^(?:<([^>]*)>|_:([\w.-]*[\w-])|"((?:[^"\\]|\\.)*)"(?:@([A-Za-z]+(?:-[\w]+)*)(?:--\w+)?|\^\^<([^>]*)>)?)/.exec(regel.slice(i));
      if (!m) return fout();
      i += m[0].length;
      return m[1] !== undefined ? { soort: 'iri', waarde: los(m[1]) } : m[2] !== undefined ? { soort: 'leeg', waarde: m[2] } : { soort: 'tekst', waarde: los(m[3]!), ...(m[4] ? { taal: m[4].toLowerCase() } : {}), ...(m[5] && m[5] !== `${XSD}string` ? { type: m[5] } : {}) };
    };
    wit(); if (!regel[i] || regel[i] === '#') continue;
    uit.push({ s: term(), p: term(), o: term() });
  }
  return uit;
}

/** `https://id.indentia.ai/scholar/Claim` → `isch:Claim`, als dat ook in Turtle zo mag heten. */
export function verkort(iri: string): string | undefined {
  let beste: [string, string] | undefined;
  for (const x of Object.entries(VOORVOEGSEL)) if (iri.startsWith(x[1]) && (!beste || x[1].length > beste[1].length)) beste = x;
  if (!beste) return undefined;
  const r = iri.slice(beste[1].length);
  return /^[A-Za-z_][\w-]*$/.test(r) ? `${beste[0]}:${r}` : undefined;
}
const esc = (s: string) => s.replace(/[\\"\n\r\t\u0000-\u001f\u007f]/g, c => ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' })[c] ?? `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
function ttl(t: RdfTerm, wijs: (iri: string) => string): string {
  if (t.soort === 'iri') return wijs(t.waarde);
  if (t.soort === 'leeg') return `_:${t.waarde}`;
  if (t.soort === 'tripel') return `<<( ${ttl(t.s, wijs)} ${ttl(t.p, wijs)} ${ttl(t.o, wijs)} )>>`;
  if (t.type === `${XSD}integer` && /^[+-]?\d+$/.test(t.waarde)) return t.waarde;
  if (t.type === `${XSD}boolean` && /^(true|false)$/.test(t.waarde)) return t.waarde;
  return `"${esc(t.waarde)}"${t.taal ? `@${t.taal}` : t.type ? `^^${wijs(t.type)}` : ''}`;
}
const sleutel = (t: RdfTerm): string => (t.soort === 'tripel' ? `<<${sleutel(t.s)}${sleutel(t.p)}${sleutel(t.o)}>>` : `${t.soort} ${t.waarde}${t.soort === 'tekst' ? `@${t.taal ?? ''}^${t.type ?? ''}` : ''}`);
/** Per onderwerp en eigenschap bij elkaar, `a` voorop, dubbele weg. */
export function groepeer(l: readonly Tripel[]): { s: RdfTerm; per: { p: string; o: RdfTerm[] }[] }[] {
  const uit = new Map<string, { s: RdfTerm; per: Map<string, Map<string, RdfTerm>> }>();
  for (const { s, p, o } of l) { const k = sleutel(s), g = uit.get(k) ?? { s, per: new Map() }, pi = (p as { waarde: string }).waarde, v = g.per.get(pi) ?? new Map(); v.set(sleutel(o), o); g.per.set(pi, v); uit.set(k, g); }
  return [...uit.values()].map(g => ({ s: g.s, per: [...g.per].sort(([a], [b]) => Number(b === `${RDF}type`) - Number(a === `${RDF}type`)).map(([p, o]) => ({ p, o: [...o.values()] })) }));
}
export function naarTurtle(l: readonly Tripel[]): string {
  const gebruikt = new Set<string>(), wijs = (iri: string) => { const k = verkort(iri); if (!k) return `<${iri}>`; gebruikt.add(k.split(':')[0]!); return k; };
  const blokken = groepeer(l).map(g => `${ttl(g.s, wijs)} ${g.per.map(({ p, o }) => `${p === `${RDF}type` ? 'a' : wijs(p)} ${o.map(x => ttl(x, wijs)).join(o.length > 3 ? ',\n    ' : ', ')}`).join(' ;\n  ')} .`);
  return `${Object.entries(VOORVOEGSEL).filter(([k]) => gebruikt.has(k)).map(([k, v]) => `PREFIX ${k}: <${v}>`).join('\n')}\n\n${blokken.join('\n\n')}\n`;
}
/** JSON-LD 1.1 kent geen tripelterm. Zulke tripels blijven weg; het aantal staat erbij, zodat niemand denkt dat het alles is. */
export function naarJsonLd(l: readonly Tripel[]): { tekst: string; weg: number } {
  const gebruikt = new Set<string>(), wijs = (iri: string) => { const k = verkort(iri); if (k) gebruikt.add(k.split(':')[0]!); return k ?? iri; };
  const goed = l.filter(t => t.o.soort !== 'tripel' && t.s.soort !== 'tripel');
  const id = (t: RdfTerm) => (t.soort === 'leeg' ? `_:${t.waarde}` : (t as { waarde: string }).waarde);
  const graaf = groepeer(goed).map(g => { const r: Record<string, unknown> = { '@id': id(g.s) };
    for (const { p, o } of g.per) { const w = p === `${RDF}type` ? o.map(x => wijs(id(x))) : o.map(x => (x.soort === 'tekst' ? (x.taal ? { '@value': x.waarde, '@language': x.taal } : x.type === `${XSD}integer` && Number.isSafeInteger(Number(x.waarde)) ? Number(x.waarde) : x.type === `${XSD}boolean` ? x.waarde === 'true' : x.type ? { '@value': x.waarde, '@type': wijs(x.type) } : x.waarde) : { '@id': id(x) })); r[p === `${RDF}type` ? '@type' : wijs(p)] = w.length === 1 ? w[0] : w; }
    return r; });
  return { tekst: `${JSON.stringify({ '@context': Object.fromEntries(Object.entries(VOORVOEGSEL).filter(([k]) => gebruikt.has(k))), '@graph': graaf }, null, 2)}\n`, weg: l.length - goed.length };
}
