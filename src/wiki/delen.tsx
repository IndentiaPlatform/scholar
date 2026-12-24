// Onderdelen die op meer wikipagina's terugkomen. Het scherm beslist niets: rechten, controles en besluiten komen van de motor.
import { AlertTriangle, Check, CircleDashed, Hash, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@indentia/ui/primitives/hover-card';
import { gelijk, kaal, ontleed, slak, woordDiff, zinnenVan, type Artikel, type Controle, type Deel, type Kopverschil, type WikiAntwoord, type WikiClaim, type Zin } from '../../shared/wiki.ts';
import { api, type ApiFout } from '../api.ts';
import { datumKort, Uit, useMelding } from '../delen.tsx';
import { documentHref, href, navigate, plekHref, werkHref } from '../router.ts';
import { cn } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';

export const aantal = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;
export const hoofd = (t: string) => t.replace(/^\p{Ll}/u, c => c.toUpperCase());
export type DeelNaam = 'start' | 'artikelen' | 'beoordelen' | 'geschiedenis' | 'gezondheid' | 'graaf' | 'bronnen' | 'maken' | 'okf' | 'nieuw';
export const wikiHref = (deel: DeelNaam = 'start', q: Record<string, string | undefined> = {}) => href('/wiki', { ...(deel === 'start' ? {} : { deel }), ...q });
export type Tab = 'overleg' | 'bewerken' | 'geschiedenis';
export const zinHref = (artikel: string, zin?: string) => href('/wiki', { artikel, zin });
export const tabHref = (artikel: string, tab?: Tab, q: Record<string, string | undefined> = {}) => href('/wiki', { artikel, tab, ...q });

export interface Doen { w: WikiAntwoord; lezer: boolean; keurt: boolean; bezig: boolean; /** Voert één schrijfactie uit en haalt daarna de wiki opnieuw op. */ doe: (pad: string, body: unknown, klaar?: (r: unknown) => void) => Promise<boolean>; ververs: () => Promise<void> }
const Context = createContext<Doen | null>(null);
export const useWiki = () => useContext(Context)!;
export function WikiLeverancier({ w, ververs, children }: { w: WikiAntwoord; ververs: () => Promise<void>; children: ReactNode }) {
  const [bezig, zet] = useState(false), slot = useRef(false), meld = useMelding();
  const doe = useCallback<Doen['doe']>(async (pad, body, klaar) => {
    if (slot.current) return false;
    slot.current = true; zet(true);
    try { const r = await api(`/wiki${pad}`, { body }); await ververs(); klaar?.(r); return true; }
    catch (e) { if ([409, 504].includes((e as ApiFout).status)) await ververs().catch(() => {}); meld((e as Error).message); return false; }
    finally { slot.current = false; zet(false); }
  }, [ververs, meld]);
  return <Context.Provider value={{ w, lezer: w.ik.rol === 'lezer', keurt: w.ik.rol === 'beoordelaar', bezig, doe, ververs }}>{children}</Context.Provider>;
}

/** Is de ruimte van dit element minstens zo breed? Kijkt naar de ruimte en niet naar het venster, want de zijbalk kan open of dicht. */
export function useBreed<T extends HTMLElement>(px: number): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null), [b, zet] = useState(true);
  useEffect(() => { const e = ref.current; if (!e) return; const o = new ResizeObserver(() => zet(e.clientWidth >= px)); o.observe(e); return () => o.disconnect(); }, [px]);
  return [ref, b];
}
export const zoekZin = (w: WikiAntwoord, id: string | null): { a: Artikel; z: Zin } | undefined => { if (id) for (const a of w.paginas) { const z = zinnenVan(a).find(x => x.id === id); if (z) return { a, z }; } return undefined; };
export const titelVan = (w: WikiAntwoord, id: string) => (w.paginas.find(p => p.id === id) ?? w.gewenst.find(g => g.id === id))?.titel ?? id;
export const bronnaam = (w: WikiAntwoord, c: WikiClaim) => { const v = w.werken[c.werk]; return v ? `${v.instituut} ${v.jaar}, ${v.titel}` : c.werk; };
export const plaats = (c: { pagina: number }) => (c.pagina ? `pagina ${c.pagina}` : 'samenvatting');

