// De SHACL-vormen als leesbare regels, en per regel hoeveel feiten in de graaf er niet aan voldoen. Leest alleen de schrijfwijze van
// ontologie/shapes.ttl; staat daar iets wat hier niet bekend is, dan is dat een fout en geen overgeslagen regel.
import type { Graaf } from './graaf.ts';
import { iri, NS } from './rdf.ts';

export interface VormRegel { pad: string; min?: number; max?: number; type?: string; klasse?: string; uit?: string[]; vanaf?: number; tot?: number; lengte?: number; bericht?: string; fouten?: number; voorbeelden?: string[] }
export interface Vorm { klasse: string; aantal?: number; regels: VormRegel[] }
const vol = (k: string): string => { const m = /^([a-z]+):([\w-]+)$/.exec(k), ns = m && (m[1] === 'sh' ? 'http://www.w3.org/ns/shacl#' : (NS as Record<string, string>)[m[1]!]); if (!ns) throw new Error(`onbekende naam in shapes.ttl: ${k}`); return `${ns}${m![2]}`; };

export function leesVormen(ttl: string): Vorm[] {
  const uit: Vorm[] = [];
  for (const blok of ttl.replace(/^#.*$/gm, '').replace(/^@prefix.*$/gm, '').split(/\]\s*\.\s*(?=\n|$)/)) {
    if (!blok.trim()) continue;
    const k = /sh:targetClass\s+([\w:-]+)/.exec(blok);
    if (!k) throw new Error(`vorm zonder doelklasse: ${blok.trim().slice(0, 60)}`);
    const regels = [...blok.matchAll(/sh:property\s*\[([\s\S]*?)(?=\]\s*;\s*sh:property|$)/g)].map(([, t]) => {
      const r: VormRegel = { pad: '' };
      for (const [, n, w] of t!.replace(/\]\s*$/, '').matchAll(/sh:(\w+)\s+(\((?:[^()"]|"[^"]*")*\)|"(?:[^"\\]|\\.)*"(?:@\w+)?|[\w:.-]+)/g)) {
        if (n === 'path') r.pad = vol(w!); else if (n === 'minCount') r.min = Number(w); else if (n === 'maxCount') r.max = Number(w); else if (n === 'datatype') r.type = vol(w!); else if (n === 'class') r.klasse = vol(w!);
        else if (n === 'in') r.uit = [...w!.matchAll(/"([^"]*)"/g)].map(m => m[1]!); else if (n === 'minInclusive') r.vanaf = Number(w); else if (n === 'maxInclusive') r.tot = Number(w); else if (n === 'minLength') r.lengte = Number(w); else if (n === 'message') r.bericht = /"(.*)"/.exec(w!)![1]; else throw new Error(`onbekende regel in shapes.ttl: sh:${n}`);
      }
      return r;
    });
    uit.push({ klasse: vol(k[1]!), regels });
  }
  return uit;
}
/** De patronen die een overtreding beschrijven, met `?s` als overtreder. */
export function overtreding(klasse: string, r: VormRegel): string[] {
  const s = `?s a ${iri(klasse)} .`, p = iri(r.pad), uit: string[] = [];
  if (r.min) uit.push(`${s} FILTER NOT EXISTS { ?s ${p} ?o }`);
  if (r.max === 1) uit.push(`${s} ?s ${p} ?o1 , ?o2 . FILTER(STR(?o1) < STR(?o2))`);
  if (r.type) uit.push(`${s} ?s ${p} ?o . FILTER(DATATYPE(?o) != ${iri(r.type)})`);
  if (r.klasse) uit.push(`${s} ?s ${p} ?o . FILTER NOT EXISTS { ?o a ${iri(r.klasse)} }`);
  if (r.uit) uit.push(`${s} ?s ${p} ?o . FILTER(STR(?o) NOT IN (${r.uit.map(x => JSON.stringify(x)).join(', ')}))`);
  if (r.vanaf !== undefined) uit.push(`${s} ?s ${p} ?o . FILTER(?o < ${r.vanaf})`);
  if (r.tot !== undefined) uit.push(`${s} ?s ${p} ?o . FILTER(?o > ${r.tot})`);
  if (r.lengte !== undefined) uit.push(`${s} ?s ${p} ?o . FILTER(STRLEN(STR(?o)) < ${r.lengte})`);
  return uit;
}
export async function toetsVormen(g: Graaf, ttl: string): Promise<{ vormen: Vorm[]; op: string }> {
  const vormen = leesVormen(ttl), C = '<https://id.indentia.ai/sources/_/scholar>';
  for (const v of vormen) {
    v.aantal = Number((await g.lees(`SELECT (COUNT(?s) AS ?n) WHERE { GRAPH ${C} { ?s a ${iri(v.klasse)} } }`))[0]?.n?.value ?? 0);
    for (const r of v.regels) {
      const l = new Set<string>();
      for (const patroon of overtreding(v.klasse, r)) for (const x of await g.lees(`SELECT DISTINCT ?s WHERE { GRAPH ${C} { ${patroon} } } LIMIT 1000`)) l.add(String(x.s!.value));
      r.fouten = l.size; if (l.size) r.voorbeelden = [...l].slice(0, 5);
    }
  }
  return { vormen, op: new Date().toISOString() };
}
