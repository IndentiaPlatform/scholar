// Alle metadata die Lexicon uit een rapport las, in één beeld: wie vroeg erom, wie gaf het uit, wie schreef het, en wat staat er op het titelblad.
import { ArrowRight, BadgeCheck, BookOpen, Building2, CalendarDays, Check, CircleAlert, FileText, FolderKanban, Globe, Hash, Landmark, ListChecks, Megaphone, Plus, ShieldCheck, Sparkles, Tag, UserCheck, Users } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { INSTITUUT, namen, uitgeverVan } from '../shared/uitgever.ts';
import { INGEST, type Instituut, type Uitgever, type Veld, type VeldOordeel, type WerkKort } from '../shared/types.ts';
import { auteurHref, href, termHref } from './router.ts';
import { HERKOMST, VELD, type Duiding } from '../shared/duiding.ts';
import { Duid, Duidvlak } from './duid.tsx';
import { cn, LinkKnop } from './ui.tsx';
import { T, useKeus, VertaalGroep, VertaalKnop } from './vertaal.tsx';

/** Het blokje waaraan u een instituut in één oogopslag herkent. */
export const Merk = ({ naam, groot = false }: { naam: Instituut; groot?: boolean }) => <span className={cn('inline-grid shrink-0 place-items-center rounded-[6px] bg-cine-fg font-disp font-semibold tracking-[0.02em] text-cine-bg', groot ? 'h-9 px-2.5 text-[15px]' : 'h-[21px] px-1.5 text-[12px]')}>{naam}</span>;
/** De volle naam zonder de afkorting die al in het blokje staat. */
const voluit = (u: Uitgever) => (u.instituut && (!u.naam || u.naam === u.instituut) ? INSTITUUT[u.instituut] ?? u.instituut : u.naam!);
const bronTekst = (u: Uitgever, eigen: boolean) => (eigen ? 'Volgens de bron van het document' : u.uit === 'rapport' ? `Gelezen op het titelblad${u.pagina ? `, pagina ${u.pagina}` : ''}` : 'Uit de publicatielijst van het instituut');

/** Eén regel onder de titel: wie gaf dit uit, en voor wie. */
export function UitgeverRegel({ werk: w, className }: { werk: WerkKort; className?: string }) {
  const u = w.uitgever, eigen = w.id.startsWith(INGEST);
  return (
    <p className={cn('flex flex-wrap items-center gap-x-5 gap-y-1 text-[13.5px] leading-snug text-cine-fg-2', className)}>
      {u.naam ? <span className="flex min-w-0 items-center gap-2" title={bronTekst(u, eigen)}>{u.instituut ? <Merk naam={u.instituut} /> : <Landmark className="size-4 shrink-0 text-cine-fg-3" aria-hidden="true" />}<span><span className="text-cine-fg-3">Uitgever </span><span className="font-medium text-cine-fg">{voluit(u)}</span>{u.met?.length ? <span>, met {u.met.join(' en ')}</span> : null}{u.reeks ? <span className="text-cine-fg-3"> · {u.reeks}</span> : null}</span></span>
        : eigen ? <span className="flex min-w-0 items-center gap-2"><Merk naam={w.instituut} /><span className="text-cine-fg-3">Uitgever niet vermeld</span></span>
        : <span className="flex min-w-0 items-center gap-2" title="Het instituut noemt geen uitgever, wel waar de publicatie verscheen"><Merk naam={w.instituut} />{u.reeks ? <span><span className="text-cine-fg-3">Verschenen in </span><span className="font-medium text-cine-fg">{u.reeks}</span></span> : <span className="text-cine-fg-3">Uit de publicatielijst van {w.instituut}, uitgever niet vermeld</span>}</span>}
      {!u.instituut && u.naam && <span className="text-cine-fg-3">te vinden bij {w.instituut}</span>}
      {w.opdrachtgever && <span className="flex min-w-0 items-center gap-1.5" title="Gelezen in het rapport"><Megaphone className="size-3.5 shrink-0 text-cine-fg-3" aria-hidden="true" /><span><span className="text-cine-fg-3">In opdracht van </span>{w.opdrachtgever}</span></span>}
    </p>
  );
}