/** Een link naar een artikel. Wie erop blijft staan, ziet waar het over gaat. */
export function ArtikelLink({ id, children }: { id: string; children?: ReactNode }) {
  const { w, lezer } = useWiki(), a = w.paginas.find(p => p.id === id), stop = (e: React.MouseEvent) => e.stopPropagation();
  if (!a) {
    const titel = titelVan(w, id), naam = children ?? titel;
    return lezer ? <span className="wiki-gat" title="Dit artikel is er nog niet">{naam}</span> : <a className="wiki-gat" href={wikiHref('nieuw', { titel })} title={`${titel}: nog niet geschreven`} onClick={stop}>{naam}</a>;
  }
  return (
    <HoverCard openDelay={350} closeDelay={120}><HoverCardTrigger asChild><a href={zinHref(id)} onClick={stop}>{children ?? a.titel}</a></HoverCardTrigger>
      <HoverCardContent align="start" className="w-[320px] border-cine-line-strong bg-cine-surface-2 p-4 text-[13.5px] leading-normal text-cine-fg-2" onClick={stop}><p className="font-disp text-[16px] font-semibold text-cine-fg">{a.titel}</p><p className="mt-1 line-clamp-5">{a.beschrijving || kaal(zinnenVan(a)[0]?.tekst)}</p><p className="mt-2 text-[12.5px] text-cine-fg-3">{a.type || 'Artikel'}, {aantal(zinnenVan(a).length, 'zin', 'zinnen')}</p></HoverCardContent></HoverCard>
  );
}
/** Tekst met nadruk en verwijzingen naar andere artikelen. */
export const MetSchakels = ({ tekst }: { tekst: string }) => <>{ontleed(tekst).map((d, i) => {
  const kern = d.vet && d.cursief ? <strong key={i}><em>{d.t}</em></strong> : d.vet ? <strong key={i}>{d.t}</strong> : d.cursief ? <em key={i}>{d.t}</em> : d.t;
  return d.doel ? <ArtikelLink key={i} id={d.doel}>{kern}</ArtikelLink> : kern;
})}</>;
/** Bestaat er al een artikel dat zo heet, of dat deze naam ook draagt? */
export const vindArtikel = (w: WikiAntwoord, naam: string) => { const s = slak(naam); return s ? w.paginas.find(p => p.id === s || [p.titel, ...p.andere_namen].some(n => slak(n) === s)) : undefined; };

const TEKEN = { goed: Check, let: AlertTriangle, fout: X, vraag: CircleDashed, neutraal: Hash } as const;
export type Toon = keyof typeof TEKEN;
const KLEUR: Record<Toon, string> = { goed: 'text-cine-positive', let: 'text-cine-warning', fout: 'text-cine-negative', vraag: 'text-cine-fg-3', neutraal: 'text-cine-fg-3' };
export function Regel({ toon, kop, children }: { toon: Toon; kop: ReactNode; children?: ReactNode }) {
  const I = TEKEN[toon];
  return <div className="flex gap-2.5 text-[14px] leading-snug"><I className={cn('mt-px size-[18px] shrink-0', KLEUR[toon])} aria-hidden="true" /><div className="min-w-0"><p className="font-medium text-cine-fg">{kop}</p>{children ? <p className="mt-0.5 text-[13px] leading-normal text-cine-fg-3">{children}</p> : null}</div></div>;
}

/** De context is op lengte afgekapt; een half woord aan de rand gaat weg. */
const heel = (t: string, rand: RegExp, punt: string) => (t.length >= 160 ? t.replace(rand, punt) : t);
export function Citaat({ id, kort = false }: { id: string; kort?: boolean }) {
  const { w } = useWiki(), c = w.claims[id];
  return c ? <CitaatVan c={c} kort={kort} /> : null;
}
export function CitaatVan({ c, kort = false }: { c: WikiClaim; kort?: boolean }) {
  const { w } = useWiki(), v = w.werken[c.werk], stellingen = w.stellingen[c.id];
  return (
    <VertaalGroep><figure className="flex flex-col gap-1.5">
      <blockquote lang={c.taal || undefined} className="papier text-[14.5px]">{kort ? null : <span className="text-(--papier-zacht)">{heel(c.voor, /^\S*\s/, '… ')}</span>}<mark><T t={c.citaat} taal={c.taal || undefined} /></mark>{kort ? null : <span className="text-(--papier-zacht)">{heel(c.na, /\s\S*$/, ' …')}</span>}</blockquote>
      <figcaption className="text-[13px] leading-normal text-cine-fg-3"><a href={werkHref(c.werk)}>{bronnaam(w, c)}</a>, {v?.vrij && c.pagina ? <a href={documentHref(c.werk, { p: c.pagina, c: c.citaat })}>pagina {c.pagina}</a> : v?.pdf && c.pagina ? <Uit naar={plekHref(v, c.pagina)}>PDF, pagina {c.pagina}</Uit> : v ? <Uit naar={v.url}>{plaats(c)}</Uit> : plaats(c)} <VertaalKnop klein wat="Citaat" />
        {c.let_op && <span className="mt-0.5 block">Let op: {c.let_op.replace(/^./, x => x.toLowerCase())}</span>}
        {!kort && stellingen?.map(s => <span key={s.id} className="mt-0.5 block">Weegt mee bij de stelling <a href={href('/stelling', { id: s.id })}>{s.tekst}</a></span>)}</figcaption>
    </figure></VertaalGroep>
  );
}

