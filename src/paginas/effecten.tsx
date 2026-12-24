// Effectketens: de drie van de redactie, en een keten uit elke publicatie of reeks publicaties die de lezer kiest.
import { ArrowRight, FlaskConical, MessagesSquare, RotateCcw, Share2, Sparkles, Target } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { GoalEffectChain, type GoalChainLink, type GoalChainNode } from '@indentia/ui/ops/effect';
import { Omslag } from '../omslag.tsx';
import { Band } from '../band.tsx';
import { beoordeel, hiaten, kernVan, tegengesproken } from '../../shared/keten.ts';
import { selecteer } from '../../shared/weeg.ts';
import { MAX_REEKS, type Aard, type Bewijs, type Indicator, type Keten, type KetenAntwoord, type KetenKort, type KetenMaak, type Stelling, type WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { basePath, href, ketenHref, ketenUit, stellingHref, updateQuery, useLocation, werkHref } from '../router.ts';
import { EXPLAINER, Fout, getal, Haal, KRACHT, Laden, StatusLabel, Uit, useTitel, Vindplaats, Weegbalk, WerkKlein } from '../delen.tsx';
import { aantalWerken, Bezig, samenHref, useKeusLijst, useKlus } from '../samenvatting.tsx';
import { Samenstellen } from '../samenstellen.tsx';
import { useSessie } from '../sessie.ts';
import * as D from '../../shared/duiding.ts';
import { Duid, Duidlabel, Duidvlak } from '../duid.tsx';
import { cn, invoer, Kies, Kop, Label, LinkKnop, PaginaKop, Tabs, Veldnaam, Vlak } from '../ui.tsx';
import { T, useVertaler, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { assistentHref } from './assistent.tsx';
import { Zij } from './begrippen.tsx';

interface Beeld { stellingen: Stelling[]; werken: Record<string, WerkKort> }
interface Antwoord extends Beeld { toelichting: string; ketens: Keten[]; klaar: KetenKort[] }
const KIES = { naar: ketenUit, knop: 'Maak effectketen', opnieuw: 'Maak opnieuw', vraag: 'Waar moet de keten over gaan?', voorbeeld: 'Mag leeg blijven. Bijvoorbeeld: geluid onder water' };

export function Effecten() {
  const { query } = useLocation(), ids = useMemo(() => [...new Set((query.get('werken') ?? '').split(',').filter(Boolean))].slice(0, MAX_REEKS), [query]);
  return ids.length ? <Gemaakt ids={ids} accent={query.get('let') ?? ''} /> : <Overzicht kies={query.get('keten')} />;
}
function Overzicht({ kies }: { kies: string | null }) {
  const staat = useApi<Antwoord>('/ketens');
  return <Haal staat={staat} wat="Effectketens laden">{d => {
    const k = d.ketens.find(x => x.id === kies);
    if (!k) return <Begin d={d} />;
    return <div className="flex flex-col gap-5"><Tabs label="Effectketens" items={[{ naam: 'Overzicht', href: href('/effecten'), nu: false }, ...d.ketens.map(x => ({ naam: x.titel, href: ketenHref(x.id), nu: x.id === k.id }))]} /><VertaalGroep key={k.id}><KetenView k={k} d={d} /></VertaalGroep></div>;
  }}</Haal>;
}

/** Kiezen waar de keten uit komt, of er een openen die al klaarligt. */
function Begin({ d }: { d: Antwoord }) {
  useTitel('Effectketens');
  const { ids, aan } = useKeusLijst(), w = useApi<Record<string, WerkKort>>(ids.length ? `/werken?id=${encodeURIComponent(ids.join(','))}` : null);
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Target} patroon="milieu" titel="Van maatregel naar effect">Kies een publicatie, of een reeks. Scholar haalt eruit welke maatregel tot welk effect leidt, hoe goed dat is onderbouwd en op welke aannames het rust. Bij elk stuk bewijs staat het citaat met de bladzijde.</Band>
      <div className="twee-kolom">
        <Vlak><Kop onder={`Een tot ${MAX_REEKS} publicaties. U kunt ze ook aanvinken in de zoekresultaten.`}>Nieuwe effectketen</Kop>{!aan ? <p className="melding">Een nieuwe keten maken kan nu niet: er is geen toegang tot een taalmodel. De ketens hieronder en hiernaast werken wel.</p> : ids.length && !w.data ? <Laden /> : <Samenstellen begin={ids} werken={w.data ?? {}} accent="" nieuw {...KIES} />}</Vlak>
        <VertaalGroep><Zij titel="Voorbeelden van de redactie"><ul className="flex flex-col gap-1">{d.ketens.map(k => <li key={k.id}><a href={ketenHref(k.id)} className="group -mx-2 flex items-start gap-3 rounded-[8px] px-2 py-2 hover:bg-cine-surface-2"><span className="min-w-0 flex-1"><span className="block text-[14.5px] font-medium text-cine-fg"><T t={k.titel} taal="nl" /></span><span className="mt-0.5 block text-[13px] leading-snug text-cine-fg-3"><T t={k.doel} taal="nl" /></span></span><ArrowRight className="mt-1 size-4 flex-none text-cine-fg-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" /></a></li>)}</ul></Zij></VertaalGroep>
      </div>
      {d.klaar.length > 0 && <Klaar l={d.klaar} />}
    </div>
  );
}
const TONEN = 12;
function Klaar({ l }: { l: KetenKort[] }) {
  const [q, zetQ] = useState(''), [alles, zetAlles] = useState(false), w = useApi<Record<string, WerkKort>>(`/werken?id=${encodeURIComponent(l.slice(0, MAX_REEKS).map(x => x.werk).join(','))}`), w2 = useApi<Record<string, WerkKort>>(l.length > MAX_REEKS ? `/werken?id=${encodeURIComponent(l.slice(MAX_REEKS, 2 * MAX_REEKS).map(x => x.werk).join(','))}` : null), w3 = useApi<Record<string, WerkKort>>(l.length > 2 * MAX_REEKS ? `/werken?id=${encodeURIComponent(l.slice(2 * MAX_REEKS, 3 * MAX_REEKS).map(x => x.werk).join(','))}` : null);
  const werken = useMemo(() => ({ ...w.data, ...w2.data, ...w3.data }) as Record<string, WerkKort>, [w.data, w2.data, w3.data]), woorden = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pas = l.filter(x => { const t = `${x.titel} ${x.doel} ${werken[x.werk]?.titel ?? ''} ${werken[x.werk]?.instituut ?? ''}`.toLowerCase(); return woorden.every(y => t.includes(y)); }), toon = alles || woorden.length ? pas : pas.slice(0, TONEN);
  return (
    <VertaalGroep><Vlak><Kop onder="Eén keten per rapport waarvan Scholar vooraf de volledige tekst las." rechts={<input type="search" className={cn(invoer, 'w-[220px]')} value={q} onChange={e => zetQ(e.target.value)} aria-label="Zoek in deze ketens" placeholder="Zoek in deze lijst" />}>Direct te openen</Kop>
      {pas.length === 0 && <p className="klein-grijs">Geen keten gevonden. Kies hierboven zelf publicaties.</p>}
      <ul className="keten-lijst">{toon.map(x => { const p = werken[x.werk]; return <li key={x.werk}><a href={ketenUit([x.werk])}>{p ? <Omslag w={p} stil className="w-[46px]" /> : <span className="w-[46px]" />}<span className="min-w-0"><strong><T t={x.titel} taal="nl" /></strong><span>{x.doel}</span><small>{p ? `${p.instituut} ${p.jaar} · ` : ''}{x.maatregelen} {x.maatregelen === 1 ? 'maatregel' : 'maatregelen'}, {x.effecten} {x.effecten === 1 ? 'effect' : 'effecten'}</small></span></a></li>; })}</ul>
      {toon.length < pas.length && <p className="mt-3"><button type="button" className="tekstknop" onClick={() => zetAlles(true)}>Toon alle {pas.length}</button></p>}
    </Vlak></VertaalGroep>
  );
}

