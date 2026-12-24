// AI-samenvattingen: de keuze van publicaties, het ophalen, en de weergave met bij elke zin zijn citaten.
import { Download, Equal, GitCompareArrows, ListChecks, LoaderCircle, Quote, RotateCcw, Save, Sparkles, Target, TriangleAlert, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@indentia/ui/primitives/popover';
import { meegenomen, paginas, samenMarkdown } from '../shared/samenvatting.ts';
import { MAX_REEKS, type SamenAntwoord, type SamenDeel, type Samenvatting, type SamenZin, type Steun, type WerkKort } from '../shared/types.ts';
import { api, ApiFout } from './api.ts';
import { Dialoog, Fout, getal, Kopieer, Uit, useMelding } from './delen.tsx';
import { buiten, documentHref, href, ketenUit, plekHref, werkHref } from './router.ts';
import { useSessie } from './sessie.ts';
import { MAAKSEL } from '../shared/duiding.ts';
import { Duidlabel } from './duid.tsx';
import { Btn, cn, invoer, LinkKnop } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

export const samenHref = (ids: readonly string[], let_?: string) => href('/samenvatting', { werken: ids.join(','), let: let_ });

// ---- De keuze: publicaties die de lezer samen wil laten samenvatten. Blijft staan zolang het tabblad open is.
interface Keus { aan: boolean; ids: string[]; wissel: (id: string) => void; wis: () => void }
const KeusContext = createContext<Keus>({ aan: false, ids: [], wissel: () => {}, wis: () => {} });
export const useKeusLijst = () => useContext(KeusContext);
const BEWAAR = 'scholar-reeks';
export function KeusLeverancier({ aan, children }: { aan: boolean; children: ReactNode }) {
  const [ids, zet] = useState<string[]>(() => { try { const l = JSON.parse(sessionStorage.getItem(BEWAAR) ?? '[]') as unknown; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string').slice(0, MAX_REEKS) : []; } catch { return []; } }), meld = useMelding();
  useEffect(() => { try { sessionStorage.setItem(BEWAAR, JSON.stringify(ids)); } catch { /* alleen gemak */ } }, [ids]);
  const wissel = useCallback((id: string) => zet(l => { if (l.includes(id)) return l.filter(x => x !== id); if (l.length >= MAX_REEKS) { meld(`U kunt hoogstens ${MAX_REEKS} publicaties tegelijk kiezen.`); return l; } return [...l, id]; }), [meld]);
  const waarde = useMemo(() => ({ aan, ids, wissel, wis: () => zet([]) }), [aan, ids, wissel]);
  return <KeusContext.Provider value={waarde}>{children}</KeusContext.Provider>;
}
export function KiesVakje({ werk }: { werk: WerkKort }) {
  const { aan, ids, wissel } = useKeusLijst();
  if (!aan) return null;
  const kan = !!werk.samen;
  return <label className={cn('kiesvak', !kan && 'niet')} title={kan ? 'Kies voor een samenvatting of effectketen van meer publicaties' : 'Niet te kiezen: alleen de titel is openbaar'}><input type="checkbox" checked={kan && ids.includes(werk.id)} disabled={!kan} onChange={() => wissel(werk.id)} /><span className="sr-only">Kies “{werk.titel}” voor een samenvatting of effectketen{kan ? '' : ', kan niet: alleen de titel is openbaar'}</span></label>;
}
/** Onderaan in beeld zodra er iets is gekozen. */
export function KeusBalk() {
  const { aan, ids, wis } = useKeusLijst(), n = ids.length;
  if (!aan || !n) return null;
  return (
    <div role="region" aria-label="Gekozen publicaties" className="keusbalk">
      <p className="mr-1 text-[14px] whitespace-nowrap text-cine-fg" role="status"><strong className="font-semibold tabular-nums">{n}</strong> <span className="max-sm:sr-only">{n === 1 ? 'publicatie' : 'publicaties'}</span> gekozen</p>
      <LinkKnop soort="hoofd" href={samenHref(ids)}><Sparkles aria-hidden="true" />Vat samen</LinkKnop>
      <LinkKnop href={ketenUit(ids)}><Target aria-hidden="true" />Effectketen</LinkKnop>
      <button type="button" className="icoonknop" aria-label="Keuze wissen" title="Keuze wissen" onClick={wis}><X aria-hidden="true" /></button>
    </div>
  );
}
/** Vat een lijst op het scherm in één keer samen, of maakt er een effectketen uit. */
export function ReeksKnop({ werken, let: accent, className }: { werken: readonly WerkKort[]; let?: string; className?: string }) {
  const { aan } = useKeusLijst(), kan = werken.filter(w => w.samen).slice(0, MAX_REEKS), ids = kan.map(w => w.id);
  if (!aan || kan.length < 2) return null;
  const over = kan.length < werken.length ? `Van ${werken.length - kan.length} publicaties in deze lijst is alleen de titel openbaar; die doen niet mee.` : undefined;
  return <span className={cn('flex flex-wrap items-center gap-x-1', className)}><a className="tekstknop px-2" href={samenHref(ids, accent)} title={over}><Sparkles size={14} aria-hidden="true" />Vat deze {kan.length} samen</a><a className="tekstknop px-2" href={ketenUit(ids, accent)} title={over}><Target size={14} aria-hidden="true" />Effectketen</a></span>;
}

// ---- Ophalen
export interface Klus<A> { klaar?: A; stap?: string; fout?: ApiFout; opnieuw: () => void }
/** Vraagt iets aan dat even duurt, en vraagt door tot het klaar is. */
export function useKlus<A extends { staat: string }>(pad: string, ids: readonly string[], let_ = '', aan = true, mislukt = 'Dit lukt nu niet. Probeer het opnieuw.'): Klus<Extract<A, { staat: 'klaar' }>> {
  type K = Extract<A, { staat: 'klaar' }>;
  const sleutel = JSON.stringify([pad, ids, let_]), [n, tel] = useState(0), [s, zet] = useState<{ bij: string; klaar?: K; stap?: string; fout?: ApiFout }>({ bij: '' });
  useEffect(() => {
    if (!aan || !ids.length) return;
    const c = new AbortController(), bij = `${sleutel}${n}`;
    let t: ReturnType<typeof setTimeout> | undefined, nieuw = n > 0;
    const vraag = async (): Promise<void> => {
      try {
        const a = await api<A>(pad, { body: { werken: ids, let: let_, ...(nieuw ? { opnieuw: true } : {}) }, signal: c.signal });
        nieuw = false;
        if (c.signal.aborted) return;
        if (a.staat === 'klaar') { zet({ bij, klaar: a as K }); return; }
        zet({ bij, stap: (a as unknown as { stap: string }).stap });
        t = setTimeout(() => void vraag(), 900);
      } catch (e) { if (!c.signal.aborted) zet({ bij, fout: e instanceof ApiFout ? e : new ApiFout(0, mislukt) }); }
    };
    void vraag();
    return () => { c.abort(); clearTimeout(t); };
    // `ids` zit in de sleutel; een nieuwe lijst met dezelfde inhoud is dezelfde vraag.
  }, [sleutel, aan, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const { klaar, stap, fout } = s.bij === `${sleutel}${n}` ? s : { klaar: undefined, stap: undefined, fout: undefined };
  return { klaar, stap, fout, opnieuw: () => tel(x => x + 1) };
}
export interface Gemaakt { samenvatting?: Samenvatting; stap?: string; fout?: ApiFout; opnieuw: () => void }
export function useSamenvatting(ids: readonly string[], let_ = '', aan = true): Gemaakt {
  const { klaar, ...k } = useKlus<SamenAntwoord>('/samenvatting', ids, let_, aan, 'Samenvatten lukt nu niet. Probeer het opnieuw.');
  return { ...k, samenvatting: klaar?.samenvatting };
}
/** `paginas`: Scholar leest eerst het hele document, van zoveel bladzijden. */
export const Bezig = ({ stap, aantal = 1, paginas }: { stap?: string; aantal?: number; paginas?: number }) => (
  <div className="flex flex-col gap-3 py-1" role="status">
    <p className="flex items-center gap-2 text-[14.5px] text-cine-fg-2"><LoaderCircle size={16} className="draai flex-none text-cine-accent" aria-hidden="true" />{stap ?? 'Samenvatten'}…</p>
    <div className="samen-wacht" aria-hidden="true"><i /><i /><i /></div>
    <p className="klein-grijs">{aantal > 1 ? 'Meestal klaar binnen een halve minuut.' : paginas && paginas > 1 ? `Scholar leest alle ${getal(paginas)} bladzijden en legt elke zin naast de tekst. Meestal klaar binnen een halve minuut; bij een heel lang document duurt het langer.` : 'Meestal klaar binnen een kwart minuut.'}</p>
  </div>
);

// ---- Weergave
type Naar = (b: Steun) => { href: string; tekst: string; buiten?: boolean } | undefined;
/** Waar een citaat te lezen is: hier als Scholar de tekst heeft, anders in de PDF bij het instituut, of op de pagina van de publicatie. */
export const naarBron = (werken: Record<string, WerkKort>): Naar => b => {
  const w = werken[b.werk];
  if (!w) return undefined;
  if (!b.pagina) return { href: werkHref(w.id), tekst: 'Naar de publicatie' };
  const naar = plekHref(w, b.pagina, b.citaat), uit = !!buiten(naar).target;
  return w.document || w.pdf ? { href: naar, tekst: `Lees p. ${b.pagina}${uit ? ` bij ${w.instituut}` : ''}`, buiten: uit } : undefined;
};
interface Beeld { s: Samenvatting; werken: Record<string, WerkKort>; naar: Naar; nummer: Map<string, number> }
const useBeeld = (s: Samenvatting, werken: Record<string, WerkKort>, naar?: Naar): Beeld => useMemo(() => ({ s, werken, naar: naar ?? naarBron(werken), nummer: new Map(s.werken.length > 1 ? meegenomen(s).map((id, i) => [id, i + 1]) : []) }), [s, werken, naar]);

/** Het knopje achter een zin: welke pagina of publicatie, en bij openen de citaten zelf. */
function Bronnen({ z, b }: { z: SamenZin; b: Beeld }) {
  const [open, zet] = useState(false);
  const reeks = b.nummer.size > 0, l = z.uit.map(n => b.s.steun[n]!), p = paginas(b.s, z);
  const merk = reeks ? [...new Set(l.map(x => b.nummer.get(x.werk)!))].sort((x, y) => x - y).join(', ') : p[0] === 0 ? 'samenvatting' : `p. ${p.join(', ')}`;
  return (
    <Popover open={open} onOpenChange={zet}>
      <PopoverTrigger asChild><button type="button" className={cn('bronmerk', z.let_op && 'let-op')} aria-label={`${reeks ? `Publicatie ${merk}` : merk}: toon ${l.length === 1 ? 'het citaat' : 'de citaten'}${z.let_op ? '. Let op, niet alles staat in de bron' : ''}`}>{z.let_op && <TriangleAlert aria-hidden="true" />}{merk}</button></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="bronkaart" onClick={e => { if ((e.target as Element).closest('a')) zet(false); }}>
        {z.let_op && <p className="flex items-start gap-2 text-[13px] text-cine-warning"><TriangleAlert size={15} className="mt-0.5 flex-none" aria-hidden="true" />{z.let_op}</p>}
        {l.map((x, i) => { const w = b.werken[x.werk], h = b.naar(x); return (
          <VertaalGroep key={i}><figure>
            {reeks && w && l[i - 1]?.werk !== x.werk && <figcaption className="text-[12.5px] leading-snug text-cine-fg-3"><span className="nr">{b.nummer.get(x.werk)}</span> {w.titel} <span className="whitespace-nowrap">({w.instituut}, {w.jaar})</span></figcaption>}
            <blockquote><T t={x.citaat} taal={w?.taal} /></blockquote>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-cine-fg-3">{h ? h.buiten ? <Uit naar={h.href}>{h.tekst}</Uit> : <a className="text-(--link) hover:underline" href={h.href}>{h.tekst}</a> : x.pagina ? `p. ${x.pagina}` : null}{!x.pagina && <span>uit de samenvatting van de auteurs</span>}{x.ruim && <span>de rest staat elders op deze pagina</span>}<VertaalKnop klein wat="Citaat" /></p>
          </figure></VertaalGroep>
        ); })}
      </PopoverContent>
    </Popover>
  );
}
const Zin = ({ z, b }: { z: SamenZin; b: Beeld }) => <><T t={z.tekst} taal="nl" />{' '}<Bronnen z={z} b={b} /></>;
const Alinea = ({ l, b, className }: { l: SamenZin[]; b: Beeld; className?: string }) => <p className={className}>{l.map((z, i) => <span key={i}>{i > 0 && ' '}<Zin z={z} b={b} /></span>)}</p>;
const DEELICOON = { eens: Equal, oneens: GitCompareArrows } as const;
function Deel({ d, b }: { d: SamenDeel; b: Beeld }) {
  const I = d.soort && DEELICOON[d.soort];
  return <section className={cn('samen-deel', d.soort)}><h3>{I && <I size={16} aria-hidden="true" />}<T t={d.kop} taal="nl" /></h3><ul>{d.zinnen.map((z, i) => <li key={i}><Zin z={z} b={b} /></li>)}</ul></section>;
}
/** Hoe betrouwbaar is dit, in gewone woorden. */
export function SamenHerkomst({ s, className }: { s: Samenvatting; className?: string }) {
  const { volledig, samenvatting } = s.basis, reeks = s.werken.length > 1, twijfel = [...s.kort, ...s.delen.flatMap(d => d.zinnen), ...(s.per ?? []).map(p => p.zin)].filter(z => z.let_op).length;
  const waaruit = reeks ? [volledig.length && `${volledig.length === 1 ? 'de volledige tekst van 1 rapport' : `de volledige tekst van ${volledig.length} rapporten`}`, samenvatting.length && `de samenvatting van de auteurs bij ${samenvatting.length} ${samenvatting.length === 1 ? 'publicatie' : 'publicaties'}`].filter(Boolean).join(' en ') : volledig.length ? 'de volledige tekst van het rapport' : 'alleen de samenvatting van de auteurs; de volledige tekst is niet gelezen';
  return <p className={cn('klein-grijs', className)} title={`Taalmodel: ${s.model}`}>Geschreven door een taalmodel, op basis van {waaruit}. Klik op {reeks ? 'de nummers' : 'het paginanummer'} achter een zin voor het letterlijke citaat. {s.nagekeken ? 'Een tweede ronde legde elke zin naast zijn citaten' : 'De tweede ronde, die elke zin naast zijn citaten legt, is niet helemaal gelukt'}{twijfel ? `; bij ${twijfel} ${twijfel === 1 ? 'zin staat' : 'zinnen staat'} een waarschuwing` : ''}{s.geschrapt ? `${twijfel ? ' en ' : '; '}${s.geschrapt} ${s.geschrapt === 1 ? 'zin is' : 'zinnen zijn'} geschrapt` : ''}. Geen mens heeft dit nagelezen.</p>;
}
/** `kort`: alleen de eerste alinea. */
export function Samengevat({ s, werken, naar, kort = false }: { s: Samenvatting; werken: Record<string, WerkKort>; naar?: Naar; kort?: boolean }) {
  const b = useBeeld(s, werken, naar), gewoon = s.delen.filter(d => !d.soort), naast = s.delen.filter(d => d.soort);
  return (
    <div className="samengevat">
      <Alinea l={s.kort} b={b} className="samen-kort" />
      {!kort && gewoon.map(d => <Deel key={d.kop} d={d} b={b} />)}
      {!kort && naast.length > 0 && <div className={cn('grid gap-3', naast.length > 1 && 'lg:grid-cols-2')}>{naast.map(d => <Deel key={d.kop} d={d} b={b} />)}</div>}
      {!kort && !!s.per?.length && <section className="samen-deel"><h3>Per publicatie</h3><ol className="samen-per">{[...s.per].sort((x, y) => b.nummer.get(x.werk)! - b.nummer.get(y.werk)!).map(p => { const w = werken[p.werk]; return <li key={p.werk}><span className="nr">{b.nummer.get(p.werk)}</span><div>{w && <p className="mb-0.5 text-[13.5px]"><a className="font-medium text-cine-fg hover:text-cine-accent" href={werkHref(w.id)}><T t={w.titel} taal={w.taal} /></a> <span className="text-cine-fg-3">{w.instituut} {w.jaar}{s.basis.samenvatting.includes(w.id) ? ', alleen de samenvatting gelezen' : ''}</span></p>}<Zin z={p.zin} b={b} /></div></li>; })}</ol></section>}
    </div>
  );
}
export const samenTitel = (s: Samenvatting, werken: Record<string, WerkKort>) => (s.werken.length === 1 ? werken[s.werken[0]!]?.titel ?? 'Samenvatting' : s.let ? `${s.let.charAt(0).toUpperCase()}${s.let.slice(1)}` : `Samenvatting van ${s.werken.length} publicaties`);
/** Kopiëren, downloaden, bewaren en opnieuw maken. */
export function SamenActies({ s, werken, opnieuw, bewaard = false }: { s: Samenvatting; werken: Record<string, WerkKort>; opnieuw?: () => void; bewaard?: boolean }) {
  const [open, zet] = useState(false), titel = samenTitel(s, werken), naar = naarBron(werken), { gast } = useSessie();
  const md = useMemo(() => samenMarkdown(s, werken, titel, (werk, pagina, citaat) => { const h = naar({ werk, pagina, citaat }); return h ? new URL(h.href, location.href).href : ''; }), [s, werken, titel]); // eslint-disable-line react-hooks/exhaustive-deps
  const bestand = () => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([md], { type: 'text/markdown' })); a.href = u; a.download = `samenvatting-${(s.werken.length === 1 ? s.werken[0]! : titel).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <VertaalKnop wat="Samenvatting" /><Kopieer tekst={md} wat="Kopieer" /><button type="button" className="tekstknop" onClick={bestand}><Download size={14} aria-hidden="true" />Download</button>
      {!bewaard && <button type="button" className="tekstknop" onClick={() => zet(true)}><Save size={14} aria-hidden="true" />Bewaar</button>}
      {opnieuw && !gast && <button type="button" className="tekstknop" onClick={opnieuw}><RotateCcw size={14} aria-hidden="true" />Maak opnieuw</button>}
      {open && <Bewaar s={s} naam={titel} sluit={() => zet(false)} />}
    </div>
  );
}
function Bewaar({ s, naam: begin, sluit }: { s: Samenvatting; naam: string; sluit: () => void }) {
  const [naam, zet] = useState(begin.slice(0, 160)), meld = useMelding();
  return (
    <Dialoog titel="Samenvatting bewaren" sluit={sluit}>
      <form onSubmit={e => { e.preventDefault(); api('/bibliotheek', { body: { actie: 'bewaar-samenvatting', naam, werken: s.werken, let: s.let ?? '' } }).then(() => { meld('Samenvatting bewaard.'); sluit(); }, x => meld((x as Error).message)); }}>
        <label className="veld">Naam<input className={invoer} value={naam} onChange={e => zet(e.target.value)} maxLength={160} required /></label>
        <p className="klein-grijs">U vindt hem terug onder Samenvattingen. Alleen u ziet hem.</p>
        <Btn type="submit" soort="hoofd" className="self-start">Bewaren</Btn>
      </form>
    </Dialoog>
  );
}

// ---- Op andere pagina's
const heleHref = (w: WerkKort) => (w.document ? documentHref(w.id, { vorm: 'samenvatting' }) : samenHref([w.id]));
export const SamenLabel = () => <Duidlabel d={MAAKSEL.samenvatting} toon="keus" extra={<p><a href={`${href('/zekerheid')}#samenvattingen`}>Zo vaak klopte een zin met zijn citaat</a></p>}><Sparkles aria-hidden="true" />AI-samenvatting</Duidlabel>;
/** Uitklapbaar onder een zoekresultaat: de korte versie. */
export function SamenPaneel({ werk }: { werk: WerkKort }) {
  const g = useSamenvatting([werk.id]), werken = useMemo(() => ({ [werk.id]: werk }), [werk]);
  return (
    <VertaalGroep><div className="mt-3 flex flex-col gap-2.5 rounded-[12px] border border-cine-line bg-cine-bg p-3.5 md:p-4">
      {g.fout ? <Fout fout={g.fout} opnieuw={g.opnieuw} /> : !g.samenvatting ? <Bezig stap={g.stap} /> : <>
        <p className="flex flex-wrap items-center justify-between gap-2"><SamenLabel /><VertaalKnop wat="Samenvatting" /></p>
        <Samengevat s={g.samenvatting} werken={werken} kort />
        <p className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1"><span className="klein-grijs">{g.samenvatting.basis.volledig.length ? 'Uit de volledige tekst, met bij elke zin het citaat.' : 'Alleen uit de samenvatting van de auteurs.'}</span><a className="tekstknop" href={heleHref(werk)}><ListChecks size={14} aria-hidden="true" />Hele samenvatting</a></p></>}
    </div></VertaalGroep>
  );
}
/** Op de pagina van een publicatie. Voor gelezen rapporten ligt de samenvatting klaar; bij de andere pas na een klik. */
export function SamenVlak({ werk, klaar, beschikbaar }: { werk: WerkKort; klaar: Samenvatting | null; beschikbaar: boolean }) {
  const [vraag, zetVraag] = useState(false), [heel, zetHeel] = useState(false), g = useSamenvatting([werk.id], '', vraag), s = g.samenvatting ?? (vraag ? undefined : klaar ?? undefined), werken = useMemo(() => ({ [werk.id]: werk }), [werk]);
  if (!s && !vraag && (!beschikbaar || !werk.samen)) return null;
  return (
    <VertaalGroep><section id="ai-samenvatting" className="min-w-0 rounded-[12px] border border-cine-line bg-cine-surface p-4 md:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h2 className="flex items-center gap-2 text-[15px] font-semibold text-cine-fg"><Sparkles className="size-4 text-cine-accent" aria-hidden="true" />AI-samenvatting</h2>{s && <SamenActies s={s} werken={werken}/>}</div>
      {g.fout ? <Fout fout={g.fout} opnieuw={g.opnieuw} /> : s ? <div className="flex flex-col gap-3">
        <Samengevat s={s} werken={werken} kort={!heel} />
        <div className="flex flex-wrap items-center gap-2">{s.delen.length > 0 && <Btn aria-expanded={heel} onClick={() => zetHeel(!heel)}><ListChecks aria-hidden="true" />{heel ? 'Alleen de kern' : 'Hele samenvatting'}</Btn>}{werk.document && <LinkKnop soort="kaal" href={documentHref(werk.id, { vorm: 'samenvatting' })}><Quote aria-hidden="true" />Met de assistent erbij</LinkKnop>}</div>
        <SamenHerkomst s={s} />
      </div> : vraag ? <Bezig stap={g.stap} /> : <div className="flex flex-wrap items-center gap-x-5 gap-y-3"><Btn soort="hoofd" onClick={() => zetVraag(true)}><Sparkles aria-hidden="true" />Vat samen in het Nederlands</Btn><p className="klein-grijs">{werk.samen === 'volledig' ? 'Een taalmodel leest het hele document en zet bij elke zin de bladzijde.' : 'Van deze publicatie is alleen de samenvatting van de auteurs openbaar. Daar maakt een taalmodel een kortere versie van.'}</p></div>}
    </section></VertaalGroep>
  );
}
export const aantalWerken = (n: number) => `${getal(n)} ${n === 1 ? 'publicatie' : 'publicaties'}`;
