// De tekst van een artikel: koppen, alinea's, lijsten en tabellen, met achter elke zin haar bron. Lezen, een oude versie en een
// voorstel gebruiken allemaal deze weergave.
import { Fragment, type ReactNode } from 'react';
import { blokken, cellen, zinnenVan, type Artikel, type Sectie, type Weg, type Zin } from '../../shared/wiki.ts';
import { cn } from '../ui.tsx';
import { aantal, bronnaam, MetSchakels, plaats, useWiki } from './delen.tsx';
import { buiten, plekHref } from '../router.ts';

export interface Leesstand {
  /** Nummer per citaat, in de volgorde waarin ze in het artikel voorkomen. */
  nummer: Map<string, number>;
  /** De gekozen zin. Zonder `kies` is er niets te kiezen: dan is dit een oude versie of een voorstel. */
  aan?: string; kies?: (id: string | null) => void;
}
export const nummers = (a: Artikel): Map<string, number> => { const m = new Map<string, number>(); for (const z of zinnenVan(a)) for (const c of z.claims) if (!m.has(c)) m.set(c, m.size + 1); return m; };
export const kopId = (s: Sectie) => `kop-${s.orde.replace(/\W/g, '-')}`;
export const leesKoppen = (a: Artikel) => a.secties.filter(s => s.kop && (s.zinnen.length || s.niveau === 2));

const DOET = { nieuw: 'nieuw', gewijzigd: 'gewijzigd', verplaatst: 'verplaatst' } as const;
function Noot({ z, l }: { z: Zin; l: Leesstand }) {
  const { w, lezer } = useWiki(), wacht = !!l.kies && !lezer && w.voorstellen.some(v => v.delen.some(d => d.soort === 'zin' && d.plek === z.id));
  if (z.vorm === 'tabelkop' && z.eigen) return null;
  const nr = z.claims.map(c => l.nummer.get(c)).join(', ') || (z.eigen ? 'eigen tekst' : 'telling'), wat = z.reeks ? 'Hoe is dit geteld?' : z.eigen ? 'Eigen tekst van de redactie, zonder bron' : `Bron ${nr} bij deze zin`, vorm = cn('wiki-noot', z.stand === 'deels' && 'deels', z.eigen && 'eigen');
  const inhoud = <>{nr}{z.stand === 'deels' && ' deels'}{wacht && ' · voorstel'}</>;
  if (!l.kies) return <span className={vorm}>{inhoud}</span>;
  const aan = l.aan === z.id;
  return <button type="button" id={`noot-${z.id}`} className={vorm} aria-expanded={aan} aria-label={`${wat}${z.stand === 'deels' ? ', dekt de zin deels' : ''}${wacht ? ', er is een voorstel' : ''}`} onClick={e => { e.stopPropagation(); l.kies!(aan ? null : z.id); }}>{inhoud}</button>;
}
const klas = (z: Zin, l: Leesstand) => cn('wiki-zin', l.kies && 'kiesbaar', z.stand, l.aan === z.id && 'aan', z.voorstel && `doet-${z.voorstel}`);
const klik = (z: Zin, l: Leesstand) => (l.kies ? () => { if (!getSelection()?.toString()) l.kies!(z.id); } : undefined);
const Doet = ({ z }: { z: Zin }) => (z.voorstel ? <span className="sr-only">{DOET[z.voorstel]}: </span> : null);