const MaakLabel = () => <Duidlabel d={D.MAAKSEL.keten} toon="keus"><Sparkles aria-hidden="true" />Gemaakt door een taalmodel</Duidlabel>;
/** De keten uit gekozen publicaties. */
function Gemaakt({ ids, accent }: { ids: string[]; accent: string }) {
  const g = useKlus<KetenAntwoord>('/effectketen', ids, accent, true, 'De effectketen maken lukt nu niet. Probeer het opnieuw.'), w = useApi<Record<string, WerkKort>>(`/werken?id=${encodeURIComponent(ids.join(','))}`), x = g.klaar?.gemaakt, werken = g.klaar?.werken ?? w.data ?? {}, { gast } = useSessie();
  const { ids: gekozen, wis } = useKeusLijst(), een = ids.length === 1 ? werken[ids[0]!] : undefined, d = useMemo<Beeld>(() => ({ stellingen: [], werken }), [werken]);
  useTitel(x?.keten?.titel ?? 'Effectketen');
  // De keuze is gebruikt zodra de keten er staat; de lijst blijft hier onderaan staan.
  useEffect(() => { if (x && gekozen.length && gekozen.every(i => ids.includes(i))) wis(); }, [x]); // eslint-disable-line react-hooks/exhaustive-deps
  if (w.fout) return <Fout fout={w.fout} opnieuw={w.opnieuw} />;
  const rest = <Onderaan key={`${ids.join()}|${accent}`} x={x} ids={ids} accent={accent} werken={werken} klaar={!!w.data} opnieuw={x && !gast ? g.opnieuw : undefined} />;
  if (x?.keten) return <VertaalGroep><div className="flex flex-col gap-5"><KetenView k={x.keten} d={d} x={x} />{rest}</div></VertaalGroep>;
  return (
    <div className="flex flex-col gap-5">
      <PaginaKop boven={<><Label toon="keus"><Target aria-hidden="true" />Effectketen</Label><span>{aantalWerken(ids.length)}</span></>} titel={een ? <span className="block max-w-[60ch]"><T t={een.titel} taal={een.taal} /></span> : accent || 'Effectketen'} />
      <Vlak>{g.fout ? <Fout fout={g.fout} opnieuw={g.opnieuw} /> : !x ? <Bezig stap={g.stap} aantal={ids.length} /> : <div className="flex flex-col items-start gap-3"><h2 className="text-[17px]!">Hier kwam geen effectketen uit</h2><p className="max-w-[70ch] text-[15px] text-cine-fg-2"><T t={x.reden ?? ''} taal="nl" /></p><p className="klein-grijs">Een keten heeft een maatregel nodig en een effect dat daaruit volgt. Neem er een publicatie bij die een uitkomst geeft, of lees de samenvatting.</p><LinkKnop href={samenHref(ids, accent)}><Sparkles aria-hidden="true" />Samenvatting</LinkKnop></div>}</Vlak>
      {rest}
    </div>
  );
}
/** Welke publicaties meededen, en hoe de keten is gemaakt. */
function Onderaan({ x, ids, accent, werken, klaar, opnieuw }: { x?: KetenMaak; ids: string[]; accent: string; werken: Record<string, WerkKort>; klaar: boolean; opnieuw?: () => void }) {
  const naam = (l: string[]) => <ul className="compact">{l.map(id => werken[id] ? <WerkKlein key={id} w={werken[id]} /> : <li key={id}><a href={werkHref(id)}>{id}</a></li>)}</ul>;
  return (
    <div className="twee-kolom" id="publicaties">
      <Vlak><Kop onder="Haal er een weg, zet er een bij, of zeg waar de keten over moet gaan.">{x && !x.keten ? 'Andere keuze' : 'Publicaties in deze keten'}</Kop>{klaar ? <Samenstellen begin={x?.werken ?? ids} werken={werken} accent={accent} {...KIES} /> : <Laden />}</Vlak>
      <div className="flex min-w-0 flex-col gap-4">
        {x && x.stil.length > 0 && !!x.keten && <Zij titel="Leverden niets voor deze keten">{naam(x.stil)}<p className="klein-grijs mt-2">Ze zijn wel gelezen. Waarschijnlijk gaan ze over iets anders.</p></Zij>}
        {x && x.basis.niets.length > 0 && <Zij titel="Deden niet mee">{naam(x.basis.niets)}<p className="klein-grijs mt-2">Van deze publicaties is alleen de titel openbaar.</p></Zij>}
        {!!x?.keten && <Zij titel="Hoe deze keten is gemaakt">
          <p className="text-[13.5px] leading-normal text-cine-fg-2" title={`Taalmodel: ${x.model}`}>Een taalmodel las {[x.basis.volledig.length && `de volledige tekst van ${aantalWerken(x.basis.volledig.length)}`, x.basis.samenvatting.length && `de samenvatting van de auteurs bij ${aantalWerken(x.basis.samenvatting.length)}`].filter(Boolean).join(' en ')} en stelde de keten voor. De citaten komen letterlijk uit de publicaties. In een tweede ronde is elk citaat naast zijn hypothese gelegd{x.geschrapt ? `; ${getal(x.geschrapt)} ${x.geschrapt === 1 ? 'voorstel is' : 'voorstellen zijn'} geschrapt` : ''}.</p>
          <p className="mt-2 text-[13.5px] leading-normal text-cine-fg-2">Het oordeel volgt uit vaste regels. Een meting telt voor twee, een berekening voor één, een verwachting telt niet mee. Vanaf drie, zonder tegenspraak, heet een hypothese ondersteund. Publicaties met grotendeels dezelfde auteurs, en berekeningen van hetzelfde instituut, tellen samen als één bron.</p>
          <p className="klein-grijs mt-2">Geen mens heeft deze keten nagelezen.</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{opnieuw && <button type="button" className="tekstknop" onClick={opnieuw}><RotateCcw size={14} aria-hidden="true" />Maak opnieuw</button>}<Uit naar={`${EXPLAINER}/effectketen/`}>Uitleg over effectketens</Uit></p>
        </Zij>}
      </div>
    </div>
  );
}
const RAND = { goed: 'border-l-cine-positive', 'let-op': 'border-l-cine-warning', open: 'border-l-cine-line-strong' } as const;

