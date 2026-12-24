// Het artikel als document in de bewerker, en terug naar wat de motor verwacht. Zonder browser te gebruiken, dus te toetsen.
import { type Attrs, type Mark, type Node, Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { type Aanhaling, type Artikel, type BladRegel, type BladSectie, blokken, cellen, ontleed, schrijf, type Sectie, type Tekstdeel, type Vorm, type Zin } from '../../../shared/wiki.ts';

/** Een citaat dat nog niet in de wiki staat, met wat de lezer ervan wil zien. */
export interface NieuwCitaat extends Aanhaling { id: string; taal: string; naam: string }
/** De bron achter een zin. Zo'n blokje sluit de zin af: alles ervoor, tot het vorige blokje, rust op deze citaten. */
export interface Bron { plek: string | null; claims: string[]; citaten: NieuwCitaat[]; eigen: boolean; reeks: string }
export const LEEG: Bron = { plek: null, claims: [], citaten: [], eigen: false, reeks: '' };

const tekst = (x: unknown, max = 4000): string => (typeof x === 'string' ? x.slice(0, max) : '');
/** Een blokje van het klembord kan van overal komen. Wat niet klopt, valt weg; de motor kijkt elk citaat toch zelf na. */
export function leesBron(json: string | null): Bron {
  try {
    const j = JSON.parse(json ?? '') as Record<string, unknown>;
    return {
      plek: /^[\w-]{1,64}$/.test(tekst(j.plek)) ? tekst(j.plek) : null, eigen: j.eigen === true, reeks: tekst(j.reeks, 200),
      claims: Array.isArray(j.claims) ? j.claims.filter((c): c is string => typeof c === 'string' && /^[\w-]{1,64}$/.test(c)).slice(0, 12) : [],
      citaten: Array.isArray(j.citaten) ? (j.citaten as Record<string, unknown>[]).filter(c => c && typeof c === 'object' && tekst(c.werk) && tekst(c.citaat)).slice(0, 8).map(c => ({ werk: tekst(c.werk, 120), pagina: Number(c.pagina) || 0, citaat: tekst(c.citaat), id: tekst(c.id, 64), taal: tekst(c.taal, 12), naam: tekst(c.naam, 300) })) : [],
    };
  } catch { return LEEG; }
}

const tabel = tableNodes({ tableGroup: 'blok', cellContent: 'celtekst', cellAttributes: {} });
const orde = (d: HTMLElement) => ({ orde: d.dataset.orde ?? null });
export const schema = new Schema({
  nodes: {
    doc: { content: 'blok+' },
    alinea: { group: 'blok', content: 'inline*', parseDOM: [{ tag: 'li p, td p, th p', skip: true, priority: 80 }, { tag: 'p' }, { tag: 'blockquote > p', priority: 60 }], toDOM: () => ['p', 0] },
    kop: {
      group: 'blok', content: 'text*', marks: '', defining: true, attrs: { niveau: { default: 2 }, orde: { default: null } },
      parseDOM: [{ tag: 'h1, h2', getAttrs: d => ({ niveau: 2, ...orde(d) }) }, { tag: 'h3, h4, h5, h6', getAttrs: d => ({ niveau: 3, ...orde(d) }) }],
      toDOM: n => [`h${n.attrs.niveau as number}`, n.attrs.orde === null ? {} : { 'data-orde': n.attrs.orde as string }, 0],
    },
    punt: { group: 'blok', content: 'inline*', parseDOM: [{ tag: 'ol li', getAttrs: () => false }, { tag: 'li' }, { tag: 'p[data-vorm=punt]', priority: 70 }], toDOM: () => ['p', { 'data-vorm': 'punt' }, 0] },
    nummer: { group: 'blok', content: 'inline*', parseDOM: [{ tag: 'ol > li', priority: 70 }, { tag: 'p[data-vorm=nummer]', priority: 70 }], toDOM: () => ['p', { 'data-vorm': 'nummer' }, 0] },
    ...tabel,
    celtekst: { content: 'inline*', toDOM: () => ['div', { class: 'celtekst' }, 0] },
    text: { group: 'inline' },
    bron: {
      group: 'inline', inline: true, atom: true, marks: '', attrs: Object.fromEntries(Object.entries(LEEG).map(([k, v]) => [k, { default: v }])),
      parseDOM: [{ tag: 'span[data-bron]', getAttrs: d => leesBron(d.dataset.bron ?? null) as unknown as Attrs }], toDOM: n => ['span', { 'data-bron': JSON.stringify(n.attrs) }],
    },
  },
  marks: {
    doel: {
      attrs: { doel: {} }, inclusive: false,
      // Van buiten geplakte links vallen weg; alleen verwijzingen naar een artikel in deze wiki blijven.
      parseDOM: [{ tag: 'a', getAttrs: d => { const h = d.dataset.doel ?? new URLSearchParams((d.getAttribute('href') ?? '').split('?')[1]?.split('#')[0]).get('artikel'); return h && /^[a-z0-9-]{1,64}$/.test(h) && (d.dataset.doel || /\/wiki\?/.test(d.getAttribute('href') ?? '')) ? { doel: h } : false; } }],
      toDOM: m => ['a', { 'data-doel': m.attrs.doel as string }, 0],
    },
    vet: { parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: d => (d.style.fontWeight === 'normal' ? false : null) }, { style: 'font-weight=bold' }], toDOM: () => ['strong', 0] },
    cursief: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
  },
});
const { nodes: N, marks: M } = schema;
export const TEKSTBLOK = new Set([N.alinea, N.punt, N.nummer, N.celtekst]);

