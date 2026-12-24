// De pagina van één artikel: lezen, overleg, geschiedenis en de bewerker.
import { ChevronDown, FileText, Link2, MessagesSquare, PenLine, Printer, Waypoints, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@indentia/ui/primitives/dropdown-menu';
import { draden, kaal, zinnenVan, type Artikel, type Sectie, type Tegenspraak, type Zin } from '../../shared/wiki.ts';
import { Laden, useMelding, useTitel } from '../delen.tsx';
import { assistentHref } from '../paginas/assistent.tsx';
import { begripHref, updateQuery, useLocation } from '../router.ts';
import { Btn, cn, Label, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { Bewerker } from './bewerker.tsx';
import { aantal, ArtikelLink, Citaat, hoofd, Regel, tabHref, titelVan, useBreed, useWiki, vak, wanneer, wikiHref, zoekZin, type Tab } from './delen.tsx';
import { Overleg } from './overleg.tsx';
import { Bronnenlijst, kopId, leesKoppen, nummers, Paginatekst } from './tekst.tsx';
import { Versies } from './versies.tsx';

const Schrijfkamer = lazy(() => import('./redactie/kamer.tsx').then(m => ({ default: m.Schrijfkamer })));
export const Bewerkruimte = (p: { artikel?: Artikel }) => <Suspense fallback={<Laden wat="Bewerker laden" />}><Schrijfkamer {...p} /></Suspense>;

export function ArtikelPagina() {
  const { w, lezer } = useWiki(), { query } = useLocation(), id = query.get('artikel') ?? '', gevonden = zoekZin(w, query.get('zin')), a = gevonden?.a ?? w.paginas.find(p => p.id === id), tab = query.get('tab') as Tab | null;
  // Een voorstel voor een nieuw artikel is ook te bewerken voordat het artikel bestaat.
  if (!a) return tab === 'bewerken' && !lezer && query.has('voorstel') ? <Bewerkruimte key={query.get('voorstel')} /> : <GeenArtikel id={id} />;
  if (tab === 'bewerken' && !lezer) return <Bewerkruimte key={`${a.id}-${query.get('versie')}-${query.get('voorstel')}`} artikel={a} />;
  return (
    <div className="flex flex-col gap-6"><Artikelkop a={a} tab={tab === 'bewerken' ? null : tab} />
      {tab === 'overleg' ? <Overleg key={a.id} a={a} /> : tab === 'geschiedenis' ? <Versies key={a.id} a={a} /> : <Leesblad key={a.id} a={a} actief={gevonden?.z} nieuw={query.get('nieuw') ?? undefined} />}</div>
  );
}
function GeenArtikel({ id }: { id: string }) {
  const { w, lezer } = useWiki(), titel = titelVan(w, id), v = w.voorstellen.find(x => x.paginas.includes(id));
  useTitel('Wiki');
  return (
    <Leeg><p>{v ? `“${v.titel}” wacht nog op een beoordelaar.` : `Er is nog geen artikel over “${titel}”.`}</p>
      <div className="flex flex-wrap gap-2">{v ? <LinkKnop soort="hoofd" href={wikiHref('beoordelen', { voorstel: v.id, beeld: 'pagina' })}>Bekijk het voorstel</LinkKnop> : !lezer && <LinkKnop soort="hoofd" href={wikiHref('nieuw', { titel })}>Schrijf dit artikel</LinkKnop>}<LinkKnop href={wikiHref('artikelen')}>Alle artikelen</LinkKnop></div></Leeg>
  );
}

function Artikelkop({ a, tab }: { a: Artikel; tab: Tab | null }) {
  const { w, lezer } = useWiki(), meld = useMelding(), open = draden(w, a.id).filter(d => !d.begin.gesloten).length;
  useTitel(`${a.titel}${tab === 'overleg' ? ', overleg' : tab === 'geschiedenis' ? ', geschiedenis' : ''} · Wiki`);
  const tabs: [Tab | null, string, string?][] = [[null, 'Artikel'], ['overleg', 'Overleg', open ? String(open) : undefined], ...(lezer ? [] : [['bewerken', 'Bewerken'] as [Tab, string]]), ['geschiedenis', 'Geschiedenis']];
  const kopieer = () => navigator.clipboard.writeText(`${location.origin}${tabHref(a.id)}`).then(() => meld('Link gekopieerd.'), () => meld('Kopiëren lukte niet. Neem het adres uit de adresbalk.'));
  return (
    <header className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-cine-fg-3"><Label>{a.type || 'Artikel'}</Label><span>Bijgewerkt op {wanneer(a.op)}</span>{a.andere_namen.length > 0 && <span>Ook bekend als {a.andere_namen.join(', ')}</span>}</p>
      <h2 id="wiki-artikel" className="font-disp text-[29px] leading-[1.12] font-semibold text-balance text-cine-fg md:text-[35px]">{a.titel}</h2>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <nav aria-label="Dit artikel" className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-[9px] border border-cine-line bg-cine-bg p-0.5">{tabs.map(([t, naam, n]) => <a key={naam} href={tabHref(a.id, t ?? undefined)} aria-current={t === tab ? 'page' : undefined} className={cn('inline-flex h-[32px] items-center gap-1.5 rounded-[7px] px-3.5 text-[13.5px] whitespace-nowrap text-cine-fg-3 outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent focus-visible:ring-inset', t === tab && 'bg-cine-surface-3 font-medium text-cine-fg')}>{t === 'bewerken' && <PenLine size={14} aria-hidden="true" />}{naam}{n && <span className="text-[12.5px] text-cine-fg-3 tabular-nums">{n}</span>}</a>)}</nav>
        <DropdownMenu><DropdownMenuTrigger asChild><Btn soort="kaal" className="niet-printen">Meer<ChevronDown aria-hidden="true" /></Btn></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[230px] border-cine-line-strong bg-cine-surface-2">
            <DropdownMenuItem onSelect={kopieer}><Link2 aria-hidden="true" />Kopieer de link</DropdownMenuItem><DropdownMenuItem onSelect={() => setTimeout(() => print(), 50)}><Printer aria-hidden="true" />Print of bewaar als PDF</DropdownMenuItem>
            <DropdownMenuItem asChild><a href={wikiHref('okf', { bestand: `${a.id}.md` })}><FileText aria-hidden="true" />Bekijk als OKF</a></DropdownMenuItem><DropdownMenuItem asChild><a href={wikiHref('graaf', { artikel: a.id })}><Waypoints aria-hidden="true" />Bekijk in de graaf</a></DropdownMenuItem>
            {!lezer && <DropdownMenuItem asChild><a href={assistentHref(`Welke bevindingen over ${a.titel} ontbreken nog in het wiki-artikel "${a.titel}"? Schrijf een aanvulling.`)}><MessagesSquare aria-hidden="true" />Laat de assistent aanvullen</a></DropdownMenuItem>}
          </DropdownMenuContent></DropdownMenu>
      </div>
    </header>
  );
}

function Leesblad({ a, actief, nieuw }: { a: Artikel; actief?: Zin; nieuw?: string }) {
  const { w, lezer } = useWiki(), [ref, breed] = useBreed<HTMLDivElement>(880), [bewerk, zetBewerk] = useState<'zin' | 'meld' | null>(null), nummer = useMemo(() => nummers(a), [a]), zinnen = zinnenVan(a), deels = zinnen.filter(z => z.stand === 'deels'), wachten = w.voorstellen.filter(v => v.paginas.includes(a.id));
  const erbij = !actief && !!nieuw && !lezer, open = !!actief || erbij;
  useEffect(() => { zetBewerk(null); }, [actief?.id]);
  const kies = (id: string | null) => updateQuery({ zin: id, nieuw: null, artikel: a.id }, { replace: true });
  const dicht = () => { const id = actief?.id; zetBewerk(null); kies(null); if (id) requestAnimationFrame(() => document.getElementById(`noot-${id}`)?.focus({ preventScroll: true })); };
  const naarZin = (id: string) => { kies(id); requestAnimationFrame(() => document.querySelector(`[data-zin="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })); };
  useEffect(() => { if (actief) document.querySelector(`[data-zin="${CSS.escape(actief.id)}"]`)?.scrollIntoView({ block: 'nearest' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog],dialog[open],[data-slot=hover-card-content]')) { if (bewerk) zetBewerk(null); else dicht(); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const paneel = !open ? null : (
    <Vlak className="relative" aria-label={actief ? 'Deze zin' : 'Nieuwe zin'}>
      <button type="button" className="icoonknop absolute! top-2.5 right-2.5" aria-label="Sluit" onClick={dicht}><X size={17} aria-hidden="true" /></button>
      {actief ? (bewerk === 'meld' ? <Meld zin={actief} sluit={() => zetBewerk(null)} /> : bewerk ? <Bewerker key={actief.id} artikel={a} zin={actief} sluit={() => zetBewerk(null)} /> : <DezeZin a={a} z={actief} doe={zetBewerk} />)
        : <Bewerker key={nieuw} artikel={a} sectie={a.secties.filter(s => s.kop).at(-1)} begin={nieuw} sluit={dicht} />}
    </Vlak>
  );
  const gezien = new Set<string>(), sectieVan = actief ? a.secties.find(s => s.zinnen.includes(actief)) : erbij ? a.secties.at(-1) : undefined;
  const na = (s: Sectie) => {
    const strijd = w.tegenspraken.filter(t => !gezien.has(t.id) && s.zinnen.some(z => z.claims.some(c => t.voor.includes(c) || t.tegen.includes(c))));
    strijd.forEach(t => gezien.add(t.id));
    return <>{!breed && open && sectieVan === s && <div className="mt-4">{paneel}</div>}{strijd.map(t => <Strijd key={t.id} t={t} />)}</>;
  };
  return (
    <div ref={ref} className={cn('grid items-start gap-x-10 gap-y-6', breed && (open ? 'grid-cols-[minmax(0,1fr)_minmax(320px,390px)]' : 'grid-cols-[minmax(0,1fr)_250px]'))}>
      <article className="min-w-0" aria-labelledby="wiki-artikel">
        {wachten.map(v => <p key={v.id} className="niet-printen mb-4 max-w-[70ch] rounded-[10px] border border-cine-line bg-cine-surface px-4 py-2.5 text-[14px]">{v.zelf ? 'Uw voorstel' : `Een voorstel van ${v.door}`} voor dit artikel wacht op een beoordelaar. <a href={wikiHref('beoordelen', { voorstel: v.id, beeld: 'pagina' })}>Bekijk het artikel met de wijziging</a></p>)}
        {a.beschrijving && <p className="mb-6 max-w-[62ch] text-[18px] leading-relaxed text-cine-fg-2">{a.beschrijving}</p>}
        {!breed && <Inhoudsopgave a={a} smal />}
        {deels.length > 0 && <button type="button" className="tekstknop niet-printen mb-4" onClick={() => naarZin(deels[0].id)}>{aantal(deels.length, 'zin is', 'zinnen zijn')} deels gedekt door de bron</button>}
        <Paginatekst a={a} l={{ nummer, aan: actief?.id, kies }} na={na} bij={s => !lezer && <a className="tekstknop niet-printen ml-auto shrink-0" href={tabHref(a.id, 'bewerken', { sectie: s.orde })} aria-label={`Bewerk ${s.kop}`}>Bewerk</a>} />
        {!zinnen.length && <Leeg className="mb-6"><p>Dit artikel heeft nog geen tekst.</p>{!lezer && <LinkKnop soort="hoofd" href={tabHref(a.id, 'bewerken')}>Schrijf de eerste zin</LinkKnop>}</Leeg>}
        <Bronnenlijst a={a} nummer={nummer} kies={naarZin} />
        {a.categorieen.length > 0 && <p className="flex flex-wrap items-center gap-2 border-t border-cine-line pt-4 text-[13px] text-cine-fg-3">Categorieën <span className="chips">{a.categorieen.map(c => <a key={c} className="chip" href={wikiHref('artikelen', { categorie: c })}>{c}</a>)}</span></p>}
      </article>
      {breed && open ? <aside className="sticky top-[72px] max-h-[calc(100dvh-88px)] overflow-y-auto">{paneel}</aside> : <Zijkant a={a} breed={breed} />}
    </div>
  );
}

/** Koppen van het artikel. De kop die in beeld staat, is gemarkeerd. */
function Inhoudsopgave({ a, smal = false }: { a: Artikel; smal?: boolean }) {
  const l = [...leesKoppen(a).map(s => ({ id: kopId(s), naam: s.kop, diep: s.niveau > 2 })), ...(zinnenVan(a).some(z => z.claims.length) ? [{ id: 'kop-bronnen', naam: 'Bronnen', diep: false }] : [])], [nu, zet] = useState('');
  useEffect(() => {
    if (smal) return;
    const kijk = () => zet(l.filter(x => (document.getElementById(x.id)?.getBoundingClientRect().top ?? 1e6) < 140).at(-1)?.id ?? '');
    kijk(); addEventListener('scroll', kijk, { passive: true }); return () => removeEventListener('scroll', kijk);
  }, [a, smal]); // eslint-disable-line react-hooks/exhaustive-deps
  if (l.length < 2) return null;
  const lijst = <ol className="flex flex-col">{l.map(x => <li key={x.id}><a href={`#${x.id}`} aria-current={nu === x.id ? 'location' : undefined} className={cn('block border-l-2 border-cine-line py-1 pl-3 text-[13.5px] leading-snug text-cine-fg-2 hover:text-cine-fg', x.diep && 'pl-6 text-[13px]', nu === x.id && 'border-cine-accent font-medium text-cine-fg')}>{x.naam}</a></li>)}</ol>;
  return smal ? <details className="niet-printen mb-6 rounded-[10px] border border-cine-line bg-cine-surface px-4 py-2.5"><summary>Op deze pagina</summary><div className="mt-2.5">{lijst}</div></details> : <nav aria-label="Op deze pagina" className="flex flex-col gap-2"><h3 className="text-[13px] font-semibold text-cine-fg">Op deze pagina</h3>{lijst}</nav>;
}
function Zijkant({ a, breed }: { a: Artikel; breed: boolean }) {
  const { w } = useWiki(), relaties = w.relaties.filter(r => r.van === a.id || r.naar === a.id), hierheen = w.paginas.filter(p => p.id !== a.id && zinnenVan(p).some(z => z.tekst.includes(`](${a.id})`)));
  const Deel = ({ kop, children }: { kop: string; children: React.ReactNode }) => <section className="flex flex-col gap-2"><h3 className="text-[13px] font-semibold text-cine-fg">{kop}</h3>{children}</section>;
  return (
    <aside className={cn('niet-printen flex min-w-0 flex-col gap-6 text-[13.5px]', breed ? 'sticky top-[76px] max-h-[calc(100dvh-92px)] overflow-y-auto pb-4 [scrollbar-width:thin]' : 'border-t border-cine-line pt-5')}>
      {breed && <Inhoudsopgave a={a} />}
      {relaties.length > 0 && <Deel kop="Verbanden"><ul className="compact">{relaties.map(r => <li key={r.id}><span className="text-cine-fg-2">{r.van === a.id ? <>{hoofd(r.soort)} <ArtikelLink id={r.naar} /></> : <><ArtikelLink id={r.van} /> {r.soort} dit onderwerp</>}</span></li>)}</ul></Deel>}
      {hierheen.length > 0 && <Deel kop="Verwijzen hiernaar"><ul className="compact">{hierheen.map(p => <li key={p.id}><span><ArtikelLink id={p.id} /></span></li>)}</ul></Deel>}
      {w.begrippen[a.id]?.length > 0 && <Deel kop="Begrippen in Scholar"><span className="chips">{w.begrippen[a.id].map(b => <a key={b.id} className="chip" href={begripHref(b.id)}>{b.nl}</a>)}</span></Deel>}
    </aside>
  );
}

function DezeZin({ a, z, doe }: { a: Artikel; z: Zin; doe: (d: 'zin' | 'meld') => void }) {
  const { w, lezer } = useWiki(), kop = useRef<HTMLHeadingElement>(null), strijd = w.tegenspraken.filter(t => z.claims.some(c => t.voor.includes(c) || t.tegen.includes(c))), wacht = lezer ? [] : w.voorstellen.filter(v => v.delen.some(d => d.soort === 'zin' && d.plek === z.id)), over = draden(w, a.id).filter(d => d.begin.over === 'zin' && d.begin.plek === z.id && !d.begin.gesloten);
  useEffect(() => { kop.current?.focus({ preventScroll: true }); }, [z.id]);
  return (
    <div className="flex flex-col gap-4">
      <h3 ref={kop} tabIndex={-1} className="pr-9 text-[15px] font-semibold outline-none">Deze zin</h3>
      {z.eigen ? <Regel toon="neutraal" kop="Eigen tekst van de redactie">Deze zin rust niet op een publicatie. Zij noemt daarom geen getallen, en een beoordelaar heeft haar gelezen.</Regel>
        : z.stand === 'gecontroleerd' ? <Regel toon="goed" kop="Het citaat dekt deze zin">De keurder zag alleen de zin en het citaat. Dat zegt niet of de bron zelf gelijk heeft.</Regel>
        : z.stand === 'mens' ? <Regel toon="goed" kop={`${z.door} las het citaat en keurde deze zin goed`}>{z.toelichting ? `De keurder zei: ${z.toelichting}` : null}</Regel>
        : z.stand === 'deels' ? <Regel toon="let" kop="Het citaat dekt deze zin deels">{z.toelichting}</Regel> : <Regel toon="neutraal" kop="Geteld in de graaf">Niemand schreef dit getal. Het verandert mee als er een artikel bij komt.</Regel>}
      {z.claims.map(c => <Citaat key={c} id={c} />)}
      {strijd.map(t => <Regel key={t.id} toon="let" kop={t.stand === 'open' ? 'Een andere bron zegt iets anders' : 'Een nieuwere uitgave zegt iets anders'}>{t.vraag} {t.uitleg}</Regel>)}
      <p className="text-[13px] text-cine-fg-3">Goedgekeurd door {z.door} op {wanneer(z.op)}. Voorgesteld door {z.van}.</p>
      {wacht.map(v => <p key={v.id} className="text-[13px] text-cine-fg-3">Een voorstel van {v.door} wacht op een beoordelaar. <a href={wikiHref('beoordelen', { voorstel: v.id })}>Bekijk het voorstel</a></p>)}
      {over.length > 0 && <p className="text-[13px] text-cine-fg-3">{aantal(over.length, 'open vraag', 'open vragen')} over deze zin. <a href={tabHref(a.id, 'overleg')}>Naar het overleg</a></p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{!z.reeks && !lezer && (z.eigen ? <LinkKnop soort="hoofd" href={tabHref(a.id, 'bewerken', { bij: z.id })}><PenLine aria-hidden="true" />Bewerk in het artikel</LinkKnop> : <Btn soort="hoofd" onClick={() => doe('zin')}><PenLine aria-hidden="true" />Verbeter deze zin</Btn>)}
        {lezer ? <Btn onClick={() => doe('meld')}><MessagesSquare aria-hidden="true" />Klopt dit niet?</Btn> : <button type="button" className="tekstknop" onClick={() => doe('meld')}>Stel een vraag hierover</button>}</div>
    </div>
  );
}
function Meld({ zin, sluit }: { zin: Zin; sluit: () => void }) {
  const { doe, bezig, lezer } = useWiki(), [t, zet] = useState(''), meld = useMelding();
  return (
    <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); if (!t.trim()) return meld('Schrijf eerst wat er niet klopt.'); void doe('/meldingen', { zin: zin.id, tekst: t.trim() }, () => { meld('Verstuurd. Een redacteur kijkt ernaar.'); sluit(); }); }}>
      <h3 className="pr-9 text-[15px] font-semibold">{lezer ? 'Wat klopt er niet?' : 'Uw vraag over deze zin'}</h3><p className="text-[14px] text-cine-fg-2">{kaal(zin.tekst)}</p>
      <label className="veld">Uw opmerking<textarea className={vak} rows={4} maxLength={2000} autoFocus value={t} onChange={e => zet(e.target.value)} /></label>
      <div className="flex gap-2"><Btn type="submit" soort="hoofd" disabled={bezig}>Verstuur</Btn><Btn onClick={sluit}>Annuleer</Btn></div><p className="text-[13px] text-cine-fg-3">Uw opmerking komt op de overlegpagina van dit artikel. U verandert de tekst niet zelf.</p>
    </form>
  );
}
function Strijd({ t }: { t: Tegenspraak }) {
  const { w } = useWiki();
  return (
    <details className="mt-4 max-w-[76ch] rounded-[10px] border border-cine-warning/45 bg-(--amber-vlak) px-4 py-3">
      <summary className="leading-snug!"><strong className="font-semibold text-cine-fg">{t.stand === 'open' ? 'De bronnen verschillen.' : 'Een nieuwere uitgave zegt iets anders.'}</strong> {t.vraag}<span className="mt-1 block font-normal text-cine-fg-2">{t.uitleg}</span></summary>
      <div className="mt-3 grid gap-4 md:grid-cols-2">{([[t.labels[0], t.voor], [t.labels[1], t.tegen]] as const).map(([naam, cs], i) => <div key={i} className="min-w-0"><h4>{naam}</h4><p className="mb-2 text-[13px] text-cine-fg-3">{aantal(cs.length, 'citaat', 'citaten')} uit {aantal(new Set(cs.map(c => w.claims[c]?.groep)).size, 'onafhankelijke bron', 'onafhankelijke bronnen')}</p><div className="flex flex-col gap-3">{cs.map(c => <Citaat key={c} id={c} kort />)}</div></div>)}</div>
    </details>
  );
}
