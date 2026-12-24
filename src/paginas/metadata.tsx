// Alle velden die Lexicon uit de rapporten las, naast wat het instituut op zijn site vermeldt.
import { Download, Files, MessagesSquare } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RecordsBulkBar, RecordsTable, type RecordsColumn } from '@indentia/ui/ops/cinematic/records';
import { Band } from '../band.tsx';
import type { Veld, WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { csvTekst, haalBestand } from '../csv.ts';
import { getal, Haal, useTitel } from '../delen.tsx';
import { Merk } from '../metadata-beeld.tsx';
import { Opdrachtstroom, past, Rubricering } from '../metadata-totaal.tsx';
import { href, navigate, updateQuery, useLocation, werkHref } from '../router.ts';
import type { TermCijfers } from '../termen.tsx';
import { HERKOMST, VELD } from '../../shared/duiding.ts';
import { Duid } from '../duid.tsx';
import { Btn, cn, invoer, Keuze, Kop, Leeg, Vlak } from '../ui.tsx';
import { OORDEEL } from '../velden.tsx';
import { T } from '../vertaal.tsx';
import { assistentHref } from './assistent.tsx';

interface Rij { id: string; werk: WerkKort; leesbaar: boolean; termen: number; velden: Veld[]; per: Map<string, Veld> }
interface Antwoord { cijfers: TermCijfers; werken: Omit<Rij, 'id' | 'per'>[] }
const PER = 60;
const KOLOM: [string, string, number][] = [['titel', 'Titel in het rapport', 320], ['datum', 'Datum', 150], ['documentnummer', 'Documentnummer', 170], ['auteur', 'Auteurs', 240], ['opdrachtgever', 'Opdrachtgever', 230], ['rubricering', 'Rubricering', 150], ['trefwoorden', 'Trefwoorden', 220], ['onderwerp', 'Onderwerp', 320]];
/** Namen en nummers vertalen we niet. */
const VERTAAL = new Set(['titel', 'onderwerp', 'trefwoorden', 'kennisgebied', 'ondertitel']);
const TOON = [['', 'Alle publicaties'], ['anders', 'Wijkt af van de site'], ['vollediger', 'Preciezer dan de site']] as const;

const SOORT = [['gelijk', 'bg-cine-positive', 'gelijk'], ['vollediger', 'bg-cine-accent', 'preciezer'], ['anders', 'bg-cine-warning', 'anders'], ['alleen-document', 'bg-cine-fg-4', 'niet op de site']] as const;

export function MetadataPagina() {
  useTitel('Metadata');
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Files} patroon="overig" titel="Metadata">Wat staat er op het titelblad, en klopt dat met de site van het instituut? Lexicon las de velden uit de publicaties zelf. Zo vindt u ook wat de site niet noemt, zoals de opdrachtgever. Is er geen PDF vrij beschikbaar, dan las Lexicon de pagina van het instituut.</Band>
      <Haal staat={useApi<Antwoord>('/metadata')} wat="Metadata laden">{d => <Inhoud d={d} />}</Haal>
    </div>
  );
}

