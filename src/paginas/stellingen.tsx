import { Check, MessagesSquare, Scale, Share2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Omslag } from '../omslag.tsx';
import { Band } from '../band.tsx';
import type { Status } from '../../shared/engine.ts';
import type { Bewijs, Houding, Kracht, Stelling, UitspraakTreffer, Werk, WerkKort } from '../../shared/types.ts';
import { bronControles, STATUS_UITLEG, tijdlijn, weegBewijs, weegStelling, type GewogenBewijs } from '../../shared/weeg.ts';
import { EerstAanmelden } from '../aanmelden.tsx';
import { api, useApi } from '../api.ts';
import { Begrippen, datumKort, EXPLAINER, Haal, KRACHT, REDEN, StatusLabel, THEMA, Uit, useMelding, useTitel, Vindplaats, Weegbalk } from '../delen.tsx';
import { basePath, href, navigate, stellingHref, updateQuery, useLocation, werkHref } from '../router.ts';
import { useSessie } from '../sessie.ts';
import * as D from '../../shared/duiding.ts';
import { Duid, Duidlabel } from '../duid.tsx';
import { Btn, cn, invoer, Kop, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { assistentHref } from './assistent.tsx';
import { Zij } from './begrippen.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { bronnen, StellingRegel, UitspraakKaart } from './zoeken.tsx';

export interface Stellingen { toelichting: string; redactie: Stelling[]; eigen: Stelling[]; oordelen: Record<string, Bewijs[]>; werken: Record<string, WerkKort> }
const STATUSSEN: Status[] = ['ondersteund', 'zwak ondersteund', 'betwist', 'zwak weersproken', 'weerlegd', 'verondersteld'];

export function StellingenPagina() {
  useTitel('Stellingen');
  const { query } = useLocation(), staat = useApi<Stellingen>('/stellingen'), kies = query.get('status') as Status | null;
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Scale} patroon="energie" titel="Stellingen">Een stelling is waar of niet waar. Per stelling staan de zinnen uit de rapporten die ervoor en ertegen pleiten, met de uitkomst van de weging.</Band>
      <Haal staat={staat} wat="Stellingen laden">{d => {
        const alle = [...d.redactie, ...d.eigen].map(x => ({ x, w: weegStelling(x) })), tel = (s: Status) => alle.filter(y => y.w.status === s).length, l = alle.filter(y => !kies || y.w.status === kies);
        return (
          <VertaalGroep><div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Kies op uitkomst">{[null, ...STATUSSEN.filter(tel)].map(s => <button key={s ?? 'alle'} type="button" aria-pressed={kies === s} onClick={() => updateQuery({ status: s })} className={cn('inline-flex h-9 cursor-pointer items-center gap-2 rounded-[9px] border border-cine-line bg-cine-surface px-2.5 text-[13.5px] text-cine-fg-2 hover:bg-cine-surface-2', kies === s && 'border-cine-accent bg-cine-surface-2 text-cine-fg')}>{s ? <StatusLabel status={s} los /> : 'Alle'}<span className="text-[12.5px] text-cine-fg-3 tabular-nums">{s ? tel(s) : alle.length}</span></button>)}<VertaalKnop className="ml-auto" wat="Alle stellingen" /></div>
              {Object.entries(THEMA).map(([id, naam]) => { const t = l.filter(y => y.x.thema === id); return t.length > 0 && <Vlak key={id} className="pb-1!"><h2 className="mb-1 text-[15px] font-semibold text-cine-fg">{naam}</h2>{t.map(({ x, w }) => <StellingRegel key={x.id} id={x.id} tekst={x.tekst} kern={x.kern || `Ingevoerd door ${x.door} op ${datumKort(x.op!)}.`} status={w.status} steun={w.steun} tegen={w.tegen} werken={bronnen(x, d.werken)} />)}</Vlak>; })}
              <p className="klein-grijs">De stellingen boven “Stellingen van gebruikers” zijn opgesteld door de redactie, met hulp van AI. Een vakdeskundige heeft ze nog niet beoordeeld. Elk citaat is wel automatisch vergeleken met de tekst van het rapport.</p>
            </div>
            <aside className="flex min-w-0 flex-col gap-4 max-lg:order-first lg:sticky lg:top-[72px]"><Nieuw begin={query.get('nieuw') ?? ''} /></aside>
          </div></VertaalGroep>
        );
      }}</Haal>
    </div>
  );
}
function Nieuw({ begin }: { begin: string }) {
  const [t, zet] = useState(begin), [bezig, zetBezig] = useState(false), meld = useMelding(), { gast } = useSessie();
  if (gast) return <EerstAanmelden titel="Toets uw eigen stelling">Scholar zoekt er uitspraken bij; u beslist of ze ervoor of ertegen pleiten. Iedereen ziet daarna uw stelling, dus dit kan alleen als u bent aangemeld. De assistent toetst een stelling ook zonder aanmelden.</EerstAanmelden>;
  return (
    <Vlak><form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); zetBezig(true); api<{ id: string }>('/stellingen', { body: { tekst: t } }).then(r => navigate(stellingHref(r.id)), x => { meld((x as Error).message); zetBezig(false); }); }}>
      <label htmlFor="nieuw-stelling" className="flex flex-col gap-1"><span className="text-[15px] font-semibold text-cine-fg">Toets uw eigen stelling</span><span className="text-[13px] leading-normal text-cine-fg-3">Scholar zoekt er uitspraken bij; u beslist of ze ervoor of ertegen pleiten. Iedereen die Scholar opent ziet uw stelling. Uw naam ziet alleen wie is aangemeld.</span></label>
      <textarea id="nieuw-stelling" className={cn(invoer, 'h-auto resize-none py-2 leading-normal')} rows={3} value={t} onChange={e => zet(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} maxLength={240} minLength={15} required placeholder="Bijvoorbeeld: Windvoortstuwing bespaart brandstof op zeeschepen." /><Btn type="submit" soort="hoofd" disabled={bezig}>{bezig ? 'Bezig…' : 'Zoek bewijs'}</Btn>
    </form></Vlak>
  );
}

