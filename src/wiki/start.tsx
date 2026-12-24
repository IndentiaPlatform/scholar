// De ingang van de wiki: zoeken, wat er staat, wat er net veranderde en wat er wacht.
import { CircleHelp, FilePen, PenLine, Search, Tag } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { draden, kaal, openMeldingen, zinnenVan, type Artikel, type WikiAntwoord } from '../../shared/wiki.ts';
import { useTitel } from '../delen.tsx';
import { navigate, updateQuery, useLocation } from '../router.ts';
import { cn, invoer, Kies, Kop, Label, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { aantal, ArtikelLink, tabHref, tijdstip, useWiki, wanneer, wikiHref, zinHref } from './delen.tsx';
import { concepten, gooiWeg } from './redactie/concept.ts';

const woorden = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
/** Zoekt in titels, andere namen, samenvattingen, zinnen en de citaten eronder. Elk woord moet voorkomen. */
function zoek(w: WikiAntwoord, q: string) {
  const t = woorden(q), raak = (s: string) => t.every(x => s.toLowerCase().includes(x));
  if (!t.length) return { artikelen: [], zinnen: [] };
  const naam = (a: Artikel) => raak([a.titel, ...a.andere_namen].join(' '));
  return {
    artikelen: w.paginas.filter(a => naam(a) || raak(`${a.beschrijving} ${a.categorieen.join(' ')}`)).sort((a, b) => Number(naam(b)) - Number(naam(a))),
    zinnen: w.paginas.flatMap(a => zinnenVan(a).filter(z => raak(`${kaal(z.tekst)} ${z.claims.map(c => w.claims[c]?.citaat).join(' ')}`)).map(z => ({ a, z }))),
  };
}
/** Zoekveld met de treffers eronder. Enter opent de volledige lijst. */
export function ZoekWiki() {
  const { w } = useWiki(), [q, zet] = useState(''), [open, zetOpen] = useState(false), kader = useRef<HTMLFormElement>(null), r = useMemo(() => zoek(w, q), [w, q]), vol = q.trim().length > 0, klaar = () => { zetOpen(false); zet(''); };
  return (
    <form ref={kader} role="search" className="relative w-[min(340px,100%)]" onSubmit={e => { e.preventDefault(); if (vol) { zetOpen(false); navigate(wikiHref('artikelen', { q: q.trim() })); } }}
      onBlur={e => { if (!kader.current?.contains(e.relatedTarget)) zetOpen(false); }} onKeyDown={e => { if (e.key === 'Escape' && open) { e.preventDefault(); zetOpen(false); } }}>
      <label className="relative block"><span className="sr-only">Zoek in de wiki</span><Search size={15} aria-hidden="true" className="absolute top-2.5 left-2.5 text-cine-fg-3" /><input type="search" className={cn(invoer, 'pl-8')} placeholder="Zoek in de wiki" autoComplete="off" value={q} onFocus={() => zetOpen(true)} onChange={e => { zet(e.target.value); zetOpen(true); }} /></label>
      {open && vol && <div className="absolute top-[42px] right-0 z-30 max-h-[min(480px,70dvh)] w-[min(420px,calc(100vw-32px))] overflow-y-auto rounded-[10px] border border-cine-line-strong bg-cine-surface-2 p-1.5 shadow-lg">
        {r.artikelen.slice(0, 5).map(a => <a key={a.id} href={zinHref(a.id)} onClick={klaar} className="block rounded-[7px] px-2.5 py-2 text-[14px] leading-snug text-cine-fg hover:bg-cine-surface-3"><span className="font-medium">{a.titel}</span><span className="line-clamp-1 text-[12.5px] text-cine-fg-3">{a.beschrijving}</span></a>)}
        {r.zinnen.slice(0, 7).map(x => <a key={x.z.id} href={zinHref(x.a.id, x.z.id)} onClick={klaar} className="block rounded-[7px] px-2.5 py-2 text-[13.5px] leading-snug text-cine-fg-2 hover:bg-cine-surface-3"><span className="line-clamp-2">{kaal(x.z.tekst)}</span><span className="text-[12.5px] text-cine-fg-3">{x.a.titel}</span></a>)}
        {!r.artikelen.length && !r.zinnen.length && <p className="px-2.5 py-2 text-[13.5px] text-cine-fg-3">Niets gevonden. Probeer een ander woord.</p>}
        {r.artikelen.length + r.zinnen.length > 12 && <a href={wikiHref('artikelen', { q: q.trim() })} onClick={klaar} className="block rounded-[7px] px-2.5 py-2 text-[13.5px]">Alle {r.artikelen.length + r.zinnen.length} treffers</a>}
      </div>}
    </form>
  );
}
const telling = (l: string[]) => [...l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl'));

/** Teksten waar deze gebruiker op dit apparaat aan begon en die nog niet zijn voorgelegd. */
function Concepten() {
  const { w } = useWiki(), [l, zet] = useState(() => concepten(w)), [weg, zetWeg] = useState('');
  if (!l.length) return null;
  return (
    <Vlak><Kop onder="Alleen op dit apparaat, nog niet voorgelegd.">Uw concepten</Kop>
      <ul className="compact">{l.map(({ sleutel, c }) => <li key={sleutel}><a href={c.adres}>{c.velden.titel || 'Zonder titel'}</a><small className="flex flex-wrap items-center gap-x-3">{tijdstip(c.op)}<button type="button" className="tekstknop" onBlur={() => zetWeg('')} onClick={() => { if (weg !== sleutel) return zetWeg(sleutel); gooiWeg(sleutel); zet(concepten(w)); }}>{weg === sleutel ? 'Zeker weten? Gooi weg' : 'Gooi weg'}</button></small></li>)}</ul></Vlak>
  );
}

export function Start() {
  const { w, lezer, keurt } = useWiki(), alle = w.paginas.flatMap(zinnenVan), nieuwste = [...w.paginas].sort((a, b) => b.op.localeCompare(a.op)).slice(0, 6), cats = telling(w.paginas.flatMap(a => a.categorieen)), soorten = telling(w.paginas.map(a => a.type || 'Artikel')), open = openMeldingen(w), wacht = w.voorstellen.filter(v => v.delen.length);
  useTitel('Wiki');
  if (!w.paginas.length) return <Leeg><p>Er staat nog geen artikel in de wiki.</p><div className="flex flex-wrap gap-2">{wacht.length > 0 && <LinkKnop soort="hoofd" href={wikiHref('beoordelen')}>{aantal(wacht.length, 'voorstel wacht', 'voorstellen wachten')} op een oordeel</LinkKnop>}{!lezer && <LinkKnop soort={wacht.length ? 'stil' : 'hoofd'} href={wikiHref('nieuw')}>Schrijf het eerste artikel</LinkKnop>}{!lezer && w.maken && <LinkKnop href={wikiHref('maken')}>Laat een eerste versie maken</LinkKnop>}</div></Leeg>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <p className="max-w-[70ch] text-[16px] leading-relaxed text-cine-fg-2">{aantal(w.paginas.length, 'artikel', 'artikelen')} met {aantal(alle.length, 'zin', 'zinnen')}, geschreven uit {aantal(new Set(alle.flatMap(z => z.claims.map(c => w.claims[c]?.werk))).size, 'publicatie', 'publicaties')}. Achter elke zin staat waar zij op rust.</p>
        <Vlak><Kop rechts={<a className="tekstknop" href={wikiHref('artikelen')}>Alle artikelen</a>}>Laatst bijgewerkt</Kop><Artikellijst l={nieuwste} datum /></Vlak>
        {(cats.length > 0 || soorten.length > 1) && <Vlak><Kop>Per onderwerp</Kop><span className="chips">{cats.map(([c, n]) => <a key={c} className="chip" href={wikiHref('artikelen', { categorie: c })}>{c} <span className="text-cine-fg-3 tabular-nums">{n}</span></a>)}{soorten.map(([s, n]) => <a key={`s-${s}`} className="chip" href={wikiHref('artikelen', { soort: s })}>{s} <span className="text-cine-fg-3 tabular-nums">{n}</span></a>)}</span></Vlak>}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        {!lezer && <Concepten />}
        {wacht.length > 0 && <Vlak><Kop onder={keurt ? 'U kunt dit beoordelen, behalve wat u zelf schreef.' : 'Een beoordelaar beslist wat op de pagina komt.'} rechts={<a className="tekstknop" href={wikiHref('beoordelen')}>Alles bekijken</a>}>Wacht op een oordeel</Kop><ul className="compact">{wacht.slice(0, 5).map(v => <li key={v.id}><a href={wikiHref('beoordelen', { voorstel: v.id })}>{v.titel}</a><small>{v.aanleiding}, van {v.zelf ? 'uzelf' : v.door}, {wanneer(v.op)}</small></li>)}</ul></Vlak>}
        {open.length > 0 && <Vlak><Kop>Open vragen</Kop><ul className="compact">{open.slice(-5).reverse().map(m => <li key={m.id}>{m.pagina ? <a className="line-clamp-2" href={tabHref(m.pagina, 'overleg')}>{m.tekst}</a> : <span>{m.tekst}</span>}<small>{w.paginas.find(p => p.id === m.pagina)?.titel ?? 'Verdwenen artikel'}, {m.door}</small></li>)}</ul></Vlak>}
        {w.gewenst.length > 0 && <Vlak><Kop onder="Een artikel verwijst ernaar, maar niemand schreef het nog.">Nog niet geschreven</Kop><span className="chips">{w.gewenst.map(g => (lezer ? <span key={g.id} className="chip">{g.titel}</span> : <a key={g.id} className="chip" href={wikiHref('nieuw', { titel: g.titel })}>{g.titel}</a>))}</span></Vlak>}
        {!lezer && <Vlak><Kop>Bijdragen</Kop><ul className="flex flex-col gap-1 text-[14px]"><li><a className="tekstknop text-[14px]!" href={wikiHref('nieuw')}><PenLine size={15} aria-hidden="true" />Schrijf een artikel</a></li>{w.maken && <li><a className="tekstknop text-[14px]!" href={wikiHref('maken')}><FilePen size={15} aria-hidden="true" />Laat een eerste versie maken</a></li>}<li><a className="tekstknop text-[14px]!" href={wikiHref('gezondheid')}><CircleHelp size={15} aria-hidden="true" />Bekijk wat aandacht vraagt</a></li></ul></Vlak>}
      </div>
    </div>
  );
}
function Artikellijst({ l, datum = false }: { l: Artikel[]; datum?: boolean }) {
  const { w } = useWiki();
  return <ul className="flex flex-col">{l.map(a => {
    const wacht = w.voorstellen.some(v => v.paginas.includes(a.id)), vragen = draden(w, a.id).filter(d => !d.begin.gesloten).length;
    return <li key={a.id} className="border-t border-cine-line py-3 first:border-t-0 first:pt-0 last:pb-0"><p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15.5px] font-medium"><ArtikelLink id={a.id} />{wacht && <Label>voorstel wacht</Label>}{vragen > 0 && <Label>{aantal(vragen, 'open vraag', 'open vragen')}</Label>}</p><p className="mt-0.5 line-clamp-2 max-w-[80ch] text-[14px] leading-normal text-cine-fg-2">{a.beschrijving}</p><p className="mt-0.5 text-[13px] text-cine-fg-3">{a.type || 'Artikel'}, {aantal(zinnenVan(a).length, 'zin', 'zinnen')}{datum && <>, bijgewerkt op {wanneer(a.op)}</>}{a.categorieen.length > 0 && `, ${a.categorieen.join(', ')}`}</p></li>;
  })}</ul>;
}

