// De schil: platformkop van Indentia, zijbalk met de onderdelen, menu op smalle schermen en ⌘K.
import { Bookmark, BookOpen, BookOpenCheck, Braces, FileInput, Files, Gauge, GraduationCap, House, Menu, MessagesSquare, Route, Scale, Search, Share2, Sparkles, Target, Waypoints } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { IndentiaShell, useShellTheme } from '@indentia/ui/shell';
import { CinematicTheme, WorkbenchRail } from '@indentia/ui/ops/cinematic/core';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@indentia/ui/primitives/command';
import { PortalContainerProvider } from '@indentia/ui/primitives/portal-container';
import { Sheet, SheetContent, SheetTitle } from '@indentia/ui/primitives/sheet';
import { TooltipProvider } from '@indentia/ui/primitives/tooltip';
import type { Sessie } from '../shared/types.ts';
import { AanmeldKnop } from './aanmelden.tsx';
import { suggestieHref, SUGGESTIE, useSuggesties } from './delen.tsx';
import { basePath, href, navigate } from './router.ts';
import { DISPLAY, FONT, GRAFIET, MONO, PAPIER } from './thema/palet.ts';
import { cn } from './ui.tsx';
import { TaalMenu } from './vertaal.tsx';

interface Punt { naam: string; pad: string; bij: string[]; icoon: ReactNode; wat: string }
export const NAV: [string, Punt[]][] = [
  ['', [{ naam: 'Begin', pad: '/', bij: ['/'], icoon: <House />, wat: 'overzicht' }, { naam: 'Assistent', pad: '/assistent', bij: ['/assistent'], icoon: <MessagesSquare />, wat: 'vraag uitzoeken grafiek rapport gesprekken' }]],
  ['Zoeken', [{ naam: 'Publicaties', pad: '/zoeken', bij: ['/zoeken', '/werk', '/document', '/doclang', '/auteur'], icoon: <Search />, wat: 'zoeken rapporten auteurs' }, { naam: 'Begrippen', pad: '/begrippen', bij: ['/begrippen', '/begrip'], icoon: <BookOpen />, wat: 'definities termen woordenlijst lexicon' }, { naam: 'Metadata', pad: '/metadata', bij: ['/metadata'], icoon: <Files />, wat: 'velden titel opdrachtgever lexicon' }]],
  ['Wegen', [{ naam: 'Stellingen', pad: '/stellingen', bij: ['/stellingen', '/stelling'], icoon: <Scale />, wat: 'bewijs voor tegen toetsen' }, { naam: 'Samenhang', pad: '/samenhang', bij: ['/samenhang'], icoon: <Waypoints />, wat: 'graaf verbanden tussen publicaties netwerk' }, { naam: 'Effecten', pad: '/effecten', bij: ['/effecten'], icoon: <Target />, wat: 'effectketen keten hypothese aanname maatregel doel publicaties' }]],
  ['Opschrijven', [{ naam: 'Wiki', pad: '/wiki', bij: ['/wiki'], icoon: <BookOpenCheck />, wat: 'artikelen citaten beoordelen okf voorstel' }]],
  ['Eigen werk', [{ naam: 'Uitlezen', pad: '/uitlezen', bij: ['/uitlezen'], icoon: <FileInput />, wat: 'eigen document pdf begrippen metadata' }, { naam: 'Samenvattingen', pad: '/samenvatting', bij: ['/samenvatting'], icoon: <Sparkles />, wat: 'samenvatten ai reeks publicaties vergelijken' }, { naam: 'Bibliotheek', pad: '/bibliotheek', bij: ['/bibliotheek'], icoon: <Bookmark />, wat: 'bewaard labels notities' }]],
  ['Onder de motorkap', [{ naam: 'Ontologie', pad: '/ontologie', bij: ['/ontologie'], icoon: <Share2 />, wat: 'model sparql graaf' }, { naam: 'RDF-bladeraar', pad: '/bron', bij: ['/bron'], icoon: <Braces />, wat: 'rdf iri turtle json-ld tripel linked data' }, { naam: 'Zekerheid', pad: '/zekerheid', bij: ['/zekerheid'], icoon: <Gauge />, wat: 'percentage betrouwbaar kans gemeten' }, { naam: 'Herkomst', pad: '/herkomst', bij: ['/herkomst'], icoon: <Route />, wat: 'bron brons zilver goud google scholar' }]],
];
/** De wiki staat alleen in het menu als de server haar aanbiedt. */
const navVan = (s: Sessie | null) => NAV.filter(([g]) => g !== 'Opschrijven' || s?.wiki);
const EERSTE = new Map(NAV.filter(([g]) => g).map(([g, p]) => [p[0].pad, g]));

