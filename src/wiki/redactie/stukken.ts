// Toetsen, plug-ins en opdrachten van de bewerker. Wat hier gebeurt, weet niets van React.
import { baseKeymap, chainCommands, setBlockType, toggleMark } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType, Node, NodeType } from 'prosemirror-model';
import { type Command, type EditorState, Plugin, PluginKey, TextSelection, type Transaction } from 'prosemirror-state';
import { addRowAfter, goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view';
import type { Regeluitslag } from '../../../shared/wiki.ts';
import { beweringen, type Bewering, type Bron, heeftBron, LEEG, regelVan, schema, TEKSTBLOK } from './schema.ts';

const { nodes: N, marks: M } = schema;

// ---- Zinnen
const bekend = new WeakMap<Node, Bewering[]>();
export const zinnenIn = (doc: Node): Bewering[] => { let l = bekend.get(doc); if (!l) bekend.set(doc, l = beweringen(doc).zinnen); return l; };
/** De zin waar de cursor in staat. */
export const zinBij = (s: EditorState): Bewering | undefined => { const p = s.selection.from; return zinnenIn(s.doc).find(z => p >= z.van && p <= z.tot); };
/** Twee keer dezelfde sleutel betekent: aan deze zin veranderde niets sinds de motor haar nakeek. */
export const sleutelVan = (z: Bewering): string => { const r = regelVan(z); return JSON.stringify([r.plek, r.tekst, r.eigen, r.claims, r.citaten]); };

/** De losse zin rond de cursor, als de schrijver er meer typte zonder bron. Een bron komt achter die zin, niet achter alles. */
export function losseZin(doc: Node, z: Bewering, cursor: number): { van: number; tot: number; tekst: string } {
  if (z.bron || z.vorm.startsWith('tabel') || cursor < z.van || cursor > z.tot) return z;
  const t = doc.textBetween(z.van, z.tot, '', ' '), einden = [...t.matchAll(/[.!?…]["'”’)\]]*(?=\s+["'“‘(]?[\p{Lu}\p{N}])/gu)].map(m => z.van + m.index + m[0].length), tot = einden.find(e => e >= cursor) ?? z.tot, van = einden.filter(e => e < tot).at(-1) ?? z.van;
  return { van, tot, tekst: t.slice(van - z.van, tot - z.van).trim() };
}
/** Waar het blokje van een zin zonder bron moet komen: achter het laatste woord. */
function eindVan(doc: Node, z: Bewering, cursor: number): number {
  if (z.vorm === 'tabelrij' || z.vorm === 'tabelkop') return z.tot - 3;
  const los = losseZin(doc, z, cursor); if (los.tot < z.tot) return los.tot;
  const t = doc.resolve(z.tot).nodeBefore;
  return t?.isText ? z.tot - /\s*$/.exec(t.text!)![0].length : z.tot;
}
export function zetBron(s: EditorState, z: Bewering, b: Partial<Bron>): Transaction {
  const attrs = { ...(z.bron?.attrs ?? LEEG), ...b };
  return z.bron ? s.tr.setNodeMarkup(z.bron.pos, null, attrs) : s.tr.insert(eindVan(s.doc, z, s.selection.from), N.bron.create(attrs));
}
export const haalWeg = (s: EditorState, z: Bewering): Transaction => s.tr.delete(z.van, z.tot);

// ---- Opdrachten
export const blok = (type: NodeType, attrs?: { niveau: number }): Command => setBlockType(type, attrs);
/** Enter midden in een zin: beide helften houden de bron, want beide helften beweren nog iets. */
const enter: Command = (s, doe) => {
  const { $from, $to } = s.selection, b = $from.parent;
  if (!TEKSTBLOK.has(b.type) || !$from.sameParent($to)) return false;
  if (b.type === N.celtekst) return goToNextCell(1)(s, doe) || true;
  if (b.type !== N.alinea && !b.content.size) return setBlockType(N.alinea)(s, doe);
  if (!doe) return true;
  const tr = s.tr.deleteSelection(), z = zinnenIn(tr.doc).find(x => x.bron && tr.selection.from > x.van && tr.selection.from < x.tot);
  let pos = tr.selection.from;
  if (z) {
    const na = tr.doc.textBetween(pos, z.bron!.pos, '', '');
    if (/[\p{L}\p{N}]/u.test(na)) { const voor = N.bron.create({ ...z.bron!.attrs, plek: null }); if (/[\p{L}\p{N}]/u.test(tr.doc.textBetween(z.van, pos, '', ''))) { tr.insert(pos, voor); pos += 1; } } else pos = z.tot;
  }
  tr.split(pos, 1, [{ type: b.type }]);
  doe(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2))).scrollIntoView());
  return true;
};
/** Backspace aan het begin maakt van een punt of kop eerst weer gewone tekst. */
const terugNaarTekst: Command = (s, doe) => { const { $from, empty } = s.selection; return empty && $from.parentOffset === 0 && ([N.punt, N.nummer, N.kop] as NodeType[]).includes($from.parent.type) ? setBlockType(N.alinea)(s, doe) : false; };
/** Verplaatst het blok met de cursor, of alle gekozen blokken, één plek. */
export const schuif = (kant: -1 | 1): Command => (s, doe) => {
  const i = s.selection.$from.index(0), j = s.selection.$to.indexAfter(0) - 1, k = kant < 0 ? i - 1 : j + 1;
  if (k < 0 || k >= s.doc.childCount || j < i) return false;
  if (doe) {
    const buur = s.doc.child(k);
    let begin = 0; for (let x = 0; x < i; x++) begin += s.doc.child(x).nodeSize;
    let eind = begin; for (let x = i; x <= j; x++) eind += s.doc.child(x).nodeSize;
    doe((kant < 0 ? s.tr.insert(eind, buur).delete(begin - buur.nodeSize, begin) : s.tr.delete(eind, eind + buur.nodeSize).insert(begin, buur)).scrollIntoView());
  }
  return true;
};
export const tabel: Command = (s, doe) => {
  const { $from } = s.selection;
  if (isInTable(s)) return false;
  if (doe) {
    const cel = (t: NodeType) => t.create(null, N.celtekst.create()), t = N.table.create(null, [N.table_header, N.table_cell, N.table_cell].map(c => N.table_row.create(null, [cel(c), cel(c), cel(c)])));
    const leeg = $from.depth === 1 && !$from.parent.content.size, pos = leeg ? $from.before(1) : $from.depth ? $from.after(1) : s.selection.to, tr = leeg ? s.tr.replaceWith(pos, $from.after(1), t) : s.tr.insert(pos, t);
    doe(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 4))).scrollIntoView());
  }
  return true;
};
const tabTabel: Command = (s, doe, v) => {
  if (!isInTable(s)) return false;
  if (goToNextCell(1)(s, doe)) return true;
  addRowAfter(s, doe); if (v) goToNextCell(1)(v.state, doe); return true;
};
export const isBlok = (s: EditorState, t: NodeType, attrs?: { niveau: number }) => { const p = s.selection.$from.parent; return p.type === t && (!attrs || p.attrs.niveau === attrs.niveau); };
export const heeftMerk = (s: EditorState, m: MarkType) => { const { from, to, empty, $from } = s.selection; return empty ? !!m.isInSet(s.storedMarks ?? $from.marks()) : s.doc.rangeHasMark(from, to, m); };
/** De verwijzing waar de cursor in staat: haar begin, eind en doel. */
export function verwijzingBij(s: EditorState): { van: number; tot: number; doel: string } | null {
  const { $from } = s.selection, p = $from.parent;
  let uit: { van: number; tot: number; doel: string } | null = null;
  p.forEach((n, o) => { const m = M.doel.isInSet(n.marks), van = $from.start() + o, tot = van + n.nodeSize; if (m && van <= s.selection.from && tot >= s.selection.to) uit = { van, tot, doel: m.attrs.doel as string }; });
  return uit;
}