export function Artikelen() {
  const { w, lezer } = useWiki(), { query } = useLocation(), q = query.get('q') ?? '', cat = query.get('categorie') ?? '', soort = query.get('soort') ?? '', [veld, zet] = useState(q);
  useTitel('Artikelen · Wiki');
  useEffect(() => zet(q), [q]);
  const cats = telling(w.paginas.flatMap(a => a.categorieen)), soorten = telling(w.paginas.map(a => a.type || 'Artikel')), r = useMemo(() => zoek(w, q), [w, q]), basis = q ? r.artikelen : w.paginas, l = basis.filter(a => (!cat || a.categorieen.includes(cat)) && (!soort || (a.type || 'Artikel') === soort));
  const groepen = useMemo(() => { const m = new Map<string, Artikel[]>(); for (const a of l) { const k = a.titel.normalize('NFD')[0]?.toUpperCase() ?? '#', g = /[A-Z]/.test(k) ? k : '#'; m.set(g, [...(m.get(g) ?? []), a]); } return [...m]; }, [l]);
  return (
    <div className="flex max-w-[900px] flex-col gap-5">
      <form className="flex flex-wrap items-center gap-3" onSubmit={e => { e.preventDefault(); updateQuery({ q: veld.trim() || null }); }}>
        <label className="min-w-[220px] flex-1"><span className="sr-only">Filter artikelen</span><input type="search" className={invoer} placeholder="Zoek op titel, zin of citaat" value={veld} onChange={e => { zet(e.target.value); updateQuery({ q: e.target.value.trim() || null }, { replace: true }); }} /></label>
        {cats.length > 0 && <Kies label="Categorie" value={cat} onChange={e => updateQuery({ categorie: e.target.value }, { replace: true })}><option value="">Alle</option>{cats.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}</Kies>}
        {soorten.length > 1 && <Kies label="Soort" value={soort} onChange={e => updateQuery({ soort: e.target.value }, { replace: true })}><option value="">Alle</option>{soorten.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}</Kies>}
      </form>
      <p className="text-[13px] text-cine-fg-3" role="status">{aantal(l.length, 'artikel', 'artikelen')}{q && `, ${aantal(r.zinnen.length, 'zin', 'zinnen')}`}{(cat || soort) && <> in {[cat, soort].filter(Boolean).join(' en ')}. <button type="button" className="tekstknop" onClick={() => updateQuery({ categorie: null, soort: null }, { replace: true })}>Toon alles</button></>}</p>
      {q ? l.length > 0 && <Vlak><Artikellijst l={l} /></Vlak> : groepen.map(([letter, x]) => <section key={letter} className="flex flex-col gap-2" aria-label={letter}><h2 className="font-disp text-[17px] font-semibold text-cine-fg-3">{letter}</h2><Vlak><Artikellijst l={x} /></Vlak></section>)}
      {q && r.zinnen.length > 0 && <Vlak><Kop>In de tekst</Kop><ul className="compact">{r.zinnen.slice(0, 40).map(x => <li key={x.z.id}><a href={zinHref(x.a.id, x.z.id)}>{kaal(x.z.tekst)}</a><small>{x.a.titel}</small></li>)}</ul>{r.zinnen.length > 40 && <p className="mt-3 text-[13px] text-cine-fg-3">En nog {r.zinnen.length - 40}. Maak de zoekvraag preciezer.</p>}</Vlak>}
      {q && !l.length && !r.zinnen.length && <Leeg><p>Niets gevonden over “{q}”.</p>{!lezer && <LinkKnop href={wikiHref('nieuw', { titel: q })}><Tag aria-hidden="true" />Schrijf een artikel over “{q}”</LinkKnop>}</Leeg>}
    </div>
  );
}