interface Antwoord { stelling: Stelling; oordelen: Bewijs[]; werken: Record<string, WerkKort & { bronWerk: Werk }>; kandidaten: UitspraakTreffer[]; afgewezen: number; iri: string; ketens: { id: string; titel: string }[]; begrippen: { id: string; nl: string }[] }
export function StellingPagina() {
  const { query } = useLocation(), id = query.get('id') ?? '', staat = useApi<Antwoord>(`/stellingen/${encodeURIComponent(id)}`);
  return <Haal staat={staat} wat="Stelling laden">{d => <Inhoud key={d.stelling.id} d={d} opnieuw={staat.opnieuw} />}</Haal>;
}

function Inhoud({ d, opnieuw }: { d: Antwoord; opnieuw: () => void }) {
  const { stelling: s } = d, eigen = s.thema === 'eigen', meld = useMelding(), { gast } = useSessie();
  useTitel(s.tekst);
  const [uit, zetUit] = useState<ReadonlySet<string>>(new Set()), [jaar, zetJaar] = useState<number | null>(null), [mee, zetMee] = useState(false);
  const extra = mee ? d.oordelen : [];
  const lijn = useMemo(() => tijdlijn(s.bewijs, extra), [s, extra.length]); // eslint-disable-line
  const w = weegBewijs(s.id, s.bewijs, { jaar: jaar ?? undefined, uit, extra }), nu = weegBewijs(s.id, s.bewijs, { extra });
  const kant = (h: Houding) => w.bewijs.filter(b => b.bewijs.houding === h).sort((a, b) => (a.reden === 'telt' ? 0 : 1) - (b.reden === 'telt' ? 0 : 1) || b.bewijs.jaar - a.bewijs.jaar);
  const wissel = (id: string) => zetUit(o => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const intrek = (doel: string) => api('/intrekkingen', { body: { doel } }).then(() => { meld('Ingetrokken.'); if (doel === s.id) navigate(href('/stellingen')); else opnieuw(); }, e => meld((e as Error).message));
  const aangepast = uit.size > 0 || (jaar !== null && jaar !== lijn[lijn.length - 1]?.jaar);
  const nuJaar = lijn[lijn.length - 1]?.jaar;
  return (
    <div className="flex flex-col gap-5">
      <VertaalGroep><Band icoon={Scale} patroon="energie" naam={s.id} boven={<><a href={href('/stellingen')}>Stellingen</a><span>· {THEMA[s.thema]}</span><VertaalKnop className="ml-2" wat="Stelling" /></>} titel={<T t={s.tekst} taal="nl" />} rechts={<><LinkKnop href={assistentHref(`Zoek naar meer bewijs voor en tegen de stelling: ${s.tekst}`)}><MessagesSquare aria-hidden="true" />Laat verder zoeken</LinkKnop><LinkKnop href={`${basePath}/api/v1/stellingen/${encodeURIComponent(s.id)}/rdf`} target="_blank" rel="noreferrer"><Share2 aria-hidden="true" />RDF</LinkKnop></>}>{s.kern && <T t={s.kern} taal="nl" />}</Band></VertaalGroep>
      <Vlak className={cn('grid items-center gap-x-10 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:py-6!', aangepast && 'border-cine-accent')}>
        <div aria-live="polite"><StatusLabel status={w.status} groot punten={[w.steun, w.tegen]} /><p className="mt-2 text-[14px] text-cine-fg-2">{STATUS_UITLEG[w.status]}</p></div>
        <div><div className="weeg-kop"><span>Tegenspraak</span><span>Steun</span></div><Weegbalk steun={w.steun} tegen={w.tegen} /></div>
        {aangepast && <p className="melding md:col-span-2">U bekijkt een aangepaste weging{nu.status !== w.status ? <>. Met al het bewijs van nu is de uitkomst <strong>{nu.status}</strong></> : ', met dezelfde uitkomst als met al het bewijs van nu'}. <button type="button" className="tekstknop" onClick={() => { zetUit(new Set()); zetJaar(null); }}>Terug naar nu</button></p>}
      </Vlak>

      {lijn.length > 1 && <section><Kop onder="Elk jaar telt alleen wat toen gepubliceerd was. Kies een jaar om het bewijs van toen te zien.">Hoe het oordeel veranderde</Kop><ol className="flex gap-2 overflow-x-auto p-0.5">{lijn.map((p, i) => <li key={p.jaar} className="max-w-[230px] flex-[1_0_172px]"><button type="button" aria-pressed={(jaar ?? nuJaar) === p.jaar} onClick={() => zetJaar(i === lijn.length - 1 ? null : p.jaar)} className={cn('flex w-full cursor-pointer flex-col items-start gap-2 rounded-[10px] border border-cine-line bg-cine-surface p-3 hover:bg-cine-surface-2', (jaar ?? nuJaar) === p.jaar && 'border-cine-accent ring-1 ring-cine-accent')}><strong className="font-disp text-[17px] font-semibold tabular-nums">{p.jaar}</strong><StatusLabel status={p.status} punten={[p.steun, p.tegen]} los /><Weegbalk steun={p.steun} tegen={p.tegen} klein los /></button></li>)}</ol></section>}

      {w.bewijs.length === 0 ? <Leeg icoon={<Scale />}>Er is nog geen bewijs. Beoordeel hieronder uitspraken die erbij passen.</Leeg> : (
        <div className="grid items-start gap-x-5 gap-y-6 lg:grid-cols-2">
          {(['weerspreekt', 'steunt'] as const).map(h => <section key={h} className="flex min-w-0 flex-col gap-3"><h2 className="flex items-center gap-2 text-[15px] font-semibold text-cine-fg"><span className={cn('size-2.5 rounded-full', h === 'steunt' ? 'bg-cine-positive' : 'bg-cine-warning')} aria-hidden="true" />{h === 'steunt' ? 'Pleit ervoor' : 'Pleit ertegen'}<span className="font-normal text-cine-fg-3">{kant(h).length}</span></h2>{kant(h).length === 0 && <Leeg>Niets gevonden.</Leeg>}{kant(h).map(b => <BewijsKaart key={b.bewijs.id} b={b} werk={d.werken[b.bewijs.werk]} uit={uit.has(b.bewijs.id)} wissel={() => wissel(b.bewijs.id)} intrek={b.bewijs.eigen ? () => void intrek(b.bewijs.id) : undefined} namen={new Map(w.bewijs.map(x => [x.bewijs.id, `${d.werken[x.bewijs.werk].instituut} ${x.bewijs.jaar}`]))} />)}</section>)}
        </div>
      )}
      {!eigen && d.oordelen.length > 0 && <label className="schakel"><input type="checkbox" checked={mee} onChange={e => zetMee(e.target.checked)} />Tel ook de {d.oordelen.length} {d.oordelen.length === 1 ? 'beoordeling' : 'beoordelingen'} van gebruikers mee</label>}

      <div className="twee-kolom">
        <Vlak><Kop onder={gast ? 'Gevonden door de computer. Als u bent aangemeld, kunt u beoordelen of ze ervoor of ertegen pleiten.' : `Gevonden door de computer. Iedereen ziet uw oordeel${eigen ? '' : ', en het telt pas mee als de lezer daarvoor kiest'}. Uw naam ziet alleen wie is aangemeld.`}>Meer uitspraken die erover kunnen gaan</Kop>
          {d.kandidaten.length === 0 && <p className="klein-grijs">Er zijn geen andere passende uitspraken.</p>}
          <div>{d.kandidaten.map(t => <UitspraakKaart key={t.uitspraak.id} t={t} extra={gast ? undefined : <Oordeel stelling={s.id} uitspraak={t.uitspraak.id} klaar={opnieuw} />} />)}</div>
          {d.afgewezen > 0 && <p className="klein-grijs mt-3">{d.afgewezen} {d.afgewezen === 1 ? 'uitspraak heeft' : 'uitspraken heeft'} u als niet relevant weggezet.</p>}
        </Vlak>
        <aside className="flex min-w-0 flex-col gap-4">
          <Zij titel="Zo wordt gewogen"><ul className="lijst text-[13.5px]"><li>Zwak telt voor 1 punt, matig voor 2, sterk voor 3. Vanaf 3 punten aan één kant, zonder tegenspraak, staat de uitkomst vast.</li><li>Rapporten uit dezelfde reeks of hetzelfde rekenmodel tellen als één bron: per kant telt alleen het sterkste stuk.</li><li>Of een bron goed na te lopen is, staat er los bij. Het telt niet mee, want een goed vindbaar rapport kan ongelijk hebben.</li><li>Er komt geen taalmodel aan te pas. Dezelfde invoer geeft altijd dezelfde uitkomst.</li></ul><p className="links-rij"><Uit naar={`${EXPLAINER}/claimboek/`}>Uitleg over het claimboek</Uit><Uit naar={`${EXPLAINER}/samentellen/`}>Uitleg over samentellen</Uit></p></Zij>
          {(d.begrippen.length > 0 || d.ketens.length > 0) && <Zij titel="Hangt samen met">{d.ketens.map(k => <a key={k.id} href={href('/effecten', { keten: k.id })}>Effectketen “{k.titel}”</a>)}{d.begrippen.length > 0 && <Begrippen lijst={d.begrippen} />}</Zij>}
          {eigen && s.eigen && <Btn onClick={() => { if (confirm('Deze stelling intrekken? Anderen zien hem dan niet meer.')) void intrek(s.id); }}>Stelling intrekken</Btn>}
          {!eigen && <p className="klein-grijs px-1">Opgesteld door de redactie, met hulp van AI, en nog niet door een vakdeskundige beoordeeld.</p>}
        </aside>
      </div>
    </div>
  );
}

function BewijsKaart({ b, werk, uit, wissel, intrek, namen }: { b: GewogenBewijs; werk: WerkKort & { bronWerk: Werk }; uit: boolean; wissel: () => void; intrek?: () => void; namen: Map<string, string> }) {
  const x = b.bewijs, c = bronControles(werk.bronWerk), goed = c.filter(y => y.ok).length, telt = b.reden === 'telt';
  return (
    <VertaalGroep><article className={`bewijs ${x.houding === 'steunt' ? 'voor' : 'tegen'}${telt ? '' : ' telt-niet'}`}>
      <div className="flex items-start gap-3.5"><Omslag w={werk} stil className="mt-1 w-[40px]" /><blockquote className="min-w-0"><T t={x.citaat} taal={x.taal} /></blockquote></div>
      <p><VertaalKnop /></p>
      <p className="werk-meta"><a href={werkHref(werk.id)}><T t={werk.titel} taal={werk.taal} /></a> · {werk.instituut} {werk.jaar} · <Vindplaats werk={werk} pagina={x.pagina} citaat={x.citaat} /></p>
      {x.let_op && <p className="text-[13.5px] leading-normal text-cine-fg-2">{x.door ? 'Toelichting' : 'Let op'}: <T t={x.let_op} taal="nl" /></p>}
      <dl className="scores">
        <div><dt><Duid d={D.KRACHT[x.kracht]}>Kracht</Duid></dt><dd>{KRACHT[x.kracht]}</dd></div>
        <div><dt><Duid d={D.BEWIJS.koppeling}>Koppeling</Duid></dt><dd>{x.door ? `door ${x.door}` : x.let_op ? 'redactie, met kanttekening' : 'redactie'}</dd></div>
        <div><dt><Duid d={D.BEWIJS.bron} hier={c.map(y => `${y.naam}: ${y.ok ? 'ja' : 'nee'}.`).join(' ')} extra={<ul className="duid-lijst">{c.map(y => <li key={y.naam} data-ok={y.ok || undefined}>{y.ok ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}<span>{y.naam}<span className="sr-only">{y.ok ? ': ja' : ': nee'}</span></span></li>)}</ul>}>Bron na te lopen</Duid></dt><dd>{goed} van {c.length}</dd></div>
        <div><dt><Duid d={D.BEWIJS.groep}>Bron of model</Duid></dt><dd>{x.groep}</dd></div>
      </dl>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1"><Duidlabel d={D.REDEN[b.reden]} toon={telt ? 'stil' : 'leeg'} className="h-auto! min-h-[22px] text-left whitespace-normal">{REDEN[b.reden]}{b.door ? ` (${namen.get(b.door)})` : ''}</Duidlabel>{(telt || uit) && <button type="button" className="tekstknop" onClick={wissel}>{uit ? 'Weer meetellen' : 'Wat als dit wegvalt?'}</button>}{intrek && <button type="button" className="tekstknop" onClick={intrek}>Intrekken</button>}</p>
    </article></VertaalGroep>
  );
}

function Oordeel({ stelling, uitspraak, klaar }: { stelling: string; uitspraak: string; klaar: () => void }) {
  const [houding, zet] = useState<Houding | null>(null), [kracht, zetKracht] = useState<Kracht>('moderate'), [toelichting, zetT] = useState(''), [bezig, zetBezig] = useState(false), meld = useMelding();
  const stuur = (h: Houding | 'niet-relevant') => { zetBezig(true); api('/oordelen', { body: { stelling, uitspraak, houding: h, kracht, toelichting } }).then(() => { meld('Uw oordeel is bewaard.'); klaar(); }, e => { meld((e as Error).message); zetBezig(false); }); };
  if (!houding) return <div className="mt-2.5 flex flex-wrap items-center gap-2"><Btn className="h-8" onClick={() => zet('steunt')}>Pleit ervoor</Btn><Btn className="h-8" onClick={() => zet('weerspreekt')}>Pleit ertegen</Btn><button type="button" className="tekstknop px-1.5" disabled={bezig} onClick={() => stuur('niet-relevant')}>Gaat hier niet over</button></div>;
  return (
    <form className="mt-2.5 flex flex-col gap-3 rounded-[10px] bg-cine-surface-2 p-3.5 text-[14px]" onSubmit={e => { e.preventDefault(); stuur(houding); }}>
      <strong className="font-semibold">{houding === 'steunt' ? 'Pleit ervoor' : 'Pleit ertegen'}</strong>
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5"><legend className="float-left mr-4"><Duid d={D.BEWIJS.kracht}>Hoe sterk?</Duid></legend>{(['weak', 'moderate', 'strong'] as const).map(k => <label key={k} className="flex cursor-pointer items-center gap-1.5"><input type="radio" name={`k-${uitspraak}`} checked={kracht === k} onChange={() => zetKracht(k)} />{KRACHT[k]}</label>)}</fieldset>
      <label className="veld">Waarom? (mag leeg)<input className={invoer} value={toelichting} maxLength={500} onChange={e => zetT(e.target.value)} /></label>
      <div className="flex gap-2"><Btn type="submit" soort="hoofd" disabled={bezig}>Bewaar oordeel</Btn><Btn soort="kaal" onClick={() => zet(null)}>Annuleer</Btn></div>
    </form>
  );
}