const merken = (d: Tekstdeel): Mark[] => [...(d.doel ? [M.doel.create({ doel: d.doel })] : []), ...(d.vet ? [M.vet.create()] : []), ...(d.cursief ? [M.cursief.create()] : [])];
export const tekstNodes = (t: string): Node[] => ontleed(t).filter(d => d.t).map(d => schema.text(d.t, merken(d)));
/** Een getelde zin draagt invulplekken; in de bewerker staat zij zoals een lezer haar ziet. */
const invoerVan = (z: Zin) => (z.reeks ? z.tekst : z.ruw);
const bronVan = (z: Zin) => N.bron.create({ plek: z.id, claims: z.claims, citaten: [], eigen: z.eigen, reeks: z.reeks });
const zinNodes = (l: Zin[]) => l.flatMap((z, i) => [...(i ? [schema.text(' ')] : []), ...tekstNodes(invoerVan(z)), bronVan(z)]);

function sectieNodes(s: Sectie): Node[] {
  const uit: Node[] = s.kop ? [N.kop.create({ niveau: s.niveau, orde: s.orde }, schema.text(s.kop))] : [];
  for (const b of blokken(s.zinnen)) {
    if (b.soort === 'alinea') uit.push(N.alinea.create(null, zinNodes(b.zinnen)));
    else if (b.soort === 'lijst') uit.push(...b.punten.map(p => N[b.genummerd ? 'nummer' : 'punt'].create(null, zinNodes(p))));
    else {
      const rijen = [...(b.kop ? [b.kop] : []), ...b.rijen], breed = Math.max(1, ...rijen.map(z => cellen(invoerVan(z)).length));
      uit.push(N.table.create(null, rijen.map(z => { const c = cellen(invoerVan(z)); return N.table_row.create(null, Array.from({ length: breed }, (_, i) => N[z === b.kop ? 'table_header' : 'table_cell'].create(null, N.celtekst.create(null, [...tekstNodes(c[i] ?? ''), ...(i === breed - 1 ? [bronVan(z)] : [])])))); })));
    }
  }
  return uit;
}
export const naarDoc = (secties: Sectie[]): Node => { const l = secties.flatMap(sectieNodes); return N.doc.create(null, l.length ? l : [N.alinea.create()]); };

/** Eén zin in het document: haar tekst, waar zij staat en het blokje dat haar afsluit. */
export interface Bewering { van: number; tot: number; tekst: string; vorm: Vorm; bron: { pos: number; attrs: Bron } | null; sectie: number }
const delen = (l: Node[]): Tekstdeel[] => l.map(n => { const doel = n.marks.find(m => m.type === M.doel)?.attrs.doel as string | undefined; return { t: n.text!, ...(doel ? { doel } : {}), ...(M.vet.isInSet(n.marks) ? { vet: true as const } : {}), ...(M.cursief.isInSet(n.marks) ? { cursief: true as const } : {}) }; });
const net = (t: string) => t.replace(/\s+/g, ' ').trim();