function Inhoud({ d }: { d: Antwoord }) {
  const { query } = useLocation(), toon = (TOON.find(([k]) => k === query.get('toon'))?.[0] ?? ''), veld = query.get('veld') ?? '', keus = query.get('keus') ?? '', [kies, zetKies] = useState<ReadonlySet<string>>(new Set()), [dicht, zetDicht] = useState<ReadonlySet<string>>(new Set()), doos = useRef<HTMLDivElement>(null);
  const alle = useMemo<Rij[]>(() => d.werken.map(w => ({ ...w, id: w.werk.id, per: new Map(w.velden.map(v => [v.veld, v])) })), [d]), c = d.cijfers;
  const [zoek, zetZoek] = useState(''), [max, zetMax] = useState(PER), z = useDeferredValue(zoek.trim().toLowerCase());
  const lijst = useMemo(() => alle.filter(r => (!toon || r.velden.some(v => v.oordeel === toon)) && (!veld || r.per.has(veld)) && (!keus || past(r, keus)) && (!z || r.werk.titel.toLowerCase().includes(z) || r.velden.some(v => v.waarde.toLowerCase().includes(z)))), [alle, toon, veld, keus, z]);
  // Duizenden rijen tegelijk tekenen maakt de pagina traag; per instituut komen er steeds meer bij.
  const groepen = ['TNO', 'MARIN', 'NLR'].map(i => { const l = lijst.filter(r => r.werk.instituut === i); return { id: i, label: l.length > max ? `${i} (${max} van ${getal(l.length)})` : i, rows: l.slice(0, max), rest: l.length > max }; }).filter(g => g.rows.length);
  useEffect(() => zetMax(PER), [toon, veld, keus, z]);
  const perVeld = useMemo(() => { const m = new Map<string, { naam: string; n: number; per: Record<string, number> }>(); for (const r of alle) for (const v of r.velden) { const o = m.get(v.veld) ?? { naam: v.naam, n: 0, per: {} }; o.n++; const s = v.oordeel ?? 'alleen-document'; o.per[s] = (o.per[s] ?? 0) + 1; m.set(v.veld, o); } return [...m].map(([id, o]) => ({ id, ...o })).sort((a, b) => b.n - a.n || (a.naam < b.naam ? -1 : 1)); }, [alle]);
  const tabel = useRef<HTMLDivElement>(null), perk = (k: string) => updateQuery({ keus: k || undefined }, { replace: true });
  const gelezen = alle.filter(r => r.velden.length).length;
  // De tabel van de bibliotheek noemt zijn vinkjes in het Engels; een schermlezer krijgt ze hier in het Nederlands.
  useEffect(() => { for (const e of doos.current?.querySelectorAll('[aria-label^="Select"]') ?? []) { const id = e.closest('[data-row]')?.getAttribute('data-row'), r = alle.find(x => x.id === id); e.setAttribute('aria-label', r ? `Kies ${r.werk.titel}` : 'Kies alle rapporten'); } });

  const extra: [string, string, number][] = veld && !KOLOM.some(([k]) => k === veld) ? [[veld, perVeld.find(v => v.id === veld)?.naam ?? veld, 220]] : [];
  const kolommen: RecordsColumn<Rij>[] = [
    { id: 'rapport', label: 'Rapport', width: 330, footer: `${lijst.length} rapporten`, render: r => <a href={`${werkHref(r.id)}#metadata`} title={r.werk.titel} className="truncate font-medium text-cine-fg hover:text-cine-accent"><T t={r.werk.titel} taal={r.werk.taal} /></a> },
    { id: 'uitgever', label: 'Uitgever', width: 250, footer: `${lijst.filter(r => r.werk.uitgever.naam).length} bekend`, render: r => { const u = r.werk.uitgever, n = u.naam ?? u.reeks; return n ? <span className="flex min-w-0 items-center gap-2" title={[n, ...(u.met ?? [])].join(', ')}>{u.instituut && <Merk naam={u.instituut} />}<span className="truncate">{u.naam ? [u.naam === u.instituut ? '' : u.naam, ...(u.met ?? [])].filter(Boolean).join(', ') : u.reeks}</span></span> : <span className="text-cine-fg-3">niet vermeld</span>; } },
    ...[...extra, ...KOLOM].map(([id, label, width]): RecordsColumn<Rij> => ({ id, label, width, footer: `${lijst.filter(r => r.per.has(id)).length} gevonden`, render: r => { const v = r.per.get(id); return v ? <span className="flex min-w-0 items-center gap-2" title={`${v.waarde}${v.oordeel === 'anders' ? `\nDe site zegt: ${v.catalogus}` : ''}`}>{(v.oordeel === 'anders' || v.oordeel === 'vollediger') && <span className={cn('size-2 shrink-0 rounded-full', v.oordeel === 'anders' ? 'bg-cine-warning' : 'bg-cine-accent')}><span className="sr-only">{OORDEEL[v.oordeel].naam}: </span></span>}<span className={cn('truncate', !v.letterlijk && 'text-cine-fg-3')}>{VERTAAL.has(id) ? <T t={v.waarde} taal={v.letterlijk ? r.werk.taal : 'nl'} /> : v.waarde}</span></span> : <span className="text-cine-fg-3">{r.leesbaar ? '–' : 'geen leesbare tekst'}</span>; } })),
    { id: 'begrippen', label: 'Begrippen', width: 104, footer: getal(lijst.reduce((n, r) => n + r.termen, 0)), render: r => <span className="tabular-nums">{r.termen || '–'}</span> },
  ];
  const gekozen = kies.size ? alle.filter(r => kies.has(r.id)) : lijst;
  const csv = () => haalBestand('scholar-metadata.csv', csvTekst(['rapport', 'instituut', 'jaar', 'titel', 'veld', 'waarde', 'pagina', 'letterlijk', 'zekerheid volgens model', 'vergeleken met site', 'op de site'], gekozen.flatMap(r => r.velden.map(v => [r.id, r.werk.instituut, r.werk.jaar, r.werk.titel, v.naam, v.waarde, v.pagina ?? '', v.letterlijk ? 'ja' : 'nee', v.zekerheid ?? '', v.oordeel ? OORDEEL[v.oordeel].naam : '', v.catalogus ?? '']))));
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Cijfer n={c.velden} t={`velden uit ${getal(gelezen)} publicaties`} onder={`${getal(c.veldenLetterlijk)} letterlijk teruggevonden`} />
        <Cijfer n={c.gelijk} t={<Duid d={VELD.gelijk}>gelijk aan de site</Duid>} stip="bg-cine-positive" />
        <Cijfer n={c.anders} t={<Duid d={VELD.anders}>anders dan de site</Duid>} stip="bg-cine-warning" onder={`${getal(c.vollediger)} preciezer dan de site`} />
        <Cijfer n={c.alleenDocument} t={<Duid d={VELD['alleen-document']}>staan niet op de site</Duid>} onder="Alleen te vinden door het rapport te lezen" />
      </dl>
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_300px]"><Opdrachtstroom rijen={alle} nu={keus} kies={perk} /><Rubricering rijen={alle} nu={keus} kies={perk} /></div>
      <div ref={tabel} className="flex scroll-mt-20 flex-wrap items-center gap-3"><Keuze label="Welke rapporten" waarde={toon} kies={v => updateQuery({ toon: v }, { replace: true })} opties={TOON.map(([k, n]) => [k, n] as const)} />
        {veld && <Btn onClick={() => updateQuery({ veld: undefined }, { replace: true })}>Alleen met {perVeld.find(v => v.id === veld)?.naam.toLowerCase()} ×</Btn>}
        {keus && <Btn onClick={() => perk('')}>{keus.startsWith('rubricering:') ? 'Rubricering' : 'Opdrachtgever'}: {(keus.slice(keus.indexOf(':') + 1) || 'niet vermeld')} ×</Btn>}
        <input type="search" value={zoek} onChange={e => zetZoek(e.target.value)} placeholder="Zoek in alle metadata" aria-label="Zoek in alle metadata" className={cn(invoer, 'max-w-[280px]')} />
        <Btn className="ml-auto" onClick={csv}><Download aria-hidden="true" />CSV{kies.size ? ` van ${kies.size}` : ''}</Btn></div>
      {lijst.length ? <div ref={doos} className="relative overflow-hidden rounded-[12px] border border-cine-line bg-cine-surface">
        <RecordsTable className="max-h-[min(640px,calc(100dvh-190px))] min-h-[260px]" columns={kolommen} groups={groepen} collapsed={dicht} onToggleGroup={id => zetDicht(o => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; })} selected={kies} onSelectedChange={zetKies} onRowOpen={r => navigate(`${werkHref(r.id)}#metadata`)} freezeFirst={matchMedia('(min-width: 900px)').matches} bottomPad={kies.size ? 64 : 0} />
        <div className="pointer-events-none absolute inset-x-0 bottom-[52px] z-10 flex justify-center px-3 [&>*]:pointer-events-auto"><RecordsBulkBar count={kies.size} noun={['rapport gekozen', 'rapporten gekozen']} onClear={() => zetKies(new Set())} actions={[{ id: 'csv', label: 'CSV', icon: <Download />, onSelect: csv }, { id: 'vraag', label: 'Vraag de assistent', icon: <MessagesSquare />, disabled: kies.size > 6, onSelect: () => navigate(assistentHref(`Vergelijk deze rapporten: opdrachtgever, doel en belangrijkste uitkomst. ${gekozen.map(r => `"${r.werk.titel}" (${r.werk.instituut}, ${r.werk.jaar})`).join('; ')}`)) }]} /></div>
      </div> : <Leeg icoon={<Files />}><p>Geen rapport past bij deze keuze.</p><Btn onClick={() => navigate(href('/metadata'))}>Toon alles</Btn></Leeg>}
      {groepen.some(g => g.rest) && <Btn className="self-start" onClick={() => zetMax(m => m + 200)}>Toon meer publicaties</Btn>}
      <p className="klein-grijs flex flex-wrap items-center gap-x-4 gap-y-1"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-cine-warning" /><Duid d={VELD.anders}>anders dan de site</Duid></span><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-cine-accent" /><Duid d={VELD.vollediger}>preciezer dan de site</Duid></span><span>Grijze tekst staat niet letterlijk in het rapport; <Duid d={HERKOMST.afgeleid}>het taalmodel leidde die af</Duid>.</span></p>
      <Vlak><Kop onder="Kies een veld om alleen de rapporten te zien waar het in staat." rechts={<ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-cine-fg-2">{SOORT.map(([k, kleur, naam]) => <li key={k} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', kleur)} aria-hidden="true" />{naam}</li>)}</ul>}>Welke velden rapporten hebben, en of ze kloppen met de site</Kop>
        <ul className="grid gap-x-8 md:grid-cols-2">{perVeld.filter(v => v.n > 1).map(v => <li key={v.id}><button type="button" aria-pressed={veld === v.id} onClick={() => updateQuery({ veld: veld === v.id ? undefined : v.id }, { replace: true })} className={cn('-mx-2 grid w-[calc(100%+16px)] cursor-pointer grid-cols-[minmax(0,150px)_minmax(0,1fr)_88px] items-center gap-3 rounded-[8px] px-2 py-1.5 text-left text-[13.5px] text-cine-fg hover:bg-cine-surface-2', veld === v.id && 'bg-cine-surface-3')}><span className="truncate">{v.naam}</span><span className="flex h-2.5 gap-[2px] overflow-hidden rounded-[4px] bg-cine-surface-3" title={SOORT.filter(([k]) => v.per[k]).map(([k, , naam]) => `${v.per[k]} ${naam}`).join(', ')}>{SOORT.filter(([k]) => v.per[k]).map(([k, kleur]) => <i key={k} className={kleur} style={{ width: `${(v.per[k] / alle.length) * 100}%` }} />)}</span><span className="text-right text-[12.5px] text-cine-fg-3 tabular-nums">{v.n} van {alle.length}</span></button></li>)}</ul></Vlak>
      <p className="klein-grijs">Een taalmodel las de velden; de vergelijking met de site doet Scholar met vaste regels. Geen mens heeft ze nagekeken. Ziet u een fout, open dan het rapport: daar staat bij elk veld de pagina.</p>
    </div>
  );
}
const Cijfer = ({ n, t, onder, stip }: { n: number; t: ReactNode; onder?: string; stip?: string }) => <Vlak className="flex flex-col py-3.5!"><dd className="font-disp text-[28px] leading-tight font-semibold text-cine-fg tabular-nums">{getal(n)}</dd><dt className="order-2 flex items-center gap-2 text-[13.5px] text-cine-fg-2">{stip && <span className={cn('size-2 rounded-full', stip)} aria-hidden="true" />}{t}</dt>{onder && <dd className="order-3 mt-0.5 text-[12.5px] text-cine-fg-3">{onder}</dd>}</Vlak>;
