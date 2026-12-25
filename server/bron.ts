// De RDF-bladeraar: alles wat de graaf over één IRI weet, in beide richtingen, met namen erbij. Leest met de leestoken.
import type { BronAntwoord, BronRegel } from '../shared/bron.ts';
import type { RdfTerm } from '../shared/rdf-tekst.ts';
import type { Graaf } from './graaf.ts';
import { ongeldig } from './http.ts';
import { GRAAF } from './rdf-map.ts';
import { iri, NS, PREFIXEN, regel, tekst, tripelterm } from './rdf.ts';

type Cel = { type: string; value: unknown; 'xml:lang'?: string; datatype?: string };
const MAX_UIT = 1500, MAX_IN = 300;
/** Alleen de grafen van Scholar. In dezelfde databank kunnen gegevens van een andere toepassing staan. */
const EIGEN = `VALUES ?g { ${Object.values(GRAAF).map(g => `<${g}>`).join(' ')} }`;
export function term(c: Cel): RdfTerm {
  if (c.type === 'uri') return { soort: 'iri', waarde: String(c.value) };
  if (c.type === 'bnode') return { soort: 'leeg', waarde: String(c.value).replace(/[^\w.-]/g, '_') };
  if (c.type === 'triple') { const t = c.value as { subject: Cel; predicate: Cel; object: Cel }; return { soort: 'tripel', s: term(t.subject), p: term(t.predicate), o: term(t.object) }; }
  return { soort: 'tekst', waarde: String(c.value), ...(c['xml:lang'] ? { taal: c['xml:lang'].toLowerCase() } : {}), ...(c.datatype && c.datatype !== `${NS.xsd}string` && !c.datatype.endsWith('#langString') ? { type: c.datatype } : {}) };
}
export const schrijf = (t: RdfTerm): string => (t.soort === 'iri' ? iri(t.waarde) : t.soort === 'leeg' ? `_:${t.waarde}` : t.soort === 'tripel' ? tripelterm(schrijf(t.s), schrijf(t.p), schrijf(t.o)) : t.taal ? tekst(t.waarde, t.taal) : t.type ? `${tekst(t.waarde)}^^${iri(t.type)}` : tekst(t.waarde));
export function leesIri(v: string | null): string {
  const s = v?.trim() ?? '';
  if (s.length > 600 || !/^https?:\/\/[^\s<>"{}|^`\\]+$/.test(s)) throw ongeldig('Geef een volledig adres (IRI) op, bijvoorbeeld https://id.indentia.ai/scholar/Claim.');
  return s;
}
const irisIn = (t: RdfTerm): string[] => (t.soort === 'iri' ? [t.waarde] : t.soort === 'tripel' ? [...irisIn(t.s), ...irisIn(t.p), ...irisIn(t.o)] : []);

export async function leesBron(g: Graaf, adres: string): Promise<BronAntwoord> {
  const x = iri(adres);
  const [uit, in_, noemt, telling] = await Promise.all([
    g.lees(`SELECT ?g ?p ?o WHERE { ${EIGEN} GRAPH ?g { ${x} ?p ?o } } ORDER BY ?p LIMIT ${MAX_UIT + 1}`), g.lees(`SELECT ?g ?s ?p WHERE { ${EIGEN} GRAPH ?g { ?s ?p ${x} } } LIMIT ${MAX_IN + 1}`),
    g.lees(`SELECT ?g ?b ?s ?p ?o WHERE { ${EIGEN} GRAPH ?g { { ?b rdf:reifies <<( ?s ?p ${x} )>> . BIND(${x} AS ?o) } UNION { ?b rdf:reifies <<( ${x} ?p ?o )>> . BIND(${x} AS ?s) } } } LIMIT ${MAX_IN}`),
    g.lees(`SELECT (COUNT(*) AS ?n) WHERE { ${EIGEN} GRAPH ?g { ?s ?p ${x} } }`),
  ]);
  const regels = (l: Record<string, Cel>[], f: (r: Record<string, Cel>) => Omit<BronRegel, 'graaf'>): BronRegel[] => l.map(r => ({ graaf: String(r.g!.value), ...f(r) }));
  const zelf: RdfTerm = { soort: 'iri', waarde: adres };
  const u = regels(uit.slice(0, MAX_UIT), r => ({ s: zelf, p: String(r.p!.value), o: term(r.o!) })), i = regels(in_.slice(0, MAX_IN), r => ({ s: term(r.s!), p: String(r.p!.value), o: zelf }));
  const b = regels(noemt, r => ({ s: term(r.b!), p: `${NS.rdf}reifies`, o: { soort: 'tripel', s: term(r.s!), p: term(r.p!), o: term(r.o!) } }));
  const alle = [...u, ...i, ...b], iris = [...new Set([adres, ...alle.flatMap(r => [...irisIn(r.s), r.p, ...irisIn(r.o)])])].slice(0, 900), namen: Record<string, string> = {};
  for (let n = 0; n < iris.length; n += 300) {
    const rang: Record<string, number> = {};
    for (const r of await g.lees(`SELECT ?x ?l ?r WHERE { VALUES ?x { ${iris.slice(n, n + 300).map(iri).join(' ')} } ${EIGEN} GRAPH ?g { { ?x skos:prefLabel ?l BIND(1 AS ?r) } UNION { ?x dcterms:title ?l BIND(1 AS ?r) } UNION { ?x rdfs:label ?l BIND(1 AS ?r) } UNION { ?x foaf:name ?l BIND(1 AS ?r) } UNION { ?x isch:quotation ?l BIND(3 AS ?r) } UNION { ?x isch:field ?l BIND(3 AS ?r) } } }`)) {
      const k = String(r.x!.value), w = Number(r.r?.value ?? 1) * 2 - (r.l!['xml:lang'] === 'nl' ? 1 : 0);
      if (rang[k] === undefined || w < rang[k]!) { rang[k] = w; namen[k] = String(r.l!.value).slice(0, 220); }
    }
  }
  return { iri: adres, klassen: u.filter(r => r.p === `${NS.rdf}type` && r.o.soort === 'iri').map(r => (r.o as { waarde: string }).waarde), namen, uit: u, in: i, genoemd: b, aantalIn: Number(telling[0]?.n?.value ?? i.length), afgekapt: uit.length > MAX_UIT };
}
export const bronNt = (a: BronAntwoord): string => [...new Set([...a.uit, ...a.genoemd].map(r => regel(schrijf(r.s), iri(r.p), schrijf(r.o))))].join('');

/** Het model zelf: klassen met hun eigenschappen en hoeveel er van elk in de graaf staan. */
export async function leesModel(g: Graaf): Promise<{ klassen: { iri: string; naam: string; en?: string; uitleg?: string; onder: string[]; aantal: number }[]; eigenschappen: { iri: string; naam: string; van: string[]; naar: string[]; aantal: number; object: boolean }[]; gebruik: { van: string; p: string; naar: string; n: number }[] }> {
  const [k, e, n, gebruik] = await Promise.all([
    g.lees(`SELECT ?c ?l ?en ?u (GROUP_CONCAT(DISTINCT STR(?o); separator=" ") AS ?onder) WHERE { ${EIGEN} GRAPH ?g { ?c a owl:Class . OPTIONAL { ?c rdfs:label ?l FILTER(LANG(?l) = "nl") } OPTIONAL { ?c rdfs:label ?en FILTER(LANG(?en) = "en") } OPTIONAL { ?c rdfs:comment ?u } OPTIONAL { ?c rdfs:subClassOf ?o } } } GROUP BY ?c ?l ?en ?u`),
    g.lees(`SELECT ?e ?l ?t (GROUP_CONCAT(DISTINCT STR(?d); separator=" ") AS ?van) (GROUP_CONCAT(DISTINCT STR(?r); separator=" ") AS ?naar) WHERE { ${EIGEN} GRAPH ?g { ?e a ?t . FILTER(?t IN (owl:ObjectProperty, owl:DatatypeProperty)) OPTIONAL { ?e rdfs:label ?l FILTER(LANG(?l) = "nl") } OPTIONAL { ?e rdfs:domain ?d } OPTIONAL { ?e rdfs:range ?r } } } GROUP BY ?e ?l ?t`),
    g.lees('SELECT ?c (COUNT(?s) AS ?n) WHERE { GRAPH <https://id.indentia.ai/sources/_/scholar> { ?s a ?c } } GROUP BY ?c'),
    g.lees('SELECT ?a ?p ?b (COUNT(*) AS ?n) WHERE { GRAPH <https://id.indentia.ai/sources/_/scholar> { ?s ?p ?o . ?s a ?a . ?o a ?b . FILTER(?p != rdf:type) } } GROUP BY ?a ?p ?b'),
  ]);
  const v = (c?: Cel) => (c ? String(c.value) : ''), l = (c?: Cel) => v(c).split(' ').filter(Boolean), tel = new Map(n.map(r => [v(r.c), Number(v(r.n))])), per = new Map<string, number>();
  for (const r of gebruik) per.set(v(r.p), (per.get(v(r.p)) ?? 0) + Number(v(r.n)));
  // De ontologiegraaf bevat ook klassen van de graafmotor zelf; hier telt wat Scholar definieert of gebruikt.
  const eigen = (i: string) => i.startsWith(NS.isch) || tel.has(i);
  return {
    klassen: k.filter(r => eigen(v(r.c))).map(r => ({ iri: v(r.c), naam: v(r.l) || v(r.c).split(/[/#]/).at(-1)!, ...(r.en ? { en: v(r.en) } : {}), ...(r.u ? { uitleg: v(r.u) } : {}), onder: l(r.onder), aantal: tel.get(v(r.c)) ?? 0 })).concat([...tel].filter(([c]) => !k.some(r => v(r.c) === c)).map(([c, aantal]) => ({ iri: c, naam: c.split(/[/#]/).at(-1)!, onder: [], aantal }))),
    eigenschappen: e.filter(r => v(r.e).startsWith(NS.isch) || per.has(v(r.e))).map(r => ({ iri: v(r.e), naam: v(r.l) || v(r.e).split(/[/#]/).at(-1)!, van: l(r.van), naar: l(r.naar), aantal: per.get(v(r.e)) ?? 0, object: v(r.t).endsWith('ObjectProperty') })),
    gebruik: gebruik.map(r => ({ van: v(r.a), p: v(r.p), naar: v(r.b), n: Number(v(r.n)) })),
  };
}
export { PREFIXEN };
