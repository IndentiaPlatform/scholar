// Leest een DocLang-bestand (0.7, zoals Docling het schrijft) in als pagina's met blokken.
// Elk blok heeft een plek: vier getallen op een raster van 512, dus los van de afmetingen van de pagina.

export interface Kader { links: number; boven: number; rechts: number; onder: number }
export interface Cel { tekst: string; kop: boolean; breed: number; hoog: number }
export interface Blok {
  id: string; pagina: number; soort: string; tekst: string; kader?: Kader; niveau?: number; url?: string;
  /** Kop- of voetregel van de pagina: staat op papier, hoort niet bij de lopende tekst. */
  rand?: boolean;
  items?: { merk: string; tekst: string; kader?: Kader }[]; genummerd?: boolean;
  rijen?: Cel[][]; bijschrift?: string;
  /** Tekst die Docling binnen een afbeelding las. */
  binnen?: string[];
}
export interface Pagina { nr: number; blokken: Blok[]; /** De Markdown van de pagina, letterlijk uit het bestand. */ bron?: string }

/** Wat we van een DOM nodig hebben; zo werkt de lezer in de browser en in de test. */
interface Knoop { nodeType: number; nodeName: string; nodeValue: string | null; childNodes: ArrayLike<Knoop>; getAttribute?(n: string): string | null }
const kinderen = (k: Knoop) => Array.from(k.childNodes);
const isTekst = (k: Knoop) => k.nodeType === 3 || k.nodeType === 4;
const schoon = (t: string) => t.replace(/\s+/g, ' ').trim();
const alles = (k: Knoop): string => isTekst(k) ? k.nodeValue ?? '' : kinderen(k).map(alles).join(' ');
const VAKTAAL = new Set(['location', 'layer', 'thread', 'caption', 'href', 'marker', 'ldiv', 'label', 'custom']);
/** De tekst van een element zelf, zonder plek, bijschrift en andere gegevens erover. */
const eigen = (k: Knoop) => schoon(kinderen(k).filter(c => isTekst(c) || !VAKTAAL.has(c.nodeName)).map(alles).join(''));
const kaderUit = (w: number[]): Kader | undefined => w.length >= 4 && w[2]! > w[0]! && w[3]! > w[1]! ? { links: w[0]!, boven: w[1]!, rechts: w[2]!, onder: w[3]! } : undefined;
const kaderVan = (k: Knoop) => kaderUit(kinderen(k).filter(c => c.nodeName === 'location').slice(0, 4).map(c => Number(c.getAttribute!('value'))));
const samen = (ks: (Kader | undefined)[]): Kader | undefined => { const k = ks.filter(x => !!x); return k.length ? { links: Math.min(...k.map(x => x.links)), boven: Math.min(...k.map(x => x.boven)), rechts: Math.max(...k.map(x => x.rechts)), onder: Math.max(...k.map(x => x.onder)) } : undefined; };

/** Tabellen staan er in OTSL: een teken per cel, en `lcel`/`ucel`/`xcel` voor een cel die doorloopt van links, boven of beide. */
function tabel(k: Knoop): Cel[][] {
  const rijen: (Cel | null)[][] = [];
  let rij: (Cel | null)[] = [], nu: Cel | undefined, nieuw = true;
  for (const c of kinderen(k)) {
    if (isTekst(c)) { if (nu) nu.tekst = schoon(`${nu.tekst} ${c.nodeValue ?? ''}`); continue; }
    switch (c.nodeName) {
      case 'nl': rijen.push(rij); rij = []; nu = undefined; break;
      case 'fcel': case 'ecel': case 'ched': case 'rhed': case 'srow': case 'corn': nu = { tekst: '', kop: c.nodeName !== 'fcel' && c.nodeName !== 'ecel', breed: 1, hoog: 1 }; rij.push(nu); break;
      case 'lcel': { const l = rij.at(-1); if (l && nieuw) l.breed++; rij.push(l ?? null); nu = undefined; break; }
      case 'ucel': case 'xcel': { const b = rijen.at(-1)?.[rij.length] ?? null; if (b && c.nodeName === 'ucel') b.hoog++; rij.push(b); nu = undefined; break; }
      default: if (nu && !VAKTAAL.has(c.nodeName)) nu.tekst = schoon(`${nu.tekst} ${alles(c)}`);
    }
  }
  if (rij.length) rijen.push(rij);
  const gezien = new Set<Cel>();
  return rijen.map(r => r.filter((c): c is Cel => !!c && !gezien.has(c) && !!gezien.add(c)));
}

