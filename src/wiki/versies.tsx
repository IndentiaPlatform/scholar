// De geschiedenis van één artikel: elke bijwerking, het artikel zoals het toen was, en het verschil tussen twee versies.
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import { kaal, paginaVerschil, type Artikel, type Moment, type VanToen, type Verschil } from '../../shared/wiki.ts';
import { useApi } from '../api.ts';
import { Haal } from '../delen.tsx';
import { updateQuery, useLocation } from '../router.ts';
import { Btn, Kies, Label, Leeg, LinkKnop, Vlak, type Toon } from '../ui.tsx';
import { Kopregels, tabHref, telt, tijdstip, useWiki, Vergelijk } from './delen.tsx';
import { nummers, Paginatekst } from './tekst.tsx';

export function Versies({ a }: { a: Artikel }) {
  // De hash zit in het adres, zodat de lijst na een goedkeuring opnieuw wordt gehaald.
  const { w } = useWiki(), { query } = useLocation(), staat = useApi<Moment[]>(`/wiki/geschiedenis/${a.id}?v=${w.log.length}`), nr = Number(query.get('versie')) || null, met = query.get('met');
  return <Haal staat={staat} wat="Geschiedenis laden">{l => (nr && l.some(m => m.nr === nr) ? (met !== null ? <Vergelijking a={a} l={l} nr={nr} met={met} /> : <Toen a={a} nr={nr} />) : <Lijst a={a} l={l} />)}</Haal>;
}
const naam = (m: Moment) => `Versie ${m.nr}`;
function Lijst({ a, l }: { a: Artikel; l: Moment[] }) {
  return (
    <Vlak className="max-w-[860px] py-1!"><ol>{l.map((m, i) => (
      <li key={m.nr} className="flex flex-col items-start gap-1 border-t border-cine-line py-4 first:border-t-0">
        <p className="flex flex-wrap items-center gap-x-2.5 text-[15px] font-medium"><a href={tabHref(a.id, 'geschiedenis', { versie: String(m.nr) })}>{naam(m)}</a>{i === 0 && <Label toon="goed">Nu</Label>}<span className="font-normal text-cine-fg-2">{m.aanleiding}</span></p>
        {m.reden && <p className="text-[14px] text-cine-fg-2">{m.reden}</p>}
        <p className="text-[13px] text-cine-fg-3">{tijdstip(m.op)}. {m.van && m.van !== m.door ? `Geschreven door ${m.van}, goedgekeurd door ${m.door}` : `Goedgekeurd door ${m.door}`}. {telt(m)}.</p>
        <p className="flex flex-wrap gap-x-4">{m.nr > 1 && <a className="tekstknop" href={tabHref(a.id, 'geschiedenis', { versie: String(m.nr), met: String(m.nr - 1) })} aria-label={`Wat veranderde er in versie ${m.nr}?`}>Wat veranderde er?</a>}{i > 0 && <a className="tekstknop" href={tabHref(a.id, 'geschiedenis', { versie: String(m.nr), met: 'nu' })} aria-label={`Vergelijk versie ${m.nr} met nu`}>Vergelijk met nu</a>}</p>
      </li>
    ))}</ol></Vlak>
  );
}
const Terug = ({ a }: { a: Artikel }) => <a className="tekstknop" href={tabHref(a.id, 'geschiedenis')}><ArrowLeft size={14} aria-hidden="true" />Alle versies</a>;
const Herstel = ({ a, nr }: { a: Artikel; nr: number }) => <LinkKnop href={tabHref(a.id, 'bewerken', { versie: String(nr) })}><RotateCcw aria-hidden="true" />Zet deze versie terug</LinkKnop>;

