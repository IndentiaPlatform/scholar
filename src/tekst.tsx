// Kleine Markdown-weergave voor antwoorden en rapporten: koppen, alinea's, lijsten, tabellen, nadruk en verwijzingen.
// Er komt geen HTML uit de tekst op de pagina: alles wat niet herkend wordt, blijft gewone tekst.
import type { ReactNode } from 'react';
import type { AntwoordZin, Verwijzing } from '../shared/gesprek.ts';
import { Bronlink, Zinmerk } from './bronnen.tsx';
import { merk, ontleedDoel } from './merk.ts';
import { useVertaaldeMarkdown } from './vertaal.tsx';

interface Bij { bronnen: Map<string, Verwijzing>; resultaat?: (id: string) => ReactNode }
/** Een sleutel zoals `begrip:waterstof` is geen leesbare tekst voor een link. */
const KAAL = /^[a-z]+:[\w./-]+$/i;
const LEEG = /^(uitspraak|bron|publicatie|zie|zie hier|hier|link|stelling|citaat)\.?$/i;

function inline(t: string, b: Bij, k = ''): ReactNode[] {
  const uit: ReactNode[] = [], re = /`([^`\n]+)`|\*\*(.+?)\*\*|\*([^*\n]+)\*|\[([^\[\]\n]*)\]\(([^)\s]+)\)|\uE000(\d+)\uE001/g;
  let n = 0;
  for (const m of t.matchAll(re)) {
    if (m.index > n) uit.push(t.slice(n, m.index));
    const s = `${k}${m.index}`;
    if (m[1] !== undefined) uit.push(<code key={s}>{m[1]}</code>);
    else if (m[2] !== undefined) uit.push(<strong key={s}>{inline(m[2], b, `${s}-`)}</strong>);
    else if (m[3] !== undefined) uit.push(<em key={s}>{inline(m[3], b, `${s}-`)}</em>);
    else if (m[6] !== undefined) uit.push(<Zinmerk key={s} nr={Number(m[6])} />);
    else {
      const { sleutel, zin } = ontleedDoel(m[5]), v = b.bronnen.get(sleutel);
      uit.push(<Bronlink key={s} sleutel={sleutel} zin={zin} v={v} tekst={!m[4] || KAAL.test(m[4]) || (v && LEEG.test(m[4])) ? v?.kort ?? 'bron' : m[4]} />);
    }
    n = m.index + m[0].length;
  }
  if (n < t.length) uit.push(t.slice(n));
  return uit;
}
/** Een afgerond antwoord of rapport: de lezer kan het laten vertalen. Met `zinnen` staat achter een zin hoe zeker hij is. */
export const VertaalbareTekst = ({ tekst, zinnen, ...b }: { tekst: string; zinnen?: AntwoordZin[] } & Bij) => <Tekst {...b} tekst={merk(useVertaaldeMarkdown(tekst), zinnen, tekst)} />;
export function Tekst({ tekst, bronnen, resultaat }: { tekst: string } & Bij) {
  const b = { bronnen, resultaat }, uit: ReactNode[] = [], r = tekst.replace(/\r/g, '').split('\n');
  const rij = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  for (let i = 0; i < r.length;) {
    const l = r[i], kop = /^(#{1,6})\s+(.*)$/.exec(l), beeld = /^!\[[^\]\n]*\]\(resultaat:(r\d+)\)\s*$/.exec(l.trim());
    if (!l.trim()) { i++; continue; }
    if (beeld) { const x = resultaat?.(beeld[1]); if (x) uit.push(<div key={i}>{x}</div>); i++; continue; }
    if (kop) { const H = kop[1].length <= 2 ? 'h3' : 'h4'; uit.push(<H key={i}>{inline(kop[2], b)}</H>); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { uit.push(<hr key={i} />); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(r[i + 1] ?? '')) {
      const h = rij(l), s = i, body: string[][] = [];
      for (i += 2; i < r.length && /^\s*\|.*\|\s*$/.test(r[i]); i++) body.push(rij(r[i]));
      uit.push(<div key={s} className="tabel-rol"><table><thead><tr>{h.map((c, j) => <th key={j}>{inline(c, b)}</th>)}</tr></thead><tbody>{body.map((x, y) => <tr key={y}>{x.map((c, j) => <td key={j}>{inline(c, b)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (/^>\s?/.test(l)) { const s = i, q: string[] = []; for (; i < r.length && /^>\s?/.test(r[i]); i++) q.push(r[i].replace(/^>\s?/, '')); uit.push(<blockquote key={s}>{inline(q.join(' '), b)}</blockquote>); continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const s = i, genummerd = /^\s*\d/.test(l), items: { t: string; sub: string[] }[] = [];
      for (; i < r.length; i++) {
        const m = /^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/.exec(r[i]);
        if (m) { if (m[1].length >= 2 && items.length) items.at(-1)!.sub.push(m[2]); else items.push({ t: m[2], sub: [] }); }
        else if (r[i].trim() && /^\s{2,}/.test(r[i]) && items.length) items.at(-1)!.t += ` ${r[i].trim()}`;
        else if (!r[i].trim() && /^\s*(?:[-*•]|\d+[.)])\s+/.test(r[i + 1] ?? '')) continue;
        else break;
      }
      const L = genummerd ? 'ol' : 'ul';
      uit.push(<L key={s}>{items.map((x, y) => <li key={y}>{inline(x.t, b)}{x.sub.length > 0 && <ul>{x.sub.map((z, q) => <li key={q}>{inline(z, b)}</li>)}</ul>}</li>)}</L>);
      continue;
    }
    const s = i, p: string[] = [];
    for (; i < r.length && r[i].trim() && !/^(#{1,6}\s|>|\s*([-*•]|\d+[.)])\s|\s*\||!\[)/.test(r[i]); i++) p.push(r[i]);
    if (i === s) { p.push(r[i]); i++; }
    uit.push(<p key={s}>{inline(p.join(' '), b)}</p>);
  }
  return <div className="proza">{uit}</div>;
}