function blokVan(k: Knoop, pagina: number, id: string): Blok {
  const kind = kinderen(k), een = (n: string) => kind.find(c => c.nodeName === n);
  const b: Blok = { id, pagina, soort: k.nodeName, tekst: eigen(k), ...(kaderVan(k) ? { kader: kaderVan(k) } : {}) };
  const url = een('href')?.getAttribute!('uri'), bij = een('caption');
  if (url && /^https?:\/\//i.test(url)) b.url = url;
  if (bij) b.bijschrift = eigen(bij);
  if (een('layer')?.getAttribute!('value') === 'furniture' || k.nodeName === 'page_header' || k.nodeName === 'page_footer') b.rand = true;
  if (k.nodeName === 'heading') b.niveau = Number(k.getAttribute!('level')) || 1;
  if (k.nodeName === 'table' || k.nodeName === 'index') { b.rijen = tabel(k); b.tekst = b.rijen.map(r => r.map(c => c.tekst).join(' ')).join(' '); }
  if (k.nodeName === 'picture') { b.binnen = kind.filter(c => !isTekst(c) && !VAKTAAL.has(c.nodeName)).map(eigen).filter(Boolean); b.tekst = b.bijschrift ?? ''; }
  if (k.nodeName === 'list') {
    b.genummerd = k.getAttribute!('class') === 'ordered'; b.items = [];
    let plek: number[] = [], nu: NonNullable<Blok['items']>[number] | undefined;
    for (const c of kind) {
      if (c.nodeName === 'ldiv') { nu = { merk: schoon(alles(c)), tekst: '' }; plek = []; b.items.push(nu); }
      else if (c.nodeName === 'location') { plek.push(Number(c.getAttribute!('value'))); if (nu && plek.length === 4) nu.kader = kaderUit(plek); }
      else if (nu && (isTekst(c) || !VAKTAAL.has(c.nodeName))) nu.tekst = schoon(`${nu.tekst} ${alles(c)}`);
    }
    b.kader = samen(b.items.map(x => x.kader)); b.tekst = b.items.map(x => x.tekst).join(' ');
  }
  return b;
}

/** Op zo'n woord eindigt geen alinea. */
const VERVOLG = /\b(?:a|an|the|of|in|on|at|to|by|for|and|or|with|from|as|is|are|was|were|that|which|de|het|een|van|op|aan|te|door|voor|en|of|met|bij|uit|dat|die|zijn|wordt|werd)$/i;
/** Hoort dit stuk bij de alinea ervoor? Docling zegt dat ook van losse regels op een omslag, dus de zin moet ook echt doorlopen. */
const looptDoor = (a: string, b: string) => !!b && (/^\p{Ll}/u.test(b) ? !/[.!?:;]$/.test(a) : VERVOLG.test(a));

export function leesDocLang(xml: string, lees: (xml: string) => { documentElement: unknown } = x => new DOMParser().parseFromString(x, 'application/xml')): Pagina[] {
  const wortel = lees(xml).documentElement as Knoop | null;
  if (wortel?.nodeName !== 'doclang') throw new Error('Dit is geen DocLang-bestand.');
  const paginas: Pagina[] = [{ nr: 1, blokken: [] }];
  let draden = new Map<string, Blok>(); // alinea's die op dezelfde bladzijde in een volgende kolom doorlopen
  const zet = (k: Knoop) => {
    const p = paginas.at(-1)!, b = blokVan(k, p.nr, `p${p.nr}-${p.blokken.length + 1}`), draad = b.soort === 'text' && !b.rand ? kinderen(k).find(c => c.nodeName === 'thread')?.getAttribute!('thread_id') : null, eerder = draad ? draden.get(draad) : undefined;
    if (eerder && looptDoor(eerder.tekst, b.tekst)) { eerder.tekst += `${/\p{L}-$/u.test(eerder.tekst) ? '' : ' '}${b.tekst}`; return; }
    if (draad) draden.set(draad, b);
    p.blokken.push(b);
  };
  for (const k of kinderen(wortel)) {
    if (isTekst(k) || k.nodeType !== 1 || k.nodeName === 'head') continue;
    if (k.nodeName === 'page_break') { paginas.push({ nr: paginas.length + 1, blokken: [] }); draden = new Map(); continue; }
    // Een groep is een tabel met zijn voetnoten: elk deel is een eigen blok.
    if (k.nodeName === 'group') kinderen(k).filter(c => c.nodeType === 1 && !VAKTAAL.has(c.nodeName)).forEach(zet); else zet(k);
  }
  return paginas;
}
/** De Markdown per pagina; pipeline/document.py zet voor elke pagina een regel met het nummer. */
export const leesMarkdown = (md: string): string[] => md.split(/^<!-- (?:pagina|deel) \d+ -->$/m).slice(1).map(t => t.trim());

/** Opmaaktekens weg; de tekst van een link blijft staan. */
const platteRegel = (t: string) => t.replace(/<[a-z/][^>]*>/gi, ' ').replace(/!?\[([^\]]*)\]\([^)\s]*(?: "[^"]*")?\)/g, '$1').replace(/(\*\*|__)(?=\S)(.*?\S)\1/g, '$2').replace(/(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]*?[^\s*])\*(?![\p{L}\p{N}*])/gu, '$1').replace(/`([^`]+)`/g, '$1').replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, '$1').replace(/\s+/g, ' ').trim();
const cellen = (r: string) => r.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(c => platteRegel(c));
/** Een document zonder DocLang: de Markdown zelf, in dezelfde blokken. Alleen wat Docling en vergelijkbare omzetters schrijven. */
export function leesMarkdownBlokken(md: string): Pagina[] {
  return leesMarkdown(md).map((t, i) => {
    const nr = i + 1, blokken: Blok[] = [], regels = t.split('\n');
    const zet = (b: Omit<Blok, 'id' | 'pagina'>) => { blokken.push({ id: `m${nr}-${blokken.length + 1}`, pagina: nr, ...b }); };
    for (let r = 0; r < regels.length;) {
      const s = regels[r]!, neem = (hoort: (x: string) => boolean): string[] => { const uit: string[] = []; while (r < regels.length && hoort(regels[r]!)) uit.push(regels[r++]!); return uit; };
      const hek = /^\s*(```|~~~)/.exec(s)?.[1], kop = /^(#{1,6})\s+(.+?)\s*#*$/.exec(s), beeld = /^\s*!\[([^\]]*)\]\([^)]*\)\s*$/.exec(s), merk = /^(\s*)([-*+]|\d{1,3}[.)])\s+/;
      if (/^\s*<!-- image -->\s*$/.test(s)) { r++; zet({ soort: 'picture', tekst: '' }); }
      else if (!s.trim() || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(s) || /^\s*<!--.*-->\s*$/.test(s)) r++;
      else if (/^\s*\$\$/.test(s)) { const l = [regels[r++]!.trim().slice(2)]; while (!l.at(-1)!.endsWith('$$') && r < regels.length) l.push(regels[r++]!.trim()); zet({ soort: 'formula', tekst: l.join('\n').replace(/\$\$$/, '').trim() }); }
      else if (hek) { r++; const l = neem(x => !x.trim().startsWith(hek)); r++; zet({ soort: 'code', tekst: l.join('\n') }); }
      else if (kop) { r++; zet({ soort: 'heading', niveau: kop[1]!.length, tekst: platteRegel(kop[2]!) }); }
      else if (beeld) { r++; zet({ soort: 'picture', tekst: '', ...(beeld[1] ? { bijschrift: platteRegel(beeld[1]) } : {}) }); }
      else if (/^\s*\|.*\|\s*$/.test(s)) {
        const l = neem(x => /^\s*\|.*\|\s*$/.test(x)), streep = l.findIndex(x => /^[\s|:-]+$/.test(x) && x.includes('-'));
        zet({ soort: 'table', tekst: '', rijen: l.flatMap((x, n) => (n === streep ? [] : [cellen(x).map(c => ({ tekst: c, kop: n < streep, breed: 1, hoog: 1 }))])) });
      } else if (merk.test(s)) {
        const items: { merk: string; tekst: string }[] = [], ruw = neem(x => !!x.trim() && !/^#{1,6}\s/.test(x));
        for (const x of ruw) { const m = merk.exec(x); if (m) items.push({ merk: /\d/.test(m[2]!) ? m[2]! : '', tekst: x.slice(m[0].length) }); else items.at(-1)!.tekst += ` ${x.trim()}`; }
        zet({ soort: 'list', tekst: '', genummerd: items.every(x => x.merk), items: items.map(x => ({ ...x, tekst: platteRegel(x.tekst) })) });
      } else { const tekst = platteRegel(neem(x => !!x.trim() && !/^(#{1,6}\s|\s*(```|~~~|\$\$|<!--|\|.*\|\s*$|!\[[^\]]*\]\([^)]*\)\s*$))/.test(x)).map(x => x.replace(/^\s*>\s?/, '')).join(' ')); if (tekst) zet({ soort: 'text', tekst }); }
    }
    return { nr, blokken, bron: t };
  });
}