function uitBlok(blok: Node, pos: number, vorm: Vorm, sectie: number): Bewering[] {
  const uit: Bewering[] = [];
  let l: Node[] = [], van = -1;
  const klaar = (tot: number, bron: Bewering['bron']) => {
    let t = net(schrijf(delen(l)));
    // Een punt of haakje achter het blokje hoort bij de zin ervoor.
    const v = uit.at(-1), los = v && /^[^\p{L}\p{N}\s[*_]+(?=\s|$)/u.exec(t)?.[0];
    if (v && los) { v.tekst += los; t = t.slice(los.length).trim(); if (t) van += los.length; }
    if (t) uit.push({ van, tot, tekst: t, vorm: uit.length ? '' : vorm, bron, sectie });
    l = []; van = -1;
  };
  blok.forEach((n, o) => {
    const p = pos + 1 + o;
    if (n.type === N.bron) klaar(p + 1, { pos: p, attrs: n.attrs as unknown as Bron });
    else if (n.isText) { if (van < 0) { const wit = /^\s*/.exec(n.text!)![0].length; if (wit < n.text!.length) van = p + wit; } l.push(n); }
  });
  klaar(pos + 1 + blok.content.size, null);
  return uit;
}
/** Alle zinnen op volgorde, met per zin de sectie waar zij onder valt. */
export function beweringen(doc: Node): { zinnen: Bewering[]; secties: Omit<BladSectie, 'regels'>[] } {
  const zinnen: Bewering[] = [], secties: Omit<BladSectie, 'regels'>[] = [{ orde: '0', kop: '', niveau: 2 }];
  doc.forEach((b, pos) => {
    const s = secties.length - 1;
    if (b.type === N.kop) secties.push({ ...(b.attrs.orde === null ? {} : { orde: b.attrs.orde as string }), kop: net(b.textContent), niveau: b.attrs.niveau === 3 ? 3 : 2 });
    else if (b.type === N.table) b.forEach((rij, r) => {
      const van = pos + 1 + r, t: string[] = [];
      let bron: Bewering['bron'] = null, kop = rij.childCount > 0;
      rij.forEach((cel, c) => {
        if (cel.type !== N.table_header) kop = false;
        const inhoud: Node[] = [];
        cel.firstChild?.forEach((n, o) => { if (n.type === N.bron) bron ??= { pos: van + 1 + c + 2 + o, attrs: n.attrs as unknown as Bron }; else if (n.isText) inhoud.push(n); });
        t.push(net(schrijf(delen(inhoud))).replaceAll('|', '/'));
      });
      while (t.length > 1 && !t.at(-1)) t.pop();
      if (t.some(Boolean)) zinnen.push({ van, tot: van + rij.nodeSize, tekst: t.join(' | '), vorm: kop ? 'tabelkop' : 'tabelrij', bron, sectie: s });
    });
    else zinnen.push(...uitBlok(b, pos, b.type === N.punt ? 'punt' : b.type === N.nummer ? 'nummer' : 'alinea', s));
  });
  return { zinnen, secties };
}
/** Boven een tabel hoeft geen bron te staan: een kolomnaam beweert niets. */
export const heeftBron = (b: Bewering): boolean => b.vorm === 'tabelkop' || !!b.bron && (b.bron.attrs.eigen || !!b.bron.attrs.reeks || b.bron.attrs.claims.length + b.bron.attrs.citaten.length > 0);
export function regelVan(b: Bewering): BladRegel {
  const a = b.bron?.attrs ?? LEEG, leeg = !a.claims.length && !a.citaten.length;
  return { ...(a.plek ? { plek: a.plek } : {}), tekst: b.tekst, vorm: b.vorm, eigen: leeg && (a.eigen || (b.vorm === 'tabelkop' && !a.reeks)), claims: a.claims, citaten: a.citaten.map(({ werk, pagina, citaat }) => ({ werk, pagina, citaat })) };
}
export function naarSecties(doc: Node): BladSectie[] {
  const { zinnen, secties } = beweringen(doc), uit = secties.map(s => ({ ...s, regels: [] as BladRegel[] }));
  for (const z of zinnen) uit[z.sectie].regels.push(regelVan(z));
  return uit.filter((s, i) => i > 0 || s.regels.length);
}
/** Het document als artikel, om te vergelijken met wat er stond. Nieuwe zinnen krijgen een voorlopig nummer. */
export function alsArtikel(doc: Node, velden: Pick<Artikel, 'id' | 'titel' | 'beschrijving' | 'type' | 'categorieen' | 'andere_namen'>): Artikel {
  const gezien = new Set<string>();
  let nieuw = 0;
  const zin = (r: BladRegel): Zin => { const id = r.plek && !gezien.has(r.plek) ? r.plek : `nieuw-${nieuw++}`; gezien.add(id); return { id, hash: '', tekst: r.tekst, ruw: r.tekst, claims: [...r.claims, ...r.citaten.map(c => `${c.werk}/${c.pagina}/${c.citaat}`)], stand: 'mens', toelichting: '', door: '', van: '', op: '', reeks: '', telling: '', orde: '', vorm: r.vorm, eigen: r.eigen }; };
  return { ...velden, hash: '', op: '', secties: naarSecties(doc).map((s, i) => ({ kop: s.kop, orde: s.orde ?? `nieuw-${i}`, niveau: s.niveau, zinnen: s.regels.map(zin) })) };
}
