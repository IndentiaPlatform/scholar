// Woorden normaliseren voor zoeken: kleine letters, geen accenten, en een lichte stam voor Nederlands en Engels.
import type { Begrip, Stuk } from '../shared/types.ts';

export const plat = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STOP = new Set(('de het een van en in is dat op te voor met zijn niet aan er om ook als bij door wordt worden naar deze dit die of tot uit over was werd kan kunnen hebben heeft ' +
  'the of and to a an for that are on as by this be from at which were has have it its with can will we our their these').split(' '));
export const isStop = (w: string) => STOP.has(w);

/** Lichte stam: alleen meervoud en verbuiging. Liever twee stammen te veel dan twee begrippen op één hoop. */
export function stam(w: string): string {
  if (w.length < 5 || /\d/.test(w)) return w;
  if (/ies$/.test(w) && w.length > 5) return `${w.slice(0, -3)}y`;
  if (/(ss|us|is)$/.test(w)) return w;
  if (/[^e]en$/.test(w)) { const r = w.slice(0, -2); return ontdubbel(r); }
  if (/(sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1).replace(/'$/, '');
  if (/[^aeiou]e$/.test(w) && w.length > 5) return ontdubbel(w.slice(0, -1));
  return w;
}
const ontdubbel = (r: string) => (/([bdfgklmnprt])\1$/.test(r) ? r.slice(0, -1) : r);

const WOORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
/** De losse woorden, nog zonder stam: zo staan ze ook in dataset/woordindex.json.gz. */
export function woorden(s: string): string[] {
  const uit: string[] = [];
  for (const m of plat(s).matchAll(WOORD)) {
    const w = m[0].replace(/['’-]+$/, '');
    if (w.length < 2 || STOP.has(w)) continue;
    uit.push(w);
    if (w.includes('-')) for (const d of w.split('-')) if (d.length > 2 && !STOP.has(d)) uit.push(d);
  }
  return uit;
}
export const tokens = (s: string): string[] => woorden(s).map(stam);

/** Welke vaste begrippen in een tekst staan. */
export function begrippenIn(l: readonly Pick<Begrip, 'id' | 'nl' | 'en' | 'ook'>[], t: string): string[] {
  const s = ` ${tokens(t).join(' ')} `;
  return l.filter(b => [b.nl, b.en, ...b.ook].some(x => { const k = tokens(x).join(' '); return k.length > 2 && s.includes(` ${k} `); })).map(b => b.id).slice(0, 8);
}

/** Knipt tekst in stukken met en zonder treffer, zodat de browser markeert zonder HTML van de server te plaatsen. */
export function markeer(s: string, stammen: ReadonlySet<string>): Stuk[] {
  if (stammen.size === 0) return [{ t: s }];
  const uit: Stuk[] = [];
  let laatst = 0;
  for (const m of s.matchAll(WOORD)) {
    const w = plat(m[0]);
    if (!stammen.has(stam(w)) && !w.split('-').some(d => d.length > 2 && stammen.has(stam(d)))) continue;
    if (m.index > laatst) uit.push({ t: s.slice(laatst, m.index) });
    uit.push({ t: m[0], m: true });
    laatst = m.index + m[0].length;
  }
  if (laatst < s.length) uit.push({ t: s.slice(laatst) });
  return uit;
}

/** Het stuk van ongeveer `lengte` tekens met de meeste verschillende treffers. */
export function fragment(s: string, stammen: ReadonlySet<string>, lengte = 280): string {
  if (s.length <= lengte) return s;
  const zinnen = s.split(/(?<=[.!?])\s+(?=[A-Z“"'‘])/);
  let beste = 0, score = -1;
  zinnen.forEach((z, i) => {
    const n = new Set(tokens(z).filter(t => stammen.has(t))).size;
    if (n > score) { score = n; beste = i; }
  });
  let t = zinnen[beste], i = beste + 1;
  while (t.length < lengte * 0.7 && i < zinnen.length) t += ` ${zinnen[i++]}`;
  if (t.length > lengte) t = `${t.slice(0, lengte).replace(/\s+\S*$/, '')} …`;
  return beste > 0 ? `… ${t}` : t;
}