// ---- Wat de motor en de cursor over een zin zeggen, in kleur
export const NAKIJK = new PluginKey<ReadonlyMap<string, Regeluitslag>>('nakijken');
const nakijken = new Plugin<ReadonlyMap<string, Regeluitslag>>({
  key: NAKIJK,
  state: { init: () => new Map(), apply: (tr, v) => (tr.getMeta(NAKIJK) as ReadonlyMap<string, Regeluitslag> | undefined) ?? v },
  props: {
    decorations(s) {
      const uit = NAKIJK.getState(s)!, hier = zinBij(s), d: Decoration[] = [];
      for (const z of zinnenIn(s.doc)) {
        const u = uit.get(sleutelVan(z)), klas = [!heeftBron(z) ? 'mist' : u && !u.ok ? 'stuk' : u && u.soort !== 'zelfde' ? 'anders' : '', z === hier && 'hier'].filter(Boolean).join(' ');
        if (klas) d.push(z.vorm.startsWith('tabel') ? Decoration.node(z.van, z.tot, { class: `zin ${klas}` }) : Decoration.inline(z.van, z.tot, { class: `zin ${klas}` }));
      }
      const e = s.doc.firstChild!;
      if (s.doc.childCount === 1 && e.type === N.alinea && !e.content.size) d.push(Decoration.node(0, e.nodeSize, { class: 'leeg-blok' }));
      return DecorationSet.create(s.doc, d);
    },
  },
});
/** Een blokje waarvan de tekst weg is, gaat mee weg. Een tabel onderaan houdt altijd een regel tekst onder zich. */
const opruimen = new Plugin({
  appendTransaction(trs, _, s) {
    if (!trs.some(t => t.docChanged)) return null;
    const tr = s.tr, weg: number[] = [];
    s.doc.descendants((n, pos, ouder) => {
      if (!n.isTextblock || ouder?.type === N.table_cell || ouder?.type === N.table_header) return true;
      let tekst = false;
      n.forEach((k, o) => { if (k.type === N.bron) { if (!tekst) weg.push(pos + 1 + o); tekst = false; } else if (/[\p{L}\p{N}]/u.test(k.textContent)) tekst = true; });
      return false;
    });
    for (const p of weg.reverse()) tr.delete(p, p + 1);
    if (tr.doc.lastChild?.type === N.table) tr.insert(tr.doc.content.size, N.alinea.create());
    return tr.docChanged ? tr : null;
  },
});

