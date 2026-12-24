// Vertalen op de pagina. Elke tekst uit een bron staat in <T>; een <VertaalGroep> bundelt teksten die bij elkaar horen onder één knop.
// De keuze in de kop geldt voor alles; een knop bij een kaart gaat daarboven. Het origineel blijft altijd één klik weg.
import { Languages, LoaderCircle, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@indentia/ui/primitives/dropdown-menu';
import { ander, isVertaalbaar, raadTaal, TAALNAAM, type Taal } from '../shared/taal.ts';
import type { Vertaling } from '../shared/types.ts';
import { api } from './api.ts';
import { useSessie } from './sessie.ts';
import { MAAKSEL } from '../shared/duiding.ts';
import { Duidlabel } from './duid.tsx';
import { cn } from './ui.tsx';

export type Keus = Taal | 'origineel';
type Post = 'bezig' | 'fout' | Vertaling;

// ---- De winkel: wat er al vertaald is, gedeeld door de hele app
const winkel = new Map<string, Post>(), luister = new Set<() => void>();
let versie = 0, aan = false, modus: Keus = 'origineel', melding = '';
try { const m = sessionStorage.getItem('scholar-taal'); if (m === 'nl' || m === 'en') modus = m; } catch { /* alleen gemak */ }
const roep = () => { versie++; for (const f of luister) f(); };
const abonneer = (f: () => void) => { luister.add(f); return () => { luister.delete(f); }; };
const useWinkel = () => useSyncExternalStore(abonneer, () => versie);
export const zetVertalen = (v: boolean) => { if (aan !== v) { aan = v; roep(); } };
function zetModus(k: Keus) { modus = k; try { sessionStorage.setItem('scholar-taal', k); } catch { /* alleen gemak */ } roep(); }

const S = (naar: Taal, t: string) => `${naar}\n${t}`;
const rij: Record<Taal, Set<string>> = { nl: new Set(), en: new Set() };
let klok: ReturnType<typeof setTimeout> | undefined, bezig = 0;
const wachtend: (() => Promise<void>)[] = [];
/** Zet teksten in de rij. Alles wat in hetzelfde ogenblik gevraagd wordt, gaat samen; kleine pakketten zodat het eerste snel verschijnt. */
function vraag(teksten: Iterable<string>, naar: Taal, opnieuw = false) {
  let nieuw = false;
  for (const t of teksten) { const p = winkel.get(S(naar, t)); if (p === undefined || (opnieuw && p === 'fout')) { winkel.set(S(naar, t), 'bezig'); rij[naar].add(t); nieuw = true; } }
  if (!nieuw) return;
  roep();
  klok ??= setTimeout(() => {
    klok = undefined;
    for (const n of ['nl', 'en'] as const) {
      let pak: string[] = [], tel = 0;
      const klaar = () => { if (pak.length) { const p = pak; wachtend.push(() => haal(p, n)); } pak = []; tel = 0; };
      for (const t of rij[n]) { if (pak.length >= 24 || (tel && tel + t.length > 4500)) klaar(); pak.push(t); tel += t.length; }
      klaar(); rij[n].clear();
    }
    werk();
  }, 25);
}
function werk() { while (bezig < 4 && wachtend.length) { bezig++; void wachtend.shift()!().finally(() => { bezig--; werk(); }); } }
async function haal(teksten: string[], naar: Taal) {
  try {
    const { vertalingen } = await api<{ vertalingen: (Vertaling | null)[] }>('/vertaal', { body: { naar, teksten } });
    teksten.forEach((t, i) => winkel.set(S(naar, t), vertalingen[i] ?? 'fout')); melding = '';
  } catch (e) { for (const t of teksten) winkel.set(S(naar, t), 'fout'); melding = (e as Error).message; }
  roep();
}

// ---- Teksten die bij elkaar horen
interface Deel { t: string; bron: Taal }
class Groep {
  readonly delen = new Map<string, Deel[]>();
  #keus: { k: Keus; bij: Keus } | undefined;
  /** Een andere keuze in de kop wist de keuze van de knop. */
  get keus(): Keus { return this.#keus?.bij === modus ? this.#keus.k : modus; }
  zet(k: Keus) { this.#keus = { k, bij: modus }; roep(); }
  // Alleen de knop kijkt naar welke teksten er zijn. Een rapport heeft er duizenden; die melden zich samen, in één keer.
  #kijkers = new Set<() => void>(); #stand = 0; #wacht = false;
  volg = (f: () => void) => { this.#kijkers.add(f); return () => { this.#kijkers.delete(f); }; };
  stand = () => this.#stand;
  meld(id: string, d: Deel[]) {
    this.delen.set(id, d);
    if (this.#wacht) return;
    this.#wacht = true; queueMicrotask(() => { this.#wacht = false; this.#stand++; for (const f of this.#kijkers) f(); });
  }
  weg(id: string) { this.delen.delete(id); }
}
const Bij = createContext<Groep | null>(null);
const LEEG = { volg: () => () => {}, stand: () => 0 };
export function VertaalGroep({ children }: { children: ReactNode }) {
  const [g] = useState(() => new Groep());
  return <Bij.Provider value={g}>{children}</Bij.Provider>;
}

/** Waar dit aan staat, vraagt niemand een vertaling aan: een bladzijde die nog niet in de buurt van het beeld is. */
export const Rust = createContext(false);

const talen = new Map<string, Taal | undefined>();
function taalVan(t: string, terugval?: string): Taal | undefined {
  const k = `${terugval ?? ''}\n${t}`;
  if (!talen.has(k)) { if (talen.size > 20_000) talen.clear(); talen.set(k, isVertaalbaar(t) ? raadTaal(t, terugval) : undefined); }
  return talen.get(k);
}
export interface Vertaalde { tekst: string; taal?: string; vertaald: boolean; bezig: boolean }
/** Geeft een functie die een tekst teruggeeft in de gekozen taal, of het origineel zolang er geen vertaling is. */
export function useVertaler(standaard?: string): (t: string, taal?: string) => Vertaalde {
  useWinkel();
  const g = useContext(Bij), rust = useContext(Rust), id = useId(), keus = g ? g.keus : modus, nu: Deel[] = [], vorige = useRef('');
  useEffect(() => {
    const s = nu.map(d => d.bron + d.t).join('\u0001');
    if (g && s !== vorige.current) { vorige.current = s; g.meld(id, nu); }
    if (aan && !rust && keus !== 'origineel') vraag(nu.filter(d => d.bron !== keus).map(d => d.t), keus);
  });
  useEffect(() => () => { vorige.current = ''; g?.weg(id); }, [g, id]);
  return (t, taal = standaard) => {
    const bron = t ? taalVan(t, taal) : undefined;
    if (!bron) return { tekst: t, taal, vertaald: false, bezig: false };
    nu.push({ t, bron });
    const p = aan && keus !== 'origineel' && keus !== bron ? winkel.get(S(keus, t)) : undefined;
    return typeof p === 'object' ? { tekst: p.tekst, taal: keus, vertaald: true, bezig: false } : { tekst: t, taal: bron, vertaald: false, bezig: p === 'bezig' };
  };
}
/** De taal die de lezer hier koos, voor teksten waarvan beide talen al bekend zijn. */
export function useKeus(): Keus { useWinkel(); const g = useContext(Bij); return aan ? g?.keus ?? modus : 'origineel'; }
/** Markdown alinea voor alinea vertaald, zodat koppen, lijsten, tabellen en verwijzingen blijven staan. */
export function useVertaaldeMarkdown(tekst: string, taal?: string): string {
  const v = useVertaler(taal), doe = (t: string) => { const k = t.trim(); return k ? t.replace(k, () => v(k).tekst) : t; };
  return tekst.split(/(\n[ \t]*\n)/).map(d => {
    if (/^\s*(```|<!--|!\[|\$\$)/.test(d)) return d;
    if (!/^\s*\|/m.test(d)) return doe(d);
    return d.split('\n').map(r => (!/^\s*\|/.test(r) ? doe(r) : /^[\s|:-]+$/.test(r) ? r : r.split(/(?<!\\)(\|)/).map(c => (c === '|' ? c : doe(c).replace(/\n/g, ' '))).join(''))).join('\n');
  }).join('');
}
/** Een tekst uit een bron. `toon` is een rijkere weergave van het origineel, zoals met gemarkeerde zoekwoorden; `maak` doet dat voor de vertaling. */
export function T({ t, taal, toon, maak }: { t: string; taal?: string; toon?: ReactNode; maak?: (t: string) => ReactNode }) {
  const v = useVertaler(taal)(t);
  return <span lang={v.taal} data-vertaald={v.vertaald || undefined} className={v.bezig ? 'wordt-vertaald' : undefined}>{v.vertaald ? maak?.(v.tekst) ?? v.tekst : toon ?? maak?.(t) ?? t}</span>;
}

// ---- Knoppen
/** De knop van de groep waar hij in staat. Zonder tekst om te vertalen is hij er niet. */
export function VertaalKnop({ klein = false, wat, className }: { /** alleen het pictogram */ klein?: boolean; /** waar de knop over gaat, voor de naam */ wat?: string; className?: string }) {
  useWinkel();
  const g = useContext(Bij);
  useSyncExternalStore((g ?? LEEG).volg, (g ?? LEEG).stand);
  if (!g || !aan) return null;
  const delen = [...g.delen.values()].flat(), som = (t: Taal) => delen.reduce((n, d) => n + (d.bron === t ? d.t.length : 0), 0);
  if (!delen.length) return null;
  const doel = ander(som('nl') > som('en') ? 'nl' : 'en'), keus = g.keus, nu = keus === 'origineel' ? [] : delen.filter(d => d.bron !== keus).map(d => winkel.get(S(keus, d.t)));
  const laden = nu.some(p => p === 'bezig'), fout = nu.some(p => p === 'fout'), op = nu.flatMap(p => (typeof p === 'object' && p.let_op ? [p.let_op] : []));
  const naam = nu.length ? 'Toon origineel' : `Vertaal naar ${TAALNAAM[doel]}`, Icoon = laden ? LoaderCircle : nu.length ? RotateCcw : Languages;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2.5 gap-y-1', className)}>
      <button type="button" className={klein ? 'icoonknop klein' : 'tekstknop'} title={klein ? naam : undefined} aria-label={klein || wat ? `${wat ? `${wat}: ` : ''}${naam.toLowerCase()}` : undefined} onClick={() => g.zet(nu.length ? 'origineel' : doel)}><Icoon size={14} aria-hidden="true" className={laden ? 'animate-spin motion-reduce:animate-none' : undefined} />{!klein && (laden ? 'Vertalen…' : naam)}</button>
      {nu.length > 0 && !laden && !fout && <Duidlabel d={MAAKSEL.vertaling} toon="leeg"><Sparkles aria-hidden="true" />{klein ? 'vertaald' : 'machinevertaling'}</Duidlabel>}
      {op.length > 0 && <Duidlabel d={MAAKSEL.getallen} toon="amber"><TriangleAlert aria-hidden="true" />getallen nakijken</Duidlabel>}
      {fout && !laden && <button type="button" className="tekstknop fout" title={melding || undefined} onClick={() => { if (keus !== 'origineel') vraag(delen.filter(d => d.bron !== keus).map(d => d.t), keus, true); }}><TriangleAlert size={14} aria-hidden="true" />Niet alles vertaald, probeer opnieuw</button>}
      <span className="sr-only" role="status">{laden ? 'Bezig met vertalen' : nu.length ? 'Vertaald' : ''}</span>
    </span>
  );
}
/** Eén tekst met een eigen knopje erachter. */
export const Los = ({ t, taal, wat }: { t: string; taal?: string; wat?: string }) => <VertaalGroep><T t={t} taal={taal} /> <VertaalKnop klein wat={wat} /></VertaalGroep>;

const KEUZES: [Keus, string, string][] = [['origineel', 'Origineel', 'Zoals het in de bron staat'], ['nl', 'Nederlands', 'Engelse teksten vertalen'], ['en', 'Engels', 'Nederlandse teksten vertalen']];
/** In de kop: alle teksten op elke pagina in één taal, tot u iets anders kiest of het tabblad sluit. */
export function TaalMenu() {
  const { eigenModel } = useSessie();
  useWinkel();
  const druk = useMemo(() => [...winkel.values()].some(p => p === 'bezig'), [versie]); // eslint-disable-line
  if (!aan) return null;
  const nu = KEUZES.find(k => k[0] === modus)!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Taal van de teksten: ${nu[1]}`} title="Teksten uit de bronnen vertalen" className={cn('flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[8px] border border-cine-line-strong bg-cine-surface px-2.5 text-[13.5px] text-cine-fg-2 outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent', modus !== 'origineel' && 'border-cine-accent text-cine-accent')}>
        {druk ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Languages className="size-4" aria-hidden="true" />}<span className="max-lg:hidden">{modus === 'origineel' ? 'Vertaal' : nu[1]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[270px] border-cine-line-strong bg-cine-surface-2">
        <p className="px-2 pt-1.5 pb-1 text-[12.5px] text-cine-fg-3">Teksten uit de bronnen tonen in</p>
        <DropdownMenuRadioGroup value={modus} onValueChange={v => zetModus(v as Keus)}>{KEUZES.map(([k, naam, uitleg]) => <DropdownMenuRadioItem key={k} value={k} className="cursor-pointer items-start py-2"><span><span className="block text-[14px] text-cine-fg">{naam}</span><span className="block text-[12.5px] text-cine-fg-3">{uitleg}</span></span></DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
        <p className="border-t border-cine-line px-2 pt-2 pb-1.5 text-[12.5px] leading-normal text-cine-fg-3">{eigenModel ? 'Het taalmodel van uw organisatie vertaalt.' : 'Een taalmodel in de cloud vertaalt.'} Knoppen en uitleg van Scholar blijven Nederlands.</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