const AARD: Record<Aard, string> = { meting: 'gemeten', berekening: 'berekend', verwachting: 'verwacht' };
/** `x`: gemaakt door een taalmodel. Zonder `x` is de keten van de redactie. */
function KetenView({ k, d, x }: { k: Keten; d: Beeld; x?: KetenMaak }) {
  useTitel(k.titel);
  const { query } = useLocation(), uit = (query.get('zonder') ?? '').split(',').filter(x => k.aannames.some(a => a.id === x)), stellingen = useMemo(() => new Map(d.stellingen.map(s => [s.id, s])), [d]);
  const jaren = useMemo(() => [...new Set([...k.hypothesen, ...k.aannames].flatMap(h => (h.stelling ? stellingen.get(h.stelling)!.bewijs : h.bewijs ?? []).map(b => b.jaar)))].sort(), [k, stellingen]);
  const [jaar, zetJaar] = useState<number | undefined>(undefined), [kies, zetKies] = useState<string | null>(null);
  const o = beoordeel(k, stellingen, { jaar, uit });
  const zet = (id: string) => updateQuery({ zonder: (uit.includes(id) ? uit.filter(x => x !== id) : [...uit, id]).join(',') }, { replace: true });
  const hyp = new Map(o.uitslag.hypotheses.map(h => [h.id, h]));
  const geraakt = (id: string) => (o.geraakt.has(id) ? <Duidvlak d={D.KETEN.opnieuw} className="opnieuw">opnieuw bekijken</Duidvlak> : null);
  // De tekening krijgt dezelfde taal als de tekst eronder. Alleen als een tekst verandert, tekent hij opnieuw.
  const vertaal = useVertaler('nl'), teksten = [k.doel, ...[...k.effecten, ...k.indicatoren, ...k.activiteiten].map(x => x.tekst)].map(t => vertaal(t).tekst), in_taal = teksten.join('\n');
  const [nodes, links] = useMemo<[GoalChainNode[], GoalChainLink[]]>(() => { const w = in_taal.split('\n'); let n = 0; return [
    [{ id: k.id, label: w[n++], layer: 'goal', provenance: 'analyst' }, ...k.effecten.map(e => ({ id: e.id, label: w[n++], layer: 'effect', provenance: 'analyst' }) as const), ...k.indicatoren.map(i => ({ id: i.id, label: w[n++], layer: 'indicator', provenance: 'public' }) as const), ...k.activiteiten.map(a => ({ id: a.id, label: w[n++], layer: 'activity', provenance: 'analyst' }) as const)],
    [...k.effecten.map(e => ({ from: e.id, to: k.id })), ...k.indicatoren.map(i => ({ from: i.id, to: i.effect })), ...[...new Set(k.hypothesen.map(h => `${h.oorzaak}>${h.effect}`))].map(x => { const [from, to] = x.split('>'); return { from, to }; })],
  ]; }, [k, in_taal]);
  const toon = (id: string) => { zetKies(id); const doel = k.effecten.some(e => e.id === id) ? id : k.indicatoren.find(i => i.id === id)?.effect ?? k.hypothesen.find(h => h.oorzaak === id)?.id; if (doel) document.getElementById(doel)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  return (
    <>
      <PaginaKop boven={<>{x && <MaakLabel />}<span>Doel: <T t={k.doel} taal="nl" /></span><VertaalKnop className="ml-2" wat="Effectketen" /></>} titel={<T t={k.titel} taal="nl" />} rechts={<>{x && <LinkKnop href="#publicaties"><Target aria-hidden="true" />Andere publicaties</LinkKnop>}{(!x || x.werken.length <= 8) && <LinkKnop href={assistentHref(x ? `Maak de effectketen uit ${x.werken.length === 1 ? `de publicatie ${x.werken[0]}` : `de publicaties ${x.werken.join(', ')}`}. Welke hypothesen zijn het zwakst onderbouwd, en welk onderzoek zou dat verhelpen?` : `Welke hypothesen in de effectketen "${k.titel}" zijn het zwakst onderbouwd, en welk onderzoek zou dat verhelpen?`)}><MessagesSquare aria-hidden="true" />Vraag de assistent</LinkKnop>}<LinkKnop href={x ? `${basePath}/api/v1/effectketen/rdf?${new URLSearchParams({ werken: x.werken.join(','), ...(x.let ? { let: x.let } : {}), vorm: 'ttl' })}` : `${basePath}/api/v1/ketens/${k.id}/rdf`} target="_blank" rel="noreferrer"><Share2 aria-hidden="true" />RDF</LinkKnop></>}><T t={x ? kernVan(k, o, x.werken.length - x.basis.niets.length) : k.kern} taal="nl" /></PaginaKop>
      <div className="hidden md:block"><GoalEffectChain className="keten h-[430px] rounded-[12px]" nodes={nodes} links={links} selectedId={kies} onSelect={toon} labels={{ analyst: x ? 'uit de publicaties' : 'door redactie', public: x ? 'waarden met citaat' : 'uit een rapport', goalChain: 'Van doel naar maatregel', activity: 'Maatregel', indicator: 'Maat' }} /><p className="klein-grijs mt-2">Van boven naar beneden: het doel, de effecten die eraan bijdragen, waaraan je dat afmeet, en de maatregelen. {x ? '“Uit de publicaties” haalde het taalmodel uit de tekst; “waarden met citaat” staan letterlijk in een publicatie.' : '“Door redactie” is opgesteld door de redactie; “uit een rapport” komt rechtstreeks uit een rapport.'} Kies een blok om naar de onderbouwing te gaan.</p></div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {jaren.length > 1 && <Kies label="Kijk met de kennis van" value={jaar ?? ''} onChange={e => zetJaar(e.target.value ? Number(e.target.value) : undefined)}><option value="">nu</option>{jaren.slice(0, -1).reverse().map(j => <option key={j} value={j}>{j}</option>)}</Kies>}
        {uit.length > 0 && <p className="melding" role="status">{uit.length === 1 ? 'Eén aanname staat' : `${uit.length} aannames staan`} uit. Alles wat daarop rust, is gemarkeerd. <button type="button" className="tekstknop" onClick={() => updateQuery({ zonder: undefined }, { replace: true })}>Alles weer aan</button></p>}
      </div>
      {k.effecten.map(e => { const u = o.effecten.get(e.id)!, hs = k.hypothesen.filter(h => h.effect === e.id), ind = k.indicatoren.filter(i => i.effect === e.id); return (
        <Vlak key={e.id} id={e.id} className="p-0! md:p-0!">
          <div className="grid gap-x-8 gap-y-3 p-4 md:grid-cols-[1.3fr_1fr] md:p-5"><div><Veldnaam>Effect</Veldnaam><h2 className="font-disp text-[20px] leading-snug font-semibold text-cine-fg"><T t={e.tekst} taal="nl" /></h2></div><div className={cn('border-l-[3px] pl-4', RAND[u.toon])}><p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-cine-fg">{D.EFFECT[u.kop] ? <Duid d={D.EFFECT[u.kop]}>{u.kop}</Duid> : u.kop}{geraakt(e.id)}</p><p className="mt-0.5 text-[13.5px] leading-normal text-cine-fg-2">{u.uitleg}</p></div></div>
          {ind.map(i => <Maat key={i.id} i={i} d={d} fijn={!!x} />)}
          <ol>{hs.map(h => { const r = hyp.get(h.id)!; return (
            <li key={h.id} id={h.id} className={cn('breek grid border-t border-cine-line lg:grid-cols-[200px_minmax(0,1fr)_280px]', kies === h.oorzaak && 'bg-cine-surface-2')}>
              <div className="p-4 pb-1 md:px-5 lg:py-5"><Veldnaam>Maatregel</Veldnaam><p className="text-[14px] leading-normal text-cine-fg-2"><T t={k.activiteiten.find(a => a.id === h.oorzaak)!.tekst} taal="nl" /></p></div>
              <div className="flex flex-col items-start gap-2.5 border-cine-line p-4 md:px-5 lg:border-l lg:py-5"><div><Veldnaam>{h.soort === 'alternatief' ? 'Andere verklaring' : 'Hypothese'}</Veldnaam><h3 className="text-[15.5px] leading-snug font-semibold text-cine-fg"><T t={h.tekst} taal="nl" /></h3></div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><StatusLabel status={r.status} punten={[r.support, r.contradict]} /><Weegbalk steun={r.support} tegen={r.contradict} klein />{geraakt(h.id)}</div>
                {r.flags.length > 0 && <p className="text-[13.5px] text-cine-warning"><Duid d={D.KETEN.wankelt}>Rust op een aanname die wordt tegengesproken</Duid></p>}
                <BewijsLijst x={h} d={d} jaar={jaar} stellingen={stellingen} />
              </div>
              <div className="border-cine-line p-4 pt-1 md:px-5 lg:border-l lg:py-5"><Veldnaam>Rust op</Veldnaam>{h.aannames.length === 0 && <p className="text-[14px] text-cine-fg-3">geen genoemde aannames</p>}<ul className="mt-1 flex flex-col gap-3">{h.aannames.map(id => { const a = k.aannames.find(y => y.id === id)!, st = o.aannames.get(id)!, weg = uit.includes(id); return <li key={id} className="flex flex-col items-start gap-1.5"><label className={cn('flex cursor-pointer gap-2 text-[14px] leading-[1.4]', weg && 'text-cine-fg-3 line-through')}><input type="checkbox" className="mt-[3px]!" checked={!weg} onChange={() => zet(id)} /><T t={a.tekst} taal="nl" /></label><span className="ml-[23px]">{weg ? <Duidvlak d={D.KETEN.weggevallen} className="opnieuw">weggevallen</Duidvlak> : <StatusLabel status={st.status} punten={[st.steun, st.tegen]} />}</span>{!weg && tegengesproken(st.status) && <span className="sr-only">Deze aanname wordt tegengesproken</span>}</li>; })}</ul></div>
            </li>
          ); })}</ol>
        </Vlak>
      ); })}
      {x ? <Vervolg k={k} o={o} d={d} toon={id => document.getElementById(id)?.scrollIntoView({ block: 'center' })} geraakt={geraakt} /> : <div className="grid gap-4 md:grid-cols-2">
        <Vlak><Kop>Besluit dat hierop rust</Kop><ul className="lijst">{k.besluiten.map(b => <li key={b.id}><Duidlabel d={D.KETEN.voorbeeld} className="mr-1.5">voorbeeld</Duidlabel><T t={b.tekst} taal="nl" /> {geraakt(b.id)}</li>)}</ul></Vlak>
        <Vlak><Kop>Les</Kop><ul className="lijst">{k.lessen.map(l => <li key={l.id}><T t={l.tekst} taal="nl" /> {geraakt(l.id)}</li>)}</ul></Vlak>
      </div>}
      {k.aannames.length > 0 && <Vlak><Kop onder="Zet hierboven een aanname uit om te zien wat er dan wankelt.">De aannames met hun bewijs</Kop>{k.aannames.map(a => <div key={a.id} id={a.id} className="border-t border-cine-line py-3.5 first-of-type:border-0"><p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14.5px] font-medium text-cine-fg"><T t={a.tekst} taal="nl" /><StatusLabel status={o.aannames.get(a.id)?.status ?? 'verondersteld'} punten={[o.aannames.get(a.id)?.steun ?? 0, o.aannames.get(a.id)?.tegen ?? 0]} /></p><BewijsLijst x={a} d={d} jaar={jaar} stellingen={stellingen} open /></div>)}</Vlak>}
      {!x && <p className="klein-grijs">De keten is opgesteld door de redactie, met hulp van AI; het oordeel wordt met vaste regels berekend. <Uit naar={`${EXPLAINER}/effectketen/`}>Uitleg over effectketens</Uit></p>}
    </>
  );
}
/** De waarden bij een effect, als staven op één schaal. Eén losse waarde krijgt geen staaf: er is niets om mee te vergelijken. */
function Maat({ i, d, fijn }: { i: Indicator; d: Beeld; fijn: boolean }) {
  const w = i.waarden.map(x => x.waarde), laag = Math.min(0, ...w), hoog = Math.max(0, ...w), breed = hoog - laag || 1, bronnen = [...new Map(i.waarden.map(x => [`${x.werk}|${x.pagina}`, x])).values()];
  // Waarden uit verschillende studies staan op één schaal, maar zijn niet onder dezelfde omstandigheden bepaald. Dan staat de studie erbij.
  const meer = fijn && new Set(i.waarden.map(x => x.werk)).size > 1, getal_ = (x: number) => x.toLocaleString('nl-NL', fijn ? { maximumFractionDigits: 4 } : { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <figure id={i.id} className="border-t border-cine-line px-4 py-4 md:px-5"><figcaption className="mb-2.5 flex flex-wrap items-center gap-2 text-[14px] font-medium text-cine-fg"><T t={i.tekst} taal="nl" />{fijn && i.eenheid && !i.tekst.toLowerCase().includes(i.eenheid.toLowerCase()) && <span className="font-normal text-cine-fg-3">{i.eenheid}</span>}{i.soort === 'model' && <Duidlabel d={D.BEREKEND} toon="leeg"><FlaskConical aria-hidden="true" />berekend, niet gemeten</Duidlabel>}</figcaption>
      <ul className="maat">{i.waarden.map(x => <li key={x.id}><span><T t={x.label} taal="nl" />{meer && <small className="block text-[12.5px] text-cine-fg-3">{d.werken[x.werk]?.instituut} {d.werken[x.werk]?.jaar}</small>}</span><span className={cn('staaf', w.length < 2 && 'invisible')}><i style={{ width: `${(Math.abs(x.waarde) / breed) * 100}%`, marginLeft: `${((Math.min(0, x.waarde) - laag) / breed) * 100}%` }} /></span><b>{getal_(x.waarde)}</b></li>)}</ul>
      <p className="klein-grijs mt-2">Bron: {bronnen.map((x, n) => { const b = d.werken[x.werk]; return b && <span key={n}>{n > 0 && '; '}{n > 0 && bronnen[n - 1]!.werk === x.werk ? null : <><a href={werkHref(x.werk)}><T t={b.titel} taal={b.taal} /></a>, </>}<Vindplaats werk={b} pagina={x.pagina} citaat={x.citaat} /></span>; })}</p></figure>
  );
}
/** Bij een gemaakte keten: wat de publicaties aanbevelen, en waar het bewijs te mager is. */
function Vervolg({ k, o, d, toon, geraakt }: { k: Keten; o: ReturnType<typeof beoordeel>; d: Beeld; toon: (id: string) => void; geraakt: (id: string) => ReactNode }) {
  const mist = hiaten(k, o), per = new Map<string, string[]>(), naam = new Map([...k.hypothesen, ...k.aannames].map(x => [x.id, x.tekst]));
  for (const m of mist) per.set(m.tekst, [...(per.get(m.tekst) ?? []), m.bij]);
  return (
    <div className={cn('grid items-start gap-4', k.besluiten.length > 0 && mist.length > 0 && 'md:grid-cols-2')}>
      {k.besluiten.length > 0 && <Vlak><Kop>Aanbevelingen in de publicaties</Kop><ul className="flex flex-col gap-4">{k.besluiten.map(b => { const w = b.bron && d.werken[b.bron.werk]; return <li key={b.id}><p className="text-[14.5px] text-cine-fg"><T t={b.tekst} taal="nl" /> {geraakt(b.id)}</p>{b.bron && w && <p className="mt-1 text-[13px] leading-normal text-cine-fg-3"><q><T t={b.bron.citaat} taal={b.bron.taal} /></q> <a href={werkHref(w.id)}>{w.instituut} {w.jaar}</a>, <Vindplaats werk={w} pagina={b.bron.pagina} citaat={b.bron.citaat} /></p>}</li>; })}</ul></Vlak>}
      {mist.length > 0 && <Vlak><Kop onder="Waar meer onderzoek het oordeel kan veranderen.">Wat nog ontbreekt</Kop><ul className="flex flex-col gap-4">{[...per].map(([tekst, bij]) => <li key={tekst}><p className="text-[14.5px] text-cine-fg"><T t={tekst} taal="nl" /></p><ul className="mt-1 flex flex-col gap-1">{bij.map(id => <li key={id}><button type="button" className="text-left text-[13.5px] leading-snug text-cine-fg-2 hover:text-cine-accent" onClick={() => toon(id)}><T t={naam.get(id)!} taal="nl" /></button></li>)}</ul></li>)}</ul></Vlak>}
    </div>
  );
}
function BewijsLijst({ x, d, jaar, stellingen, open = false }: { x: { stelling?: string; bewijs?: Bewijs[] }; d: Beeld; jaar?: number; stellingen: Map<string, Stelling>; open?: boolean }) {
  if (x.stelling) return <p className="klein-grijs">Getoetst met de stelling <a href={stellingHref(x.stelling)}><T t={stellingen.get(x.stelling)!.tekst} taal="nl" /></a></p>;
  // Wat meetelt staat vooraan.
  const l = selecteer(x.bewijs ?? [], { jaar }).sort((a, b) => Number(a.bewijs.telt === false) - Number(b.bewijs.telt === false)), los = l.filter(y => y.bewijs.telt === false).length, telt = l.length - los;
  const inhoud = <VertaalGroep><ul className="bewijs-kort">{l.map(({ bewijs: b, reden }) => <li key={b.id} className={reden === 'later' ? 'telt-niet' : undefined}><q><T t={b.citaat} taal={b.taal} /></q><small>{b.telt === false ? <Duid d={D.REDEN['telt-niet']}>Ter informatie</Duid> : <>{b.houding === 'steunt' ? 'Steunt' : 'Weerspreekt'}, <Duid d={b.aard ? D.AARD[b.aard] : D.KRACHT[b.kracht]}>{b.aard ? AARD[b.aard] : KRACHT[b.kracht]}</Duid></>} · <a href={werkHref(b.werk)}>{d.werken[b.werk].instituut} {b.jaar}</a>, <Vindplaats werk={d.werken[b.werk]} pagina={b.pagina} citaat={b.citaat} />{b.let_op ? <> · <T t={b.let_op} taal="nl" /></> : ''}{reden === 'later' && <> · <Duid d={D.REDEN.later}>bestond toen nog niet</Duid></>}</small></li>)}</ul><p className="mt-1.5"><VertaalKnop wat="Citaten" /></p></VertaalGroep>;
  return open ? inhoud : <details><summary>{telt > 0 || !los ? `${telt} ${telt === 1 ? 'bewijsstuk' : 'bewijsstukken'}${los ? ` en ${los} ter informatie` : ''}` : `${los} ${los === 1 ? 'citaat' : 'citaten'} ter informatie`}</summary>{inhoud}</details>;
}
