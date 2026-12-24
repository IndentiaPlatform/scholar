// De voorpagina: zoeken of vragen, wat er in Scholar zit, en waar de bronnen elkaar tegenspreken.
import { ArrowRight, BookOpen, FileInput, Files, MessagesSquare, Quote, Search, Target } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { LiveNumber } from '@indentia/ui/ops/cinematic/core';
import { PromptComposer, SuggestionChips } from '@indentia/ui/ops/cinematic/builder';
import { GEBIED, type Gebied } from '../../shared/gebied.ts';
import { weegStelling, type Weging } from '../../shared/weeg.ts';
import type { Stelling, TermKort, WerkKort, ZoekAntwoord } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Hemel, Nacht } from '../band.tsx';
import { Melkweg } from '../melkweg.tsx';
import { getal, Haal, StatusLabel, THEMA, useTitel, Weegbalk, Zoekveld } from '../delen.tsx';
import { Omslag, Vakbeeld } from '../omslag.tsx';
import { documentHref, href, navigate, stellingHref, werkHref } from '../router.ts';
import { TermRij, type TermCijfers } from '../termen.tsx';
import { cn, Keuze, Kop, LinkKnop, Vlak } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import type { Stellingen } from './stellingen.tsx';

const ZOEK = ['windpark aanvaring', 'waterstof vliegtuig', 'quantumveilig', 'cavitatie schroef', 'auteur:Blom vliegveiligheid'];
const VRAAG = ['Waar spreken de bronnen elkaar tegen over windparken en scheepvaart?', 'Teken per decennium waar de publicaties over gaan.', 'Welke verwachtingen over waterstof zijn met een meting onderbouwd?'];
const Meer = ({ naar, children }: { naar: string; children: ReactNode }) => <LinkKnop soort="kaal" href={naar}>{children}<ArrowRight className="size-4" aria-hidden="true" /></LinkKnop>;