function ZinInTekst({ z, l }: { z: Zin; l: Leesstand }) {
  // Het laatste woord en het nummer blijven op één regel.
  const t = z.tekst.trim(), m = /^([\s\S]*[\s)])?(\S+)$/.exec(t), heel = !m || /[)*_]\S*$/.test(t);
  return <span className={klas(z, l)} data-zin={z.id} onClick={klik(z, l)}><Doet z={z} />{heel ? <><MetSchakels tekst={t} /><Noot z={z} l={l} /></> : <><MetSchakels tekst={m[1] ?? ''} /><span className="wiki-vast">{m[2]}<Noot z={z} l={l} /></span></>}</span>;
}
const Zinnen = ({ zinnen, l }: { zinnen: Zin[]; l: Leesstand }) => <>{zinnen.map(z => <Fragment key={z.id}><ZinInTekst z={z} l={l} /> </Fragment>)}</>;
function Rij({ z, l, breed, kop }: { z: Zin; l: Leesstand; breed: number; kop?: boolean }) {
  const c = cellen(z.tekst), Cel = kop ? 'th' : 'td';
  return <tr className={klas(z, l)} data-zin={z.id} onClick={klik(z, l)}>{Array.from({ length: breed }, (_, i) => <Cel key={i} {...(kop ? { scope: 'col' } : {})}>{i === 0 && <Doet z={z} />}<MetSchakels tekst={c[i] ?? ''} />{i === breed - 1 && <Noot z={z} l={l} />}</Cel>)}</tr>;
}
export function Blokken({ zinnen, l }: { zinnen: Zin[]; l: Leesstand }) {
  return <>{blokken(zinnen).map((b, i) => {
    if (b.soort === 'alinea') return <p key={i} className="wiki-tekst"><Zinnen zinnen={b.zinnen} l={l} /></p>;
    if (b.soort === 'lijst') { const L = b.genummerd ? 'ol' : 'ul'; return <L key={i} className="wiki-tekst wiki-lijst">{b.punten.map(p => <li key={p[0].id}><Zinnen zinnen={p} l={l} /></li>)}</L>; }
    const breed = Math.max(...[b.kop, ...b.rijen].map(z => (z ? cellen(z.tekst).length : 1)));
    return <div key={i} className="wiki-tabel" tabIndex={0} role="group" aria-label="Tabel"><table>{b.kop && <thead><Rij z={b.kop} l={l} breed={breed} kop /></thead>}<tbody>{b.rijen.map(z => <Rij key={z.id} z={z} l={l} breed={breed} />)}</tbody></table></div>;
  })}</>;
}
/** Een heel artikel. `na` zet er per sectie iets onder, `bij` iets naast de kop. */
export function Paginatekst({ a, l, weg = [], bij, na }: { a: Artikel; l: Leesstand; weg?: Weg[]; bij?: (s: Sectie) => ReactNode; na?: (s: Sectie) => ReactNode }) {
  const los = weg.filter(x => !a.secties.some(s => s.orde === x.orde));
  const Weg = ({ x }: { x: Weg }) => <p className="wiki-tekst wiki-diff mb-3"><del><span className="sr-only">weg: </span><MetSchakels tekst={x.tekst} /></del>{x.reden && <small className="block">Gaat van de pagina. {x.reden}</small>}</p>;
  return <>{a.secties.filter(s => s.kop || s.zinnen.length).map(s => (
    <section key={s.orde} className={s.niveau > 2 ? 'mb-6' : 'mb-8'} aria-labelledby={s.kop ? kopId(s) : undefined}>
      {s.kop && <div className={cn('mb-2.5 flex items-baseline gap-3', s.niveau === 2 && 'border-b border-cine-line pb-1.5')}>{s.niveau > 2 ? <h4 id={kopId(s)} className="font-disp text-[17px] font-semibold text-cine-fg">{s.kop}</h4> : <h3 id={kopId(s)} className="font-disp text-[21px] font-semibold text-cine-fg">{s.kop}</h3>}{bij?.(s)}</div>}
      <Blokken zinnen={s.zinnen} l={l} />{weg.filter(x => x.orde === s.orde).map(x => <Weg key={x.id} x={x} />)}{na?.(s)}
    </section>
  ))}{los.map(x => <Weg key={x.id} x={x} />)}</>;
}

/** Alle citaten onder het artikel, met hetzelfde nummer als in de tekst. */
export function Bronnenlijst({ a, nummer, kies }: { a: Artikel; nummer: Map<string, number>; kies?: (zin: string) => void }) {
  const { w } = useWiki();
  if (!nummer.size) return null;
  return (
    <section className="mb-8" aria-labelledby="kop-bronnen"><h3 id="kop-bronnen" className="font-disp mb-3 border-b border-cine-line pb-1.5 text-[21px] font-semibold text-cine-fg">Bronnen</h3>
      <ol className="wiki-bronnen">{[...nummer].map(([id, n]) => {
        const c = w.claims[id], v = c && w.werken[c.werk], bij = zinnenVan(a).filter(z => z.claims.includes(id));
        return <li key={id} id={`bron-${n}`}><span className="tabular-nums">{n}</span><div className="min-w-0">{c ? <><p><a {...((h?: string) => ({ href: h, ...buiten(h) }))(v && c.pagina && (v.vrij || v.pdf) ? plekHref(v, c.pagina, c.citaat) : v?.url)}>{bronnaam(w, c)}</a>, {plaats(c)}</p><p lang={c.taal || undefined} className="line-clamp-2 text-cine-fg-3">“{c.citaat}”</p></> : <p>Dit citaat bestaat niet meer.</p>}
          {kies && <p className="text-[13px] text-cine-fg-3">{bij.length === 1 ? <button type="button" className="tekstknop" onClick={() => kies(bij[0].id)}>Naar de zin</button> : <>Bij {aantal(bij.length, 'zin', 'zinnen')}: {bij.map((z, i) => <Fragment key={z.id}>{i > 0 && ', '}<button type="button" className="tekstknop" aria-label={`Naar zin ${i + 1} bij bron ${n}`} onClick={() => kies(z.id)}>{i + 1}</button></Fragment>)}</>}</p>}</div></li>;
      })}</ol></section>
  );
}