const TEKENS: Record<VeldOordeel | 'model', [ReactNode, string, Duiding]> = {
  gelijk: [<Check key="g" aria-hidden="true" />, 'text-cine-positive', VELD.gelijk], vollediger: [<Plus key="v" aria-hidden="true" />, 'text-cine-accent', VELD.vollediger],
  anders: [<CircleAlert key="a" aria-hidden="true" />, 'text-cine-warning', VELD.anders], 'alleen-document': [<FileText key="d" aria-hidden="true" />, 'text-cine-fg-3', VELD['alleen-document']], model: [<Sparkles key="m" aria-hidden="true" />, 'text-cine-fg-3', HERKOMST.afgeleid],
};
const tekenStijl = 'inline-block align-[-2px] [&_svg]:size-3.5';
const Teken = ({ s, extra }: { s: keyof typeof TEKENS; extra?: string }) => { const t = TEKENS[s]; return <Duidvlak d={t[2]} hier={extra} naam={t[2].naam} className={cn(tekenStijl, t[1])}>{t[0]}</Duidvlak>; };
const Tekens = ({ v }: { v: Veld }) => <span className="ml-1.5 inline-flex gap-1 whitespace-nowrap">{v.oordeel && v.oordeel !== 'alleen-document' && <Teken s={v.oordeel} extra={v.catalogus ? `Daar staat: ${v.catalogus.slice(0, 160)}` : undefined} />}{!v.letterlijk && !v.pagina && <Teken s="model" />}</span>;

type Icoon = ComponentType<{ className?: string }>;
const ICOON: Record<string, Icoon> = { datum: CalendarDays, documentnummer: Hash, documenttype: FileText, rapporttype: FileText, status: BadgeCheck, versie: ListChecks, rubricering: ShieldCheck, verspreiding: Globe, eigenaar: Building2, paginas: BookOpen, bijlagen: BookOpen, divisie: Building2, kennisgebied: Tag, contractnummer: FolderKanban, projectnummer: FolderKanban, ordernummer: FolderKanban, projectnaam: FolderKanban };
const EERST = ['datum', 'documentnummer', 'documenttype', 'status', 'versie', 'rubricering', 'verspreiding', 'eigenaar', 'divisie', 'paginas', 'bijlagen', 'contractnummer', 'projectnummer', 'ordernummer'];
const MENSEN = ['controle', 'goedkeuring', 'review-by', 'beoordelaars', 'projectleider', 'beheer', 'behoudende-afdeling', 'contact', 'vormgeving', 'samenwerking'];
const ELDERS = new Set(['opdrachtgever', 'organisatie', 'auteur', 'onderwerp', 'trefwoorden', 'kennisgebied', ...MENSEN]);
/** Een naam of code vertalen we niet. */
const NIET_VERTALEN = new Set(['organisatie', 'opdrachtgever', 'auteur', 'documentnummer', 'eigenaar', 'website', 'doi', 'contact', ...MENSEN]);

/** In één oogopslag wat Lexicon las: de velden die een lezer het vaakst zoekt, zonder ergens op te klikken. */
const STROOK = ['documentnummer', 'datum', 'opdrachtgever', 'contractnummer', 'projectnummer', 'status', 'rubricering', 'verspreiding', 'versie', 'documenttype', 'conferentie', 'eigenaar', 'divisie'];
export function LexiconStrook({ velden, className, max = 7, zonder = [] }: { velden: Veld[]; className?: string; max?: number; /** Wat er al boven staat. */ zonder?: string[] }) {
  const per = new Map(velden.filter(v => !zonder.includes(v.veld)).map(v => [v.veld, v])), l = [...STROOK.flatMap(n => per.get(n) ?? []), ...[...per.values()].filter(v => !STROOK.includes(v.veld) && !ELDERS.has(v.veld) && v.veld !== 'titel')].filter(v => v.waarde.length <= 70).slice(0, max), over = per.get('onderwerp');
  if (!l.length && !over) return null;
  return (
    <div className={cn('lexicon-strook', className)} title="Uit de publicatie gelezen door Indentia Lexicon">
      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-cine-accent" aria-label="Gelezen door Lexicon" />
      <div className="min-w-0">{over && <p className="text-cine-fg-2"><T t={over.waarde} taal="nl" /></p>}{l.length > 0 && <dl>{l.map(v => <div key={v.veld}><dt>{v.naam}</dt><dd>{v.waarde}</dd></div>)}</dl>}</div>
    </div>
  );
}