export function Begin() {
  useTitel('Begin');
  const h = useApi<{ goud: Record<string, number>; uitgelezen: TermCijfers }>('/herkomst'), s = useApi<Stellingen>('/stellingen'), t = useApi<{ termen: TermKort[]; werken: Record<string, WerkKort> }>('/termen?alleen=letterlijk&volgorde=rapporten&per=4'), n = useApi<ZoekAntwoord>('/zoeken?sorteer=datum&per=18');
  const [hoe, zetHoe] = useState<'zoeken' | 'vragen'>('zoeken'), [vraag, zetVraag] = useState('');
  const st = useMemo(() => (s.data?.redactie ?? []).map(x => ({ x, w: weegStelling(x) })), [s.data]);
  const betwist = st.filter(y => y.w.status === 'betwist').sort((p, q) => q.w.steun + q.w.tegen - p.w.steun - p.w.tegen).slice(0, 3), vast = st.filter(y => y.w.status === 'ondersteund' || y.w.status === 'weerlegd').slice(0, 5);
  const g = h.data?.goud, u = h.data?.uitgelezen;
  return (
    <div className="flex flex-col gap-9">
      <Nacht className="voorkant"><div className="nacht-kader"><Hemel /></div><section className="voorkant-in">
        <div className="flex min-w-0 flex-col gap-5 md:py-5">
          <h1 className="font-disp max-w-[15ch] text-[36px] leading-[1.05] font-semibold tracking-[-0.03em] text-balance text-cine-fg md:text-[54px]">Wat weten we, en hoe zeker is dat?</h1>
          <p className="max-w-[54ch] text-[16px] leading-relaxed text-cine-fg-2">{g ? `${getal(g.werken)} publicaties van TNO, MARIN en NLR. Met de uitspraken erin, de begrippen die ze gebruiken, en de pagina waar het staat.` : 'Publicaties van TNO, MARIN en NLR.'}</p>
          <div className="mt-1 flex flex-col gap-3.5">
            <Keuze label="Zoeken of vragen" waarde={hoe} kies={zetHoe} opties={[['zoeken', <><Search aria-hidden="true" />Zoeken</>], ['vragen', <><MessagesSquare aria-hidden="true" />Vraag de assistent</>]]} />
            {hoe === 'zoeken' ? <Zoekveld groot autoFocus /> : <PromptComposer className="max-w-[680px]" value={vraag} onValueChange={zetVraag} onSubmit={v => navigate(href('/assistent', { vraag: v }))} fieldHeight={64} label="Uw vraag aan de assistent" submitLabel="Naar de assistent" placeholder="Stel een vraag, vraag om een grafiek of leg een stelling voor" />}
            <SuggestionChips aria-label="Voorbeelden" className="max-w-[720px] justify-start gap-2" items={(hoe === 'zoeken' ? ZOEK : VRAAG).map(v => ({ id: v, label: v }))} onSelect={v => (hoe === 'zoeken' ? navigate(href('/zoeken', { q: v.id })) : zetVraag(v.id))} />
          </div>
        </div>
        <figure className="hidden min-w-0 lg:block"><div className="h-[430px]">{n.data && <Melkweg facet={n.data.facetten.gebied} />}</div><figcaption className="mt-1 text-center text-[12.5px] text-cine-fg-3">Elke ster is een publicatie. Kies een vakgebied om erin te zoeken.</figcaption></figure>
      </section></Nacht>

      {g && u && <section aria-label="Wat er in Scholar zit" className="cijfers">
        <Cijfer breed naar={href('/zoeken')} n={g.werken} wat="publicaties" doe="Zoek erin">{n.data && <Jaarlijn jaren={n.data.jaren} />}</Cijfer>
        <Cijfer naar={href('/zoeken', { tab: 'uitspraken' })} n={g.uitspraken} wat="uitspraken met pagina" doe="Bekijk ze" icoon={<Quote />} kleur="var(--r7)" />
        <Cijfer naar={href('/begrippen')} n={u.termen} wat="begrippen uit de publicaties" doe="Naar de definities" icoon={<BookOpen />} kleur="var(--r3)" />
        <Cijfer naar={href('/metadata')} n={u.velden} wat="metadatavelden gelezen" doe="Vergelijk ze" icoon={<Files />} kleur="var(--r2)" />
      </section>}

      {n.data && <section>
        <Kop groot onder="Ingedeeld op de onderwerpen die een publicatie draagt. Elk omslag in Scholar heeft de kleur en de tekening van zijn vakgebied.">Waar gaat het over?</Kop>
        <ul className="gebieden">{n.data.facetten.gebied.map(f => <li key={f.id} className="contents"><a className="gebied" href={href('/zoeken', { gebied: f.id })} title={GEBIED[f.id as Gebied].wat}><Vakbeeld gebied={f.id as Gebied} b={300} h={170} /><b>{f.naam}</b><small>{getal(f.aantal)} publicaties</small></a></li>)}</ul>
      </section>}

      {n.data && <VertaalGroep><section>
        <Kop groot rechts={<><VertaalKnop wat="Titels" /><Meer naar={href('/zoeken', { sorteer: 'datum' })}>Alle publicaties</Meer></>}>Het nieuwst</Kop>
        <ul className="plank" aria-label="Nieuwste publicaties">{n.data.treffers.map(({ werk: w }) => <li key={w.id}><a href={w.vrij ? documentHref(w.id) : werkHref(w.id)}><Omslag w={w} /><b><T t={w.titel} taal={w.taal} /></b><small>{w.vrij ? 'Hier te lezen' : `PDF bij ${w.instituut}`}</small></a></li>)}</ul>
      </section></VertaalGroep>}

      <VertaalGroep><section>
        <Kop groot onder="Beide kanten staan er met citaat en pagina. Open een stelling om het bewijs na te lopen of een bron weg te halen." rechts={<><VertaalKnop wat="Stellingen" /><Meer naar={href('/stellingen')}>Alle stellingen</Meer></>}>Hier spreken de bronnen elkaar tegen</Kop>
        <Haal staat={s} wat="Stellingen laden">{() => <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{betwist.map(({ x, w }) => <Duel key={x.id} x={x} w={w} werken={s.data!.werken} />)}</div>}</Haal>
        {vast.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[14px] border border-cine-line bg-cine-surface px-4.5 py-3"><p className="text-[14px] font-medium text-cine-fg-3">Hier wijzen ze één kant op</p>{vast.map(({ x, w }) => <span key={x.id} className="flex items-center gap-2.5 text-[14.5px]"><StatusLabel status={w.status} punten={[w.steun, w.tegen]} /><a className="text-cine-fg hover:text-cine-accent" href={stellingHref(x.id)}><T t={x.tekst} taal="nl" /></a></span>)}</div>}
      </section></VertaalGroep>

      <section>
        <Kop groot onder="Indentia Lexicon las de publicaties en haalde de vaktaal eruit. Deze begrippen legt een publicatie zelf uit." rechts={<Meer naar={href('/begrippen')}>Alle begrippen</Meer>}>Wat een woord hier betekent</Kop>
        <Haal staat={t} wat="Begrippen laden">{d => <Vlak className="overflow-hidden p-0! md:p-0!"><ul>{d.termen.map(x => <TermRij key={x.id} t={x} werk={d.werken[x.werk]} />)}</ul></Vlak>}</Haal>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <Uitnodiging icoon={<Target />} titel="Van maatregel naar effect" patroon="milieu" knop={<LinkKnop soort="hoofd" href={href('/effecten')}>Kies publicaties</LinkKnop>} tekst="Scholar haalt uit publicaties die u kiest welke maatregel tot welk effect leidt, en hoe goed dat is onderbouwd.">{([['noordzee', 'Veilig varen tussen windparken'], ['luchtvaart', 'Vliegen zonder netto CO2-uitstoot'], ['energie', 'Klimaatneutrale energie']] as const).map(([id, naam]) => <a key={id} className="chip" href={href('/effecten', { keten: id })}>{naam}</a>)}</Uitnodiging>
        <Uitnodiging icoon={<FileInput />} titel="Lees uw eigen document uit" patroon="overig" knop={<LinkKnop soort="hoofd" href={href('/uitlezen')}>Kies een bestand</LinkKnop>} tekst="Scholar haalt er begrippen, definities en metadata uit en vergelijkt die met de publicaties hier. Alleen u ziet het resultaat." />
      </div>
    </div>
  );
}

/** Eén getal, met een link naar wat erachter zit. */
function Cijfer({ n, wat, doe, naar, icoon, kleur, breed, children }: { n: number; wat: string; doe: string; naar: string; icoon?: ReactNode; kleur?: string; breed?: boolean; children?: ReactNode }) {
  return <a href={naar} className={cn('cijfer', breed && 'breed')} style={{ ['--k' as string]: kleur }}>{icoon && <span className="cijfer-icoon" aria-hidden="true">{icoon}</span>}{children}<strong><LiveNumber value={n} format={v => getal(Math.round(v))} /></strong><span>{wat}</span><small>{doe}<ArrowRight aria-hidden="true" /></small></a>;
}
/** Publicaties per jaar, als vlak achter het getal. */
function Jaarlijn({ jaren }: { jaren: { jaar: number; aantal: number }[] }) {
  const nu = new Date().getFullYear(), l = jaren.filter(j => j.jaar >= 1970 && j.jaar < nu); if (l.length < 8) return null;
  const van = l[0].jaar, tot = l.at(-1)!.jaar, max = Math.max(...l.map(j => j.aantal)), per = new Map(l.map(j => [j.jaar, j.aantal])), k = tot - van + 1;
  return <span className="cijfer-jaren" role="img" aria-label={`Publicaties per jaar, van ${van} tot en met ${tot}. Het hoogste jaar telt er ${getal(max)}.`}><svg viewBox={`0 0 ${k} 100`} preserveAspectRatio="none" aria-hidden="true">{Array.from({ length: k }, (_, i) => { const a = per.get(van + i) ?? 0, h = (a / max) * 100; return a > 0 && <rect key={i} x={i + 0.14} y={100 - h} width={0.72} height={h} fill="currentColor" opacity={0.3 + 0.6 * (i / k)} />; })}</svg><span aria-hidden="true">{[van + Math.round(k / 3), van + Math.round((k * 2) / 3), tot].map(j => <i key={j}>{j}</i>)}</span></span>;
}

/** Een stelling met links het sterkste bewijs ertegen en rechts het sterkste ervoor. */
function Duel({ x, w, werken }: { x: Stelling; w: Weging; werken: Stellingen['werken'] }) {
  const telt = w.bewijs.filter(b => b.reden === 'telt').map(b => b.bewijs), kant = (h: 'steunt' | 'weerspreekt') => telt.find(b => b.houding === h);
  return (
    <article className="duel">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-cine-fg-3">{THEMA[x.thema]}<StatusLabel status={w.status} punten={[w.steun, w.tegen]} /></div>
      <h3><a href={stellingHref(x.id)}><T t={x.tekst} taal="nl" /></a></h3>
      {x.kern && <p className="text-[14px] leading-normal text-cine-fg-2"><T t={x.kern} taal="nl" /></p>}
      <div className="duel-kanten">{(['weerspreekt', 'steunt'] as const).map(h => { const b = kant(h), k = b && werken[b.werk]; return b && k ? <a key={h} className={cn('duel-kant', h === 'steunt' ? 'voor' : 'tegen')} href={`${werkHref(b.werk)}#stellingen`}><Omslag w={k} stil /><span className="min-w-0"><b>{h === 'steunt' ? 'Ervoor' : 'Ertegen'}</b>{k.instituut} {b.jaar}{b.pagina ? `, p. ${b.pagina}` : ''}</span></a> : <span key={h} />; })}</div>
      <Weegbalk steun={w.steun} tegen={w.tegen} />
    </article>
  );
}
function Uitnodiging({ icoon, titel, tekst, patroon, knop, children }: { icoon: ReactNode; titel: string; tekst: string; patroon: Gebied; knop: ReactNode; children?: ReactNode }) {
  return <Nacht className="band"><div className="nacht-kader"><Vakbeeld gebied={patroon} huis naam={titel} b={640} h={240} className="band-beeld opacity-50!" /></div><section className="band-in h-full items-start!"><span className="band-teken" aria-hidden="true">{icoon}</span><div className="flex min-w-0 flex-1 basis-[260px] flex-col items-start gap-3 self-stretch"><div><h2 className="font-disp text-[20px]! leading-tight font-semibold text-cine-fg">{titel}</h2><p className="mt-1.5 max-w-[52ch] text-[14.5px] leading-relaxed text-cine-fg-2">{tekst}</p></div>{children && <div className="flex flex-wrap gap-1.5">{children}</div>}<div className="mt-auto pt-1">{knop}</div></div></section></Nacht>;
}

/** Vaste sterren achter de wolken; elke keer dezelfde. */
