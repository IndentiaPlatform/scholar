// Een artikel laten maken, en de wiki als OKF-bundel lezen, meenemen en bewerkt terugbrengen.
import { Download, FileUp, LoaderCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kaft, Maakstand, OkfUitslag } from '../../shared/wiki.ts';
import { api, useApi } from '../api.ts';
import { Haal, Kopieer, useMelding, useTitel } from '../delen.tsx';
import { basePath, updateQuery, useLocation } from '../router.ts';
import { Btn, cn, invoer, Kop, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { aantal, useWiki, wikiHref } from './delen.tsx';

const MAX = 12, STAP = ['Citaten zoeken in de publicaties', 'Zinnen schrijven uit de citaten', 'De keurder leest elke zin naast het citaat', 'De keurder leest elke zin naast het citaat', 'Voorstel vastleggen'];
export function MakenDeel() {
  const { query } = useLocation(), id = query.get('opdracht');
  useTitel('Maken · Wiki');
  return id ? <Voortgang key={id} id={id} /> : <Opdracht />;
}
function Opdracht() {
  const { query } = useLocation(), kast = useApi<Kaft[]>('/wiki/kast'), meld = useMelding(), [onderwerp, zetO] = useState(query.get('onderwerp') ?? ''), [q, zetQ] = useState(''), [gekozen, zet] = useState<ReadonlySet<string>>(new Set((query.get('werken') ?? '').split(',').filter(Boolean).slice(0, MAX))), [bezig, zetB] = useState(false), veld = useRef<HTMLInputElement>(null);
  const maak = async () => {
    if (onderwerp.trim().length < 3) { veld.current?.focus(); return meld('Schrijf eerst waar het artikel over gaat.'); }
    if (!gekozen.size) return meld('Kies minstens één publicatie.');
    zetB(true);
    try { const { id } = await api<{ id: string }>('/wiki/maken', { body: { onderwerp: onderwerp.trim(), werken: [...gekozen] } }); updateQuery({ opdracht: id, onderwerp: null, werken: null }); } catch (e) { meld((e as Error).message); zetB(false); }
  };
  return (
    <Haal staat={kast} wat="Publicaties laden">{k => (
      <Vlak className="flex max-w-[780px] flex-col gap-4">
        <Kop onder="Het taalmodel kiest citaten en schrijft zinnen. De server houdt alleen citaten over die letterlijk in de publicatie staan. Een beoordelaar beslist wat op de pagina komt.">Maak een artikel</Kop>
        <label className="veld">Waar gaat het artikel over?<input ref={veld} className={invoer} maxLength={160} autoComplete="off" value={onderwerp} onChange={e => zetO(e.target.value)} /></label>
        <label className="veld">Zoek publicaties<input type="search" className={invoer} autoComplete="off" value={q} onChange={e => zetQ(e.target.value)} /></label>
        <Kastlijst k={k} q={q} gekozen={gekozen} wissel={(id, aan) => { if (aan && gekozen.size >= MAX) return meld(`Kies hooguit ${MAX} publicaties.`); const n = new Set(gekozen); if (aan) n.add(id); else n.delete(id); zet(n); }} />
        <div className="flex flex-wrap items-center gap-3"><Btn soort="hoofd" disabled={bezig} onClick={() => void maak()}>Maak een voorstel</Btn><span className="text-[13px] text-cine-fg-3" role="status">{aantal(gekozen.size, 'publicatie', 'publicaties')} gekozen, hooguit {MAX}</span></div>
      </Vlak>
    )}</Haal>
  );
}
function Kastlijst({ k, q, gekozen, wissel }: { k: Kaft[]; q: string; gekozen: ReadonlySet<string>; wissel: (id: string, aan: boolean) => void }) {
  const l = useMemo(() => {
    const t = q.toLowerCase().split(/\s+/).filter(Boolean);
    return k.filter(b => gekozen.has(b.id) || (t.length > 0 && t.every(x => `${b.titel} ${b.instituut} ${b.jaar}`.toLowerCase().includes(x)))).sort((a, b) => Number(gekozen.has(b.id)) - Number(gekozen.has(a.id)) || Number(b.paginas > 0) - Number(a.paginas > 0) || b.jaar - a.jaar);
  }, [k, q, gekozen]);
  if (!l.length) return <p className="text-[13px] text-cine-fg-3">{q.trim() ? 'Geen publicatie gevonden. Probeer een ander woord.' : `Zoek in ${k.length.toLocaleString('nl-NL')} publicaties. Van ${k.filter(b => b.paginas > 0).length} is de volledige tekst gelezen.`}</p>;
  return <><div className="flex max-h-[380px] flex-col overflow-y-auto rounded-[10px] border border-cine-line">{l.slice(0, 40).map(b => <label key={b.id} className="flex cursor-pointer gap-3 border-t border-cine-line px-3 py-2.5 text-[14px] leading-snug first:border-t-0 hover:bg-cine-surface-3"><input type="checkbox" className="mt-0.5" checked={gekozen.has(b.id)} onChange={e => wissel(b.id, e.target.checked)} /><span>{b.titel} <span className="text-cine-fg-3">{b.instituut}, {b.jaar}, {b.paginas ? aantal(b.paginas, 'pagina', "pagina's") : 'alleen de samenvatting'}</span></span></label>)}</div>{l.length > 40 && <p className="text-[13px] text-cine-fg-3">En nog {l.length - 40}. Maak de zoekvraag langer.</p>}</>;
}
function Voortgang({ id }: { id: string }) {
  const { ververs } = useWiki(), [v, zet] = useState<Maakstand>({ stap: 0, regels: [], weg: [], klaar: false });
  useEffect(() => {
    let weg = false, t = 0;
    const kijk = async () => {
      const s = await api<Maakstand>(`/wiki/maken/${id}`).catch((e: Error): Maakstand => ({ stap: 0, regels: [], weg: [], klaar: true, fout: e.message }));
      if (weg) return;
      if (s.klaar) await ververs().catch(() => {});
      zet(s); if (!s.klaar) t = window.setTimeout(() => void kijk(), 1200);
    };
    void kijk(); return () => { weg = true; clearTimeout(t); };
  }, [id, ververs]);
  return (
    <Vlak className="flex max-w-[780px] flex-col gap-4" aria-busy={!v.klaar}>
      <h2 className="font-disp text-[21px] font-semibold">{v.klaar ? (v.fout ? 'Er is geen voorstel gemaakt' : 'Het voorstel staat klaar') : 'Bezig met schrijven en keuren'}</h2>
      <ol className="stappen" aria-live="polite">{v.regels.map((r, i) => <li key={i} className="klaar">{r}</li>)}{!v.klaar && <li className="loopt flex items-center gap-2"><LoaderCircle size={15} className="draai" aria-hidden="true" />{STAP[v.stap] ?? 'Bezig'}</li>}</ol>
      {v.fout && <p className="text-[14px]">{v.fout}</p>}
      {v.weg.length > 0 && <details><summary>{aantal(v.weg.length, 'zin viel', 'zinnen vielen')} af</summary><ul className="lijst mt-2">{v.weg.map((x, i) => <li key={i}>{x.tekst || 'Lege zin'}<span className="block text-cine-fg-3">{x.reden}</span></li>)}</ul></details>}
      {v.klaar && <div className="flex gap-2">{v.voorstel && <LinkKnop soort="hoofd" href={wikiHref('beoordelen', { voorstel: v.voorstel })}>Bekijk het voorstel</LinkKnop>}<LinkKnop href={wikiHref('maken')}>Maak nog een artikel</LinkKnop></div>}
    </Vlak>
  );
}

export function OkfDeel() {
  const { w, lezer } = useWiki(), staat = useApi<Record<string, string>>('/wiki/okf'), { opnieuw } = staat, { query } = useLocation();
  useTitel('OKF · Wiki');
  useEffect(() => { opnieuw(); }, [w, opnieuw]);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <Vlak className="flex flex-col"><Kop onder="Open Knowledge Format: gewone Markdown met de herkomst bovenin elk bestand. De bundel werkt in elke editor en in elk hulpmiddel dat OKF leest.">Neem de wiki mee</Kop><div className="mt-auto"><LinkKnop soort="hoofd" download href={`${basePath}/api/v1/wiki/okf.zip`}><Download aria-hidden="true" />Download de bundel</LinkKnop></div></Vlak>
        {!lezer && <Inlezen />}
      </div>
      <Haal staat={staat} wat="Bundel laden">{o => {
        const namen = Object.keys(o), los = namen.filter(x => !x.startsWith('references/')), ref = namen.filter(x => x.startsWith('references/')), nu = o[query.get('bestand') ?? ''] !== undefined ? query.get('bestand')! : 'index.md';
        if (!namen.length) return <Leeg><p>De bundel is nog leeg.</p></Leeg>;
        const knop = (x: string) => <button key={x} type="button" aria-current={x === nu ? 'true' : undefined} onClick={() => updateQuery({ bestand: x }, { replace: true })} className={cn('cursor-pointer truncate rounded-[7px] px-2.5 py-1.5 text-left font-mono text-[12.5px] text-cine-fg-2 hover:bg-cine-surface-3', x === nu && 'bg-cine-surface-3 text-cine-fg')}>{x.replace('references/', '')}</button>;
        return <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"><nav aria-label="Bestanden" className="flex min-w-0 flex-col gap-0.5">{los.map(knop)}{ref.length > 0 && <details className="mt-2" open={nu.startsWith('references/')}><summary className="px-2.5 text-[13px]!">references, {aantal(ref.length, 'bestand', 'bestanden')}</summary><div className="mt-1 flex flex-col gap-0.5">{ref.map(knop)}</div></details>}</nav>
          <div className="min-w-0"><div className="mb-2 flex items-center justify-between"><h2 className="truncate font-mono text-[13px]">{nu}</h2><Kopieer tekst={o[nu]} wat="Kopieer" /></div><pre tabIndex={0} aria-label={nu} className="max-h-[70dvh] overflow-auto rounded-[10px] border border-cine-line bg-cine-surface p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-cine-fg-2">{o[nu]}</pre></div></div>;
      }}</Haal>
    </div>
  );
}
function Inlezen() {
  const { doe, bezig } = useWiki(), meld = useMelding(), [uit, zet] = useState<OkfUitslag[] | null>(null), [boven, zetBoven] = useState(false), veld = useRef<HTMLInputElement>(null);
  const lees = async (l: FileList | null) => {
    const f = [...(l ?? [])].filter(x => /\.md$/i.test(x.name)).slice(0, 20);
    if (!f.length) return meld('Kies een of meer .md-bestanden.');
    if (f.reduce((t, x) => t + x.size, 0) > 900_000) return meld('Samen zijn deze bestanden te groot. Kies er minder.');
    const bestanden = await Promise.all(f.map(async x => ({ naam: x.name, tekst: await x.text() })));
    void doe('/okf', { bestanden }, r => zet((r as { bestanden: OkfUitslag[] }).bestanden));
  };
  return (
    <Vlak className={cn('flex flex-col', boven && 'border-cine-accent')} onDragOver={e => { e.preventDefault(); zetBoven(true); }} onDragLeave={() => zetBoven(false)} onDrop={e => { e.preventDefault(); zetBoven(false); void lees(e.dataTransfer.files); }}>
      <Kop onder="Bewerkt in Obsidian of een andere editor? Scholar vergelijkt per zin en maakt van elk verschil een voorstel. Een nieuwe zin heeft een citaat nodig dat letterlijk in de publicatie staat.">Breng een bewerkt artikel terug</Kop>
      <input ref={veld} type="file" accept=".md,text/markdown" multiple className="sr-only" tabIndex={-1} aria-label="Kies OKF-bestanden" onChange={e => { void lees(e.target.files); e.target.value = ''; }} />
      <div className="mt-auto"><Btn disabled={bezig} onClick={() => veld.current?.click()}>{bezig ? <LoaderCircle className="draai" aria-hidden="true" /> : <FileUp aria-hidden="true" />}{bezig ? 'Vergelijken en keuren' : 'Kies .md-bestanden'}</Btn></div>
      {uit && <ul className="mt-4 flex flex-col gap-3 border-t border-cine-line pt-3 text-[14px]" role="status">{uit.map(u => <li key={u.naam}><p className="font-medium">{u.titel ?? u.naam}</p><p className="text-[13px] leading-normal text-cine-fg-3">{u.fout ?? (u.voorstel ? <>{[u.gewijzigd && `${u.gewijzigd} gewijzigd`, u.nieuw && `${u.nieuw} nieuw`, u.weg && `${u.weg} weg`, u.verplaatst && `${u.verplaatst} verplaatst`, u.kop && 'titel of koppen'].filter(Boolean).join(', ')}. <a href={wikiHref('beoordelen', { voorstel: u.voorstel })}>Bekijk het voorstel</a></> : 'Geen verschil met de wiki.')}</p>{!!u.afgevallen?.length && <details className="mt-1"><summary className="text-[13px]!">{aantal(u.afgevallen.length, 'zin viel', 'zinnen vielen')} af</summary><ul className="lijst mt-1.5">{u.afgevallen.map((x, i) => <li key={i}>{x.tekst}<span className="block text-cine-fg-3">{x.reden}</span></li>)}</ul></details>}</li>)}</ul>}
    </Vlak>
  );
}