/** De kop- en voetregels die al eerder in het document stonden, en losse paginanummers. In doorlopende tekst hoeven die er niet steeds tussen; de eerste keer blijft staan. */
export function herhaald(paginas: readonly Pagina[]): Set<string> {
  const gezien = new Set<string>(), weg = new Set<string>(), alle = paginas.flatMap(p => p.blokken);
  // Een onleesbare "formule" op steeds dezelfde plek is een voetregel in een eigen lettertype.
  const plekVan = (b: Blok) => b.soort === 'formula' && !b.tekst && b.kader ? `${Math.round(b.kader.links / 12)} ${Math.round(b.kader.boven / 4)}` : '', keer = new Map<string, number>();
  for (const b of alle) keer.set(plekVan(b), (keer.get(plekVan(b)) ?? 0) + 1);
  for (const b of alle) {
    if (plekVan(b) && keer.get(plekVan(b))! > 3) weg.add(b.id);
    if (!b.rand) continue;
    const t = [b.tekst, ...(b.binnen ?? [])].join(' ').toLowerCase(), k = t.replace(/[^\p{L}]+/gu, '') || t.trim();
    if (gezien.has(k) || /^\W*\d{1,4}(\s*\/\s*\d{1,4})?\W*$/.test(t)) weg.add(b.id); else gezien.add(k);
  }
  return weg;
}