/** Oud naast nieuw. Is een zin herschreven, dan zijn losse woordverschillen niet te lezen en staan beide er heel. */
export function Vergelijk({ oud, nieuw, namen = ['Nu', 'Voorstel'], klein = false }: { oud: string; nieuw: string; namen?: [string, string]; klein?: boolean }) {
  const a = kaal(oud), b = kaal(nieuw), maat = klein ? 'text-[13.5px]' : 'text-[15px]';
  if (a === b) return <div className={maat}><p>{b}</p><p className="text-[13px] text-cine-fg-3">{oud === nieuw ? 'De tekst blijft gelijk.' : 'Alleen nadruk of een verwijzing verandert.'}</p></div>;
  if (!b) return <p className={cn('wiki-diff', maat)}><del><span className="sr-only">weg: </span>{a}</del></p>;
  const d = woordDiff(a, b);
  if (gelijk(d, a, b) > .55) return <p className={cn('wiki-diff', maat)}>{d.map((x, i) => (x.s === '=' ? <span key={i}>{x.t}</span> : x.s === '-' ? <del key={i}><span className="sr-only">weg: </span>{x.t}</del> : <ins key={i}><span className="sr-only">nieuw: </span>{x.t}</ins>))}</p>;
  return <div className={cn('grid gap-3 sm:grid-cols-2', maat)}>{[a, b].map((t, i) => <div key={i} className={cn('rounded-[8px] border border-cine-line p-3', i === 1 && 'border-cine-positive/45')}><small className="block">{namen[i]}</small>{t}</div>)}</div>;
}
export const Controleregels = ({ c, n }: { c: Controle; n: number }) => <>
  <Regel toon={c.bron ? 'goed' : 'fout'} kop={c.bron ? (n ? `${aantal(n, 'citaat', 'citaten')} bij deze zin` : 'Eigen tekst, zonder bron') : 'Er hoort nog geen citaat bij deze zin'}>{c.bron ? null : 'Kies hieronder het citaat dat de zin dekt.'}</Regel>
  {c.bron && <Regel toon={c.ok && !c.cijfers.length ? 'goed' : 'fout'} kop={c.cijfers.length ? `${c.cijfers.join(' en ')} staat niet in het citaat` : c.ok ? (n ? 'De getallen staan in het citaat' : 'De zin noemt geen getallen') : c.reden} />}
</>;
export function Keurregel({ d }: { d: Pick<Deel, 'oordeel' | 'toelichting'> }) {
  if (d.oordeel === 'steunt') return <Regel toon="goed" kop="Het citaat dekt de zin">De keurder zag alleen de zin en het citaat.</Regel>;
  if (d.oordeel === 'niet') return <Regel toon="fout" kop="Volgens de keurder dekt het citaat de zin niet">{d.toelichting}</Regel>;
  if (d.oordeel === 'deels') return <Regel toon="let" kop="Volgens de keurder dekt het citaat de zin deels">{d.toelichting}</Regel>;
  return <Regel toon="vraag" kop="Dekt het citaat de zin?">Dat is nog niet gekeurd. De beoordelaar leest het citaat voordat goedkeuren kan.</Regel>;
}
export const wanneer = (iso: string) => <time dateTime={iso}>{datumKort(iso)}</time>;
export const tijdstip = (iso: string) => <time dateTime={iso}>{datumKort(iso)} om {new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</time>;
export const Kopregels = ({ l }: { l: Kopverschil[] }) => <ul className="flex flex-col gap-2">{l.map(k => <li key={k.veld} className="text-[14px]"><p className="text-[13px] text-cine-fg-3">{k.veld}</p>{k.oud ? <Vergelijk oud={k.oud} nieuw={k.nu} klein /> : <p className="wiki-diff"><ins><span className="sr-only">nieuw: </span>{k.nu}</ins></p>}</li>)}</ul>;
export const telt = (t: { nieuw: number; gewijzigd: number; verplaatst: number; weg: number; kop: unknown }) => { const l = [t.nieuw && `${t.nieuw} nieuw`, t.gewijzigd && `${t.gewijzigd} gewijzigd`, t.verplaatst && `${t.verplaatst} verplaatst`, t.weg && `${t.weg} weg`].filter(Boolean).join(', '), kop = Array.isArray(t.kop) ? t.kop.length > 0 : !!t.kop; return l ? `${l}${kop ? ', en titel of koppen' : ''}` : kop ? 'titel, samenvatting of koppen' : 'geen verschil'; };
export const naar = (h: string) => navigate(h);
export const vak = 'w-full rounded-[8px] border border-cine-line-strong bg-cine-surface px-3 py-2 text-[14.5px] leading-relaxed text-cine-fg outline-none focus-visible:border-cine-accent focus-visible:ring-2 focus-visible:ring-cine-accent/30';