export interface BeeldProps {
  velden: Veld[]; taal?: string; uitgever?: Uitgever; instituut?: Instituut; auteurs?: string[]; termen?: number; kern?: { id: string; nl: string; en?: string; aantal: number }[]; alleTermen?: string;
  /** De plek in het document. */ link?: (pagina: number, citaat: string) => ReactNode; kop?: ReactNode; eigen?: boolean;
}
export function MetadataBeeld(p: BeeldProps) { return <VertaalGroep><Beeld {...p} /></VertaalGroep>; }

function Beeld({ velden, taal, uitgever, instituut, auteurs = [], termen, kern, alleTermen, link, kop, eigen = false }: BeeldProps) {
  const keus = useKeus(), per = new Map(velden.map(v => [v.veld, v])), opdracht = per.get('opdrachtgever'), auteur = per.get('auteur'), org = per.get('organisatie');
  const u = uitgever ?? (org ? uitgeverVan({ instituut: 'TNO', soort: 'eigen' }, velden) : undefined);
  const rest = velden.filter(v => !ELDERS.has(v.veld) && !(v.veld === 'titel' && v.oordeel === 'gelijk')), kort = rest.filter(v => v.veld !== 'titel' && v.waarde.length <= 64).sort((a, b) => plaats(a) - plaats(b)), lang = rest.filter(v => v.veld === 'titel' || v.waarde.length > 64);
  const mensen = velden.filter(v => MENSEN.includes(v.veld)), lijsten = [per.get('trefwoorden'), per.get('kennisgebied')].filter((v): v is Veld => !!v), onderwerp = per.get('onderwerp');
  // Staat er op het titelblad een organisatie waar de site personen noemt, dan tonen we de personen en het titelblad apart.
  const personen = auteurs.length ? auteurs : auteur ? namen(auteur.waarde) : [], anders = auteurs.length > 0 && auteur?.oordeel === 'anders' ? auteur : undefined;
  const wijs = (v?: Veld) => (v?.pagina && link ? <span className="text-[12px] whitespace-nowrap text-cine-fg-3">{link(v.pagina, v.fragment?.[1] ?? v.waarde)}</span> : null);
  const waarde = (v: Veld) => (NIET_VERTALEN.has(v.veld) ? v.waarde : <T t={v.waarde} taal={v.letterlijk ? taal : 'nl'} />);
  return (
    <div className="metadata-beeld">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">{kop}<VertaalKnop className="ml-auto" wat="Metadata" /></div>
      <ol className="opdrachtlijn">
        <Station icoon={Megaphone} naam="In opdracht van" leeg="Niet genoemd in het document" plek={wijs(opdracht)}>{opdracht && <>{namen(opdracht.waarde).map(n => <span key={n} className="partij">{n}</span>)}<Tekens v={opdracht} /></>}</Station>
        <Station icoon={Landmark} naam={eigen ? 'Organisatie' : 'Uitgever'} hoofd leeg="Niet vermeld" plek={wijs(org)}>{u?.naam ? <span className="flex items-start gap-2.5">{u.instituut && <Merk naam={u.instituut} groot />}<span className="min-w-0"><span className="block text-[15px] leading-snug font-semibold text-cine-fg">{voluit(u)}{org && <Tekens v={org} />}</span>{u.met?.length ? <span className="block text-[13px] text-cine-fg-2">met {u.met.join(' en ')}</span> : null}{!u.instituut && instituut && <span className="block text-[13px] text-cine-fg-3">Te vinden bij {instituut}</span>}</span></span> : u?.reeks ? <span className="text-[14.5px] font-medium text-cine-fg">{u.reeks}</span> : null}</Station>
        <Station icoon={Users} naam={personen.length === 1 ? 'Auteur' : 'Auteurs'} leeg="Niet vermeld" plek={wijs(auteur)}>{personen.length > 0 && <><span className="text-[14px] leading-relaxed">{personen.slice(0, 12).map((a, i) => <span key={a}>{i > 0 && ', '}{auteurs.length ? <a href={auteurHref(a)}>{a}</a> : a}</span>)}{personen.length > 12 && ` en ${personen.length - 12} anderen`}{auteur && !anders && <Tekens v={auteur} />}</span>{anders && <span className="mt-1 block text-[12.5px] text-cine-fg-3">Op het titelblad: {anders.waarde}</span>}</>}</Station>
      </ol>
      {kort.length > 0 && <dl className="feitenraster">{kort.map(v => { const I = ICOON[v.veld] ?? Tag; return <div key={v.veld}><dt><I className="size-3.5" aria-hidden="true" />{v.naam}</dt><dd>{waarde(v)}<Tekens v={v} /></dd>{wijs(v)}</div>; })}</dl>}
      {(onderwerp || lijsten.length > 0 || lang.length > 0 || mensen.length > 0 || !!kern?.length) && <dl className="inhoudslijst">
        {onderwerp && <Rij naam="Onderwerp" bij={wijs(onderwerp)}><span className="text-[14.5px] leading-relaxed text-cine-fg">{waarde(onderwerp)}</span><Tekens v={onderwerp} /></Rij>}
        {lijsten.map(v => <Rij key={v.veld} naam={v.naam} bij={wijs(v)}><span className="chips">{namen(v.waarde).map(x => <a key={x} className="chip" href={href('/zoeken', { q: x })}><T t={x} taal={taal} /></a>)}</span></Rij>)}
        {!!kern?.length && <Rij naam="Begrippen"><span className="chips items-center">{kern.map(k => <a key={k.id} className="chip" href={termHref(k.id)} title={`${k.aantal} keer in dit rapport`}>{keus === 'en' && k.en ? k.en : k.nl}{k.aantal > 1 && <span className="ml-1.5 text-[12px] text-cine-fg-3 tabular-nums">{k.aantal}×</span>}</a>)}{alleTermen && termen && termen > kern.length ? <LinkKnop soort="kaal" className="h-7 px-2" href={alleTermen}>Alle {termen}<ArrowRight className="size-3.5" aria-hidden="true" /></LinkKnop> : null}</span></Rij>}
        {lang.map(v => <Rij key={v.veld} naam={v.veld === 'titel' ? 'Titel in het rapport' : v.naam} bij={wijs(v)}>{waarde(v)}<Tekens v={v} />{v.veld === 'titel' && v.catalogus && <span className="block text-[12.5px] text-cine-fg-3">Op de site: {v.catalogus}</span>}</Rij>)}
        {mensen.length > 0 && <Rij naam="Betrokkenen"><ul className="flex flex-wrap gap-x-6 gap-y-1.5">{mensen.map(v => <li key={v.veld} className="flex items-start gap-1.5"><UserCheck className="mt-[3px] size-3.5 shrink-0 text-cine-fg-3" aria-hidden="true" /><span><span className="text-cine-fg-3">{v.naam}: </span>{v.waarde}<Tekens v={v} /> {wijs(v)}</span></li>)}</ul></Rij>}
      </dl>}
    </div>
  );
}
const plaats = (v: Veld) => { const i = EERST.indexOf(v.veld); return i < 0 ? 99 : i; };
function Station({ icoon: I, naam, hoofd, leeg, plek, children }: { icoon: Icoon; naam: string; hoofd?: boolean; leeg: string; plek?: ReactNode; children?: ReactNode }) {
  return <li data-hoofd={hoofd || undefined} data-leeg={!children || undefined}><p className="station-kop"><I className="size-3.5" aria-hidden="true" />{naam}<span className="ml-auto">{plek}</span></p><div className="min-w-0 text-[14px] text-cine-fg">{children || <span className="text-cine-fg-3">{leeg}</span>}</div></li>;
}
const Rij = ({ naam, bij, children }: { naam: string; bij?: ReactNode; children: ReactNode }) => <div><dt>{naam}</dt><dd>{children}{bij && <span className="ml-2">{bij}</span>}</dd></div>;

/** Wat de tekens betekenen. */
export const TekenUitleg = ({ eigen = false }: { /** een document zonder site om mee te vergelijken */ eigen?: boolean }) => <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-cine-fg-3">{(eigen ? ['model'] as const : ['gelijk', 'vollediger', 'anders', 'model'] as const).map(s => <Duid key={s} d={TEKENS[s][2]}><span className={cn(tekenStijl, 'mr-1.5', TEKENS[s][1])}>{TEKENS[s][0]}</span>{{ gelijk: 'gelijk aan de site', vollediger: 'preciezer dan de site', anders: 'anders dan de site', model: 'afgeleid door het taalmodel' }[s]}</Duid>)}</p>;