const kaal = (t: string) => t.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
/**
 * Het blok waarin een citaat staat. Docling en de tekstlaag van de PDF splitsen woorden soms anders, dus we vergelijken alleen
 * letters en cijfers. Staat het begin er niet letterlijk, dan telt een stuk uit het midden, en anders het blok met de meeste woorden.
 */
export function zoekBlok(p: Pagina | undefined, citaat: string): Blok | undefined {
  const doel = kaal(citaat);
  if (!p || doel.length < 4) return undefined;
  const met = p.blokken.map(b => ({ b, t: kaal([b.tekst, b.bijschrift ?? '', ...(b.binnen ?? [])].join(' ')) })).filter(x => x.t);
  for (const n of [60, 30, 18]) { const s = doel.slice(0, n), x = met.find(y => y.t.includes(s) && !y.b.rand) ?? met.find(y => y.t.includes(s)); if (x) return x.b; }
  // Loopt de zin door in het volgende blok, dan bevat het eerste blok alleen het begin.
  const eind = met.find(y => [...Array(4).keys()].some(i => { const s = doel.slice(0, 24 - i * 4); return s.length >= 12 && y.t.endsWith(s); }));
  if (eind) return eind.b;
  // Een citaat van een titelblad begint soms met een ander vakje: kijk ook of een stuk uit het midden ergens letterlijk staat.
  for (let i = 15; i + 24 <= doel.length; i += 15) { const s = doel.slice(i, i + 24), x = met.find(y => y.t.includes(s)); if (x) return x.b; }
  const woorden = [...new Set(citaat.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].map(kaal).filter(Boolean);
  if (woorden.length < 4) return undefined;
  const beste = met.map(x => ({ b: x.b, n: woorden.filter(w => x.t.includes(w)).length / woorden.length })).sort((a, b) => b.n - a.n)[0];
  return beste && beste.n >= 0.6 ? beste.b : undefined;
}