// ---- Voorstellen tijdens het typen: [[ voor een verwijzing, / voor een blok
export interface Suggestie { soort: 'doel' | 'menu'; van: number; tot: number; vraag: string }
export const SUGGESTIE = new PluginKey<{ nu: Suggestie | null; dicht: number | null }>('suggestie');
function zoekSuggestie(s: EditorState): Suggestie | null {
  const { $from, empty } = s.selection;
  if (!empty || !TEKSTBLOK.has($from.parent.type)) return null;
  const voor = $from.parent.textBetween(0, $from.parentOffset, '', '￼'), l = /\[\[([^[\]￼]{0,60})$/.exec(voor), m = $from.parent.type === N.alinea && $from.depth === 1 && /^\/([\p{L}]{0,20})$/u.exec(voor), hit = l ?? (m || null);
  return hit ? { soort: l ? 'doel' : 'menu', van: $from.pos - hit[0].length, tot: $from.pos, vraag: hit[1] } : null;
}
export const suggesties = (toets: (e: KeyboardEvent) => boolean) => new Plugin<{ nu: Suggestie | null; dicht: number | null }>({
  key: SUGGESTIE,
  state: { init: () => ({ nu: null, dicht: null }), apply: (tr, v, _, s) => { const n = zoekSuggestie(s), dicht = !n ? null : tr.getMeta(SUGGESTIE) === 'dicht' ? n.van : v.dicht; return { nu: n && dicht !== n.van ? n : null, dicht }; } },
  props: { handleKeyDown: (v, e) => !!SUGGESTIE.getState(v.state)?.nu && toets(e) },
});

const merkRegel = (re: RegExp, m: MarkType) => new InputRule(re, (s, x, van, tot) => { const begin = van + x[1].length; return s.tr.replaceWith(begin, tot, schema.text(x[2], [...s.doc.resolve(begin).marks(), m.create()])).removeStoredMark(m); });
/** `doel` zoekt het artikel bij een naam, voor wie [[naam]] helemaal uittypt. */
export const plugins = (o: { toets: (e: KeyboardEvent) => boolean; doel: (naam: string) => string; verwijs: () => void; bron: () => void; klaar: () => void }): Plugin[] => {
  const roep = (f: () => void): Command => (_, doe) => { if (doe) f(); return true; };
  return [
    suggesties(o.toets), nakijken, opruimen, history(), dropCursor({ class: 'valplek', width: 2 }), gapCursor(), tableEditing(),
    inputRules({ rules: [new InputRule(/\[\[([^[\]￼]{1,60})\]\]$/, (s, x, van, tot) => { const d = o.doel(x[1].trim()); return d ? s.tr.replaceWith(van, tot, schema.text(x[1].trim(), [M.doel.create({ doel: d })])).removeStoredMark(M.doel) : null; }), textblockTypeInputRule(/^\s*[-*•]\s$/, N.punt), textblockTypeInputRule(/^\s*1[.)]\s$/, N.nummer), textblockTypeInputRule(/^(##|#)\s$/, N.kop, { niveau: 2 }), textblockTypeInputRule(/^###\s$/, N.kop, { niveau: 3 }), merkRegel(/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, M.vet), merkRegel(/(^|[^\p{L}\p{N}_])_([^_\s](?:[^_]*[^_\s])?)_$/u, M.cursief)] }),
    keymap({
      'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': toggleMark(M.vet), 'Mod-i': toggleMark(M.cursief), 'Mod-k': roep(o.verwijs), 'Mod-Alt-f': roep(o.bron), 'Mod-Enter': roep(o.klaar), 'Mod-s': roep(() => {}),
      'Mod-Alt-0': blok(N.alinea), 'Mod-Alt-2': blok(N.kop, { niveau: 2 }), 'Mod-Alt-3': blok(N.kop, { niveau: 3 }), 'Mod-Shift-8': blok(N.punt), 'Mod-Shift-7': blok(N.nummer),
      'Alt-ArrowUp': schuif(-1), 'Alt-ArrowDown': schuif(1), Enter: enter, 'Shift-Enter': enter, Backspace: terugNaarTekst, Tab: tabTabel, 'Shift-Tab': chainCommands(goToNextCell(-1)),
    }),
    keymap(baseKeymap),
  ];
};

/** Het blokje achter een zin: een knop met de naam van de bron. */
export class BronKnop implements NodeView {
  dom: HTMLElement; readonly #naam: (b: Bron) => { tekst: string; klas: '' | 'deels' | 'eigen'; uitleg: string };
  constructor(node: Node, view: EditorView, pos: () => number | undefined, naam: BronKnop['naam'], open: () => void) {
    this.#naam = naam; this.dom = document.createElement('span'); this.dom.contentEditable = 'false';
    this.dom.addEventListener('mousedown', e => { e.preventDefault(); const p = pos(); if (p === undefined) return; view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(p), -1))); view.focus(); open(); });
    this.#teken(node);
  }
  get naam() { return this.#naam; }
  /** Raakt alleen de eigen klassen aan: de kleuren van de zin zet de bewerker op hetzelfde element. */
  #teken(n: Node) { const { tekst, klas, uitleg } = this.#naam(n.attrs as unknown as Bron); this.dom.classList.add('wiki-noot', 'bronknop'); for (const k of ['deels', 'eigen']) this.dom.classList.toggle(k, k === klas); this.dom.textContent = tekst; this.dom.title = uitleg; }
  update(n: Node): boolean { if (n.type !== N.bron) return false; this.#teken(n); return true; }
  ignoreMutation(): boolean { return true; }
}