function Toen({ a, nr }: { a: Artikel; nr: number }) {
  const { lezer } = useWiki(), staat = useApi<VanToen>(`/wiki/geschiedenis/${a.id}/${nr}`);
  return <Haal staat={staat} wat="Versie laden">{t => (
    <div className="flex flex-col gap-5">
      <Vlak className="flex max-w-[860px] flex-col items-start gap-2"><Terug a={a} />
        <h3 className="text-[16px] font-semibold">Versie {nr}, {tijdstip(t.moment.op)}</h3><p className="text-[14px] text-cine-fg-2">{t.weggehaald ? 'Toen werd het artikel weggehaald.' : t.laatste ? 'Dit is de tekst van nu.' : 'Dit is een oude versie. Zo stond het artikel toen op de pagina.'} Wat in deze versie veranderde, is gekleurd: {telt(t.moment)}.</p>
        <div className="flex flex-wrap gap-2">{!t.laatste && <LinkKnop href={tabHref(a.id, 'geschiedenis', { versie: String(nr), met: 'nu' })}>Vergelijk met nu</LinkKnop>}{!t.laatste && !lezer && !t.weggehaald && <Herstel a={a} nr={nr} />}</div></Vlak>
      {t.moment.kop.length > 0 && <Vlak className="max-w-[860px]"><Kopregels l={t.moment.kop} /></Vlak>}
      <article className="max-w-[76ch]"><h3 className="font-disp mb-2 text-[24px] font-semibold">{t.pagina.titel}</h3><p className="mb-6 text-[17px] leading-relaxed text-cine-fg-2">{t.pagina.beschrijving}</p><Paginatekst a={t.pagina} l={{ nummer: nummers(t.pagina) }} weg={t.weg} /></article>
    </div>
  )}</Haal>;
}
const MERK: Record<Verschil['soort'], [string, Toon]> = { nieuw: ['Nieuw', 'goed'], gewijzigd: ['Gewijzigd', 'keus'], verplaatst: ['Verplaatst', 'stil'], weg: ['Weg', 'nee'] };
/** Alle verschillen onder elkaar, per kop. */
export function Verschillijst({ van, naar, namen }: { van: Artikel; naar: Artikel; namen?: [string, string] }) {
  const v = useMemo(() => paginaVerschil(van, naar), [van, naar]);
  let kop = '';
  if (!v.velden.length && !v.zinnen.length) return <p className="text-[14px] text-cine-fg-2">Er is geen verschil.</p>;
  return (
    <div className="flex flex-col gap-4">{v.velden.length > 0 && <Kopregels l={v.velden} />}
      {v.zinnen.length > 0 && <ol className="flex flex-col">{v.zinnen.map(z => {
        const nieuweKop = z.kop && z.kop !== kop ? (kop = z.kop) : null, [t, toon] = MERK[z.soort];
        return <li key={z.id} className="border-t border-cine-line py-3 first:border-t-0">{nieuweKop && <h4 className="font-disp mb-2 text-[15px] font-semibold">{nieuweKop}</h4>}<div className="flex flex-col items-start gap-1.5"><Label toon={toon}>{z.bron ? 'Andere bron' : t}</Label>{z.oud !== undefined && z.nieuw !== undefined && !z.bron ? <Vergelijk oud={z.oud} nieuw={z.nieuw} klein namen={namen} /> : z.soort === 'nieuw' ? <p className="wiki-diff text-[14px]"><ins><span className="sr-only">nieuw: </span>{kaal(z.nieuw)}</ins></p> : z.soort === 'weg' ? <Vergelijk oud={z.oud!} nieuw="" klein /> : <p className="text-[14px]">{kaal(z.nieuw)}</p>}</div></li>;
      })}</ol>}</div>
  );
}
function Vergelijking({ a, l, nr, met }: { a: Artikel; l: Moment[]; nr: number; met: string }) {
  const { lezer } = useWiki(), ander = l.some(m => String(m.nr) === met) ? Number(met) : null, een = useApi<VanToen>(`/wiki/geschiedenis/${a.id}/${nr}`), twee = useApi<VanToen>(ander === null ? null : `/wiki/geschiedenis/${a.id}/${ander}`);
  const x = een.data && { nr, p: een.data.pagina }, y = ander === null ? { nr: Infinity, p: a } : twee.data && { nr: ander, p: twee.data.pagina }, [van, naar] = x && y ? (x.nr <= y.nr ? [x, y] : [y, x]) : [], heet = (n: number) => (n === Infinity ? 'nu' : `versie ${n}`);
  const opties = l.map(m => <option key={m.nr} value={m.nr}>Versie {m.nr}</option>);
  return (
    <Vlak className="flex max-w-[860px] flex-col gap-4"><Terug a={a} />
      <div className="flex flex-wrap items-center gap-3"><Kies label="Vergelijk" value={nr} onChange={e => updateQuery({ versie: e.target.value }, { replace: true })}>{opties}</Kies><Kies label="met" value={ander ?? 'nu'} onChange={e => updateQuery({ met: e.target.value }, { replace: true })}><option value="nu">Nu</option>{opties}</Kies>{!lezer && x && !een.data!.laatste && !een.data!.weggehaald && <Herstel a={a} nr={nr} />}</div>
      {een.fout ?? twee.fout ? <p role="alert">{(een.fout ?? twee.fout)!.message} <Btn onClick={() => { een.opnieuw(); twee.opnieuw(); }}>Opnieuw proberen</Btn></p> : van && naar ? <><h3 className="text-[16px] font-semibold">Van {heet(van.nr)} naar {heet(naar.nr)}</h3><Verschillijst van={van.p} naar={naar.p} namen={['Was', 'Werd']} /></> : <Leeg><p role="status">Versies laden…</p></Leeg>}
    </Vlak>
  );
}
