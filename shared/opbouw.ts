// De opbouw van een rapport uit zijn DocLang: welke hoofdstukken, en op welke pagina ze beginnen. Docling geeft elke kop hetzelfde
// niveau; het echte niveau volgt uit de nummering ("3", "3.2") en uit vaste namen als "Conclusions".
export interface Hoofdstuk { /** 1 = hoofdstuk, 2 = paragraaf */ n: 1 | 2; t: string; p: number }

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const VAST = /^(?:abstract|summary|executive summary|management ?(?:samenvatting|summary)|samenvatting|inleiding|introduction|achtergrond|background|methode[n]?|method(?:s|ology)?|materials and methods|aanpak|approach|results?|resultaten|results and discussion|discussi(?:e|on)|conclusi(?:es?|ons?)|conclusi(?:es|ons) (?:en|and) (?:aanbevelingen|recommendations)|aanbevelingen|recommendations|references|referenties|literatuur|bibliography|nomenclature|acknowledge?ments?|dankwoord|(?:bijlage|appendix|annex)\b.*)$/i;
const RUIS = /^(?:contents?|inhoud(?:sopgave)?|table of contents|list of (?:figures|tables)|figuren|tabellen|figure\b.*|table\b.*|tabel\b.*|figuur\b.*|page|pagina)$|\.{4,}|^\W*$|^\d+$/i;

/** Een hoofdstuk of paragraaf met zijn plek: de hoeveelste kop van het bestand, en hoe diep hij in de nummering staat. */
export interface Sectie extends Hoofdstuk { i: number; diep: number }
export const leesOpbouw = (xml: string): Hoofdstuk[] => leesSecties(xml).secties.map(({ n, t, p }) => ({ n, t, p }));
export function leesSecties(xml: string): { secties: Sectie[]; /** Alle koppen in het bestand, ook die geen sectie zijn. */ koppen: number } {
  const alle: { t: string; p: number; i: number }[] = [];
  let p = 1, koppen = 0;
  for (const m of xml.matchAll(/<page_break\s*\/>|<heading\b[^>]*>([\s\S]*?)<\/heading>/g)) {
    if (m[1] === undefined) { p++; continue; }
    const i = koppen++;
    const t = m[1].replace(/<(location|layer|thread|label)\b[\s\S]*?(?:\/>|<\/\1>)/g, '').replace(/<[^>]+>/g, '').replace(/&\w+;/g, e => ENT[e] ?? ' ').replace(/\s+/g, ' ').trim();
    alle.push({ t, p, i });
  }
  return { secties: sectiesUit(alle), koppen };
}
/** De secties uit alle koppen van een document, in volgorde. `i` is de hoeveelste kop het is. */
export function sectiesUit(koppen: readonly { t: string; p: number; i: number }[]): Sectie[] {
  const ruw = koppen.filter(({ t }) => t.length >= 3 && t.length <= 160 && !RUIS.test(t));
  // Een kop die op vier of meer pagina's terugkomt is een kopregel. Een pagina met tien genummerde koppen is de inhoudsopgave.
  const vaak = new Map<string, Set<number>>(), perPagina = new Map<number, number>(), nr = (t: string) => /^(\d{1,2})((?:\.\d{1,2})*)\.?\s+\S/.exec(t);
  for (const k of ruw) { vaak.set(k.t, (vaak.get(k.t) ?? new Set()).add(k.p)); if (nr(k.t)) perPagina.set(k.p, (perPagina.get(k.p) ?? 0) + 1); }
  const over = ruw.filter(k => vaak.get(k.t)!.size < 4 && !((perPagina.get(k.p) ?? 0) >= 10 && nr(k.t)));
  const genummerd = over.filter(k => { const m = nr(k.t); return m && !m[2]; }).length >= 3, uit: Sectie[] = [], gezien = new Set<string>();
  let laatste = 0;
  for (const k of over) {
    const m = nr(k.t), sleutel = k.t.toLowerCase();
    if (gezien.has(sleutel)) continue;
    let n: 1 | 2 | 0 = 0;
    if (m) { const h = Number(m[1]); n = m[2] ? 2 : 1; if (n === 1) { if (h < laatste || h > laatste + 3 || h === 0) n = 2; else laatste = h; } }
    else if (/^(?:bijlage|appendix|annex)\b\s*[A-Z0-9]+\.\d/i.test(k.t)) n = 2;
    // In een genummerd rapport is "Results" zonder nummer een tussenkop; een samenvatting, literatuurlijst of bijlage staat wel op zichzelf.
    else if (VAST.test(k.t)) n = !genummerd || /^(?:abstract|summary|executive|management|samenvatting|references|referenties|literatuur|bibliography|bijlage|appendix|annex)/i.test(k.t) ? 1 : 2;
    else if (!genummerd) n = k.t === k.t.toUpperCase() && k.t.length > 6 ? 1 : 2;
    if (n) { gezien.add(sleutel); uit.push({ n, t: k.t, p: k.p, i: k.i, diep: n === 1 ? 1 : Math.max(2, m?.[2] ? m[2].split('.').length : 2) }); }
  }
  // Een kort artikel zonder nummers: de koppen zelf zijn dan de hoofdstukken.
  if (uit.filter(k => k.n === 1).length < 3 && uit.length >= 3) for (const k of uit) { k.n = 1; k.diep = 1; }
  return uit.slice(0, 160);
}
/** Het onderdeel waar een pagina in valt; `undefined` voor het voorwerk. */
export const deelVan = (delen: readonly Hoofdstuk[], pagina: number): Hoofdstuk | undefined => delen.findLast(d => d.p <= pagina);