function Zoekvenster({ open, zet, nav }: { open: boolean; zet: (o: boolean) => void; nav: typeof NAV }) {
  const [q, zetQ] = useState(''), sug = useSuggesties(q, open), ga = (naar: string) => { zet(false); zetQ(''); navigate(naar); }, t = q.trim();
  return (
    <CommandDialog open={open} onOpenChange={o => { zet(o); if (!o) zetQ(''); }} title="Zoek of ga naar" description="Zoek in Scholar of ga naar een onderdeel" className="border-cine-line-strong bg-cine-surface-2 sm:max-w-[600px]" showCloseButton={false}>
      <CommandInput value={q} onValueChange={zetQ} placeholder="Zoek een onderwerp, begrip, auteur of onderdeel" />
      <CommandList className="max-h-[440px]">
        <CommandEmpty>Niets gevonden.</CommandEmpty>
        {t && <CommandGroup heading="Zoeken" forceMount><CommandItem forceMount value={`zoek publicaties ${t}`} onSelect={() => ga(href('/zoeken', { q: t }))}><Search />Zoek “{t}” in de publicaties</CommandItem><CommandItem forceMount value={`vraag assistent ${t}`} onSelect={() => ga(href('/assistent', { vraag: t }))}><MessagesSquare />Leg “{t}” voor aan de assistent</CommandItem></CommandGroup>}
        {sug.length > 0 && <CommandGroup heading="Gevonden" forceMount>{sug.map(s => <CommandItem forceMount key={s.soort + s.id} value={`${s.soort} ${s.id} ${s.tekst}`} onSelect={() => ga(suggestieHref(s))}>{s.soort === 'auteur' ? <GraduationCap /> : <BookOpen />}{s.tekst}<span className="ml-auto truncate pl-4 text-[12.5px] text-cine-fg-3">{SUGGESTIE[s.soort]}{s.extra ? ` · ${s.extra}` : ''}</span></CommandItem>)}</CommandGroup>}
        <CommandGroup heading="Ga naar">{nav.flatMap(([, p]) => p).map(p => <CommandItem key={p.pad} value={`ga naar ${p.naam} ${p.wat}`} onSelect={() => ga(href(p.pad))}>{p.icoon}{p.naam}</CommandItem>)}</CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

const GEEN: string[] = [];
const breed = () => { try { return localStorage.getItem('scholar-balk') !== '0'; } catch { return true; } };
export function Schil({ pad, sessie, children }: { pad: string; sessie: Sessie | null; children: ReactNode }) {
  const [thema, zetThema] = useShellTheme(), donker = thema === 'dark', [gast, zetGast] = useState<HTMLElement | null>(null), [menu, zetMenu] = useState(false), [zoek, zetZoek] = useState(false), [open, zetOpen] = useState(breed);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); zetZoek(o => !o); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  useEffect(() => zetMenu(false), [pad]);
  // Een bezoeker heeft geen menu met zijn naam en geen apps van het platform; daar wordt dan ook niet om gevraagd.
  // Op scholar.indentia.ai staat alleen Scholar: ook wie is aangemeld, ziet daar geen appmenu.
  const lid = !!sessie && !sessie.gast, eigen = !basePath, nav = navVan(sessie), mac = useMemo(() => /Mac|iPhone|iPad/.test(navigator.userAgent), []);
  const balk = (
    <WorkbenchRail ariaLabel="Onderdelen" brand={{ mark: 'S', name: 'Scholar' }} expanded={open} onExpandedChange={o => { zetOpen(o); try { localStorage.setItem('scholar-balk', o ? '1' : '0'); } catch { /* alleen gemak */ } }}
      items={nav.flatMap(([, p]) => p).map(p => ({ id: p.pad, label: p.naam, icon: p.icoon, href: href(p.pad), active: p.bij.includes(pad), dot: false }))}
      renderItem={(i, r) => <>{EERSTE.has(i.id) && <span className="rail-kop" aria-hidden="true">{EERSTE.get(i.id)}</span>}<a href={i.href} className={r.className} data-label={r.dataLabel} aria-label={i.label} aria-current={i.active ? 'page' : undefined}>{r.children}</a></>} />
  );
  return (
    <CinematicTheme palette={donker ? GRAFIET : PAPIER} scheme={donker ? 'dark' : 'light'} fontSans={FONT} fontMono={MONO} fontDisplay={DISPLAY} radius={10} className={cn('thema', donker && 'donker')}>
      <div ref={zetGast}><PortalContainerProvider container={gast}><TooltipProvider>
        <IndentiaShell appId="scholar" className={cn('scholar', (!lid || eigen) && 'zonder-apps')} product={{ name: 'Scholar', accent: 'cyan', icon: <GraduationCap size={13} aria-hidden="true" /> }} homeHref={href('/')} locale="nl" locales={['nl']} theme={thema} onThemeChange={zetThema} sidebar={balk}
          startSlot={<button type="button" aria-label="Menu" aria-expanded={menu} onClick={() => zetMenu(true)} className="grid size-9 cursor-pointer place-items-center rounded-[8px] text-cine-fg-2 outline-none hover:bg-cine-surface-3 focus-visible:ring-2 focus-visible:ring-cine-accent md:hidden"><Menu className="size-5" aria-hidden="true" /></button>}
          center={<div className="flex justify-center gap-2 max-md:justify-end"><button type="button" onClick={() => zetZoek(true)} aria-label="Zoek of ga naar" className="flex h-9 w-full max-w-[420px] cursor-pointer items-center gap-2 rounded-[8px] border border-cine-line-strong bg-cine-surface px-3 text-[13.5px] text-cine-fg-3 outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent max-md:w-9 max-md:justify-center max-md:border-0 max-md:bg-transparent max-md:px-0"><Search className="size-4 shrink-0" aria-hidden="true" /><span className="max-md:hidden">Zoek of ga naar</span><kbd className="ml-auto font-mono text-[12px] max-md:hidden">{mac ? '⌘K' : 'Ctrl K'}</kbd></button><TaalMenu /></div>}
          {...(lid ? { sessionOptions: { endpoint: `${basePath}/api/v1/sessie` }, ...(sessie.afmelden ? { logoutHref: sessie.afmelden } : {}), ...(eigen ? { contextEndpoints: GEEN } : {}) } : { sessionOptions: false as const, contextEndpoints: GEEN })} actions={sessie?.gast ? [<AanmeldKnop key="in" sessie={sessie} />] : []} notificationsEndpoint={false} notificationsLiveEvents={false}>
          <div className="inhoud">{children}</div>
        </IndentiaShell>
        <Sheet open={menu} onOpenChange={zetMenu}><SheetContent side="left" aria-describedby={undefined} className="w-[288px] overflow-y-auto border-cine-line bg-cine-bg p-3 pt-4"><SheetTitle className="font-disp flex items-center gap-2 px-3 pb-1 text-[18px] text-cine-fg"><Waypoints className="size-5 text-cine-accent" aria-hidden="true" />Scholar</SheetTitle>
          <nav aria-label="Onderdelen">{nav.map(([g, p]) => <div key={g || 'top'} className="mb-2">{g && <p className="px-3 pt-1 pb-1 text-[13px] text-cine-fg-3">{g}</p>}{p.map(x => <a key={x.pad} href={href(x.pad)} aria-current={x.bij.includes(pad) ? 'page' : undefined} onClick={() => zetMenu(false)} className={cn('flex h-11 items-center gap-3 rounded-[8px] px-3 text-[15px] text-cine-fg-2 [&_svg]:size-[18px]', x.bij.includes(pad) && 'bg-cine-surface-3 font-medium text-cine-fg')}>{x.icoon}{x.naam}</a>)}</div>)}</nav>
        </SheetContent></Sheet>
        <Zoekvenster open={zoek} zet={zetZoek} nav={nav} />
      </TooltipProvider></PortalContainerProvider></div>
    </CinematicTheme>
  );
}
