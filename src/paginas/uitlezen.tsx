// Een eigen document laten uitlezen door Lexicon en nakijken wat eruit kwam. De tekst gaat naar het taalmodel; bewaard
// worden alleen de begrippen, de velden en korte citaten, bij de persoon die is aangemeld.
import { ArrowRight, Check, Download, FileInput, FileText, LoaderCircle, Pencil, Search, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Band } from '../band.tsx';
import { soortVan } from '../../shared/soort.ts';
import type { DocumentKort, EigenDocument, EigenTerm, EigenVeld, TermKort, UitlezenStatus, Veld } from '../../shared/types.ts';
import { EerstAanmelden } from '../aanmelden.tsx';
import { api, useApi } from '../api.ts';
import { csvTekst, haalBestand } from '../csv.ts';
import { datumKort, getal, Haal, useMelding, useTitel } from '../delen.tsx';
import { leesBestand } from '../lees-bestand.ts';
import { href, navigate, termHref, useLocation } from '../router.ts';
import { MetTerm, UitlegLabel } from '../termen.tsx';
import { useSessie, useWaarheen } from '../sessie.ts';
import { HERKOMST } from '../../shared/duiding.ts';
import { Duidlabel } from '../duid.tsx';
import { Btn, cn, invoer, Keuze, Kop, Label, Leeg, PaginaKop, Vlak } from '../ui.tsx';
import { MetadataBeeld, TekenUitleg } from '../metadata-beeld.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { VeldenPaneel, VeldRij } from '../velden.tsx';

const docHref = (id: string) => href('/uitlezen', { id });
export function UitlezenPagina() {
  const { query } = useLocation(), id = query.get('id'), { gast } = useSessie();
  if (gast) return <div className="flex flex-col gap-5"><Band icoon={FileInput} patroon="materiaal" titel="Lees uw eigen document uit">Scholar haalt de begrippen, definities en metadata uit een rapport van u, en laat zien wat de gelezen rapporten van TNO, MARIN en NLR over diezelfde begrippen zeggen.</Band><EerstAanmelden titel="Hiervoor meldt u zich aan">Uw document is niet openbaar. Daarom hoort het resultaat bij uw account, en ziet niemand anders het.</EerstAanmelden></div>;
  return id ? <Een key={id} id={id} /> : <Kiezen />;
}

// ---- Kiezen en eerdere documenten
function Kiezen() {
  useTitel('Uitlezen');
  const staat = useApi<UitlezenStatus>('/uitlezen');
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={FileInput} patroon="materiaal" titel="Lees uw eigen document uit">Scholar haalt de begrippen, definities en metadata uit een rapport van u, en laat zien wat de gelezen rapporten van TNO, MARIN en NLR over diezelfde begrippen zeggen.</Band>
      <Haal staat={staat} wat="Uitlezen laden">{s => (
        <div className="flex flex-col gap-5">
          {s.beschikbaar ? <Bak s={s} /> : <p className="melding">Uitlezen is nu niet beschikbaar. {s.reden} {s.documenten.length > 0 && 'Wat eerder is gelezen, staat hieronder.'}</p>}
          {s.documenten.length > 0 && <section><Kop onder="Alleen u ziet deze lijst.">Uw documenten</Kop><Vlak className="p-0! md:p-0!"><ul>{s.documenten.map(d => <DocRij key={d.id} d={d} weg={staat.opnieuw} />)}</ul></Vlak></section>}
        </div>
      )}</Haal>
    </div>
  );
}

function Bak({ s }: { s: UitlezenStatus }) {
  const [boven, zetBoven] = useState(false), [bezig, zetBezig] = useState(''), [fout, zetFout] = useState(''), kies = useRef<HTMLInputElement>(null), waarheen = useWaarheen();
  const neem = async (b?: File | null) => {
    if (!b || bezig) return;
    zetFout(''); zetBezig(`${b.name} openen`);
    try {
      const g = await leesBestand(b, s.maxTekens, (i, n) => zetBezig(`Pagina ${i} van ${n} openen`));
      if (g.paginas.join('').replace(/\s/g, '').length < 200) throw new Error('In dit bestand staat geen leesbare tekst. Waarschijnlijk is het een scan; laat er eerst tekstherkenning op los.');
      zetBezig('Naar Lexicon sturen');
      const d = await api<DocumentKort>('/uitlezen', { body: g });
      navigate(docHref(d.id));
    } catch (e) { zetFout((e as Error).message); zetBezig(''); if (kies.current) kies.current.value = ''; }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div onDragOver={e => { e.preventDefault(); zetBoven(true); }} onDragLeave={() => zetBoven(false)} onDrop={e => { e.preventDefault(); zetBoven(false); void neem(e.dataTransfer.files[0]); }} className={cn('flex min-h-[250px] flex-col items-center justify-center gap-4 rounded-[14px] border-2 border-dashed border-cine-line-strong bg-cine-surface p-6 text-center transition-colors', boven && 'border-cine-accent bg-cine-surface-2')}>
        <span className="grid size-12 place-items-center rounded-[12px] bg-cine-surface-3 text-cine-accent">{bezig ? <LoaderCircle className="draai size-6" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}</span>
        {bezig ? <p role="status" className="text-[15px] text-cine-fg">{bezig}…</p> : <><div><p className="text-[16px] font-medium text-cine-fg">Sleep een PDF hierheen</p><p className="mt-1 text-[13.5px] text-cine-fg-3">of een tekstbestand (.txt, .md). Er worden ongeveer {Math.round(s.maxTekens / 2800)} pagina’s gelezen.</p></div><Btn soort="hoofd" onClick={() => kies.current?.click()}>Kies een bestand</Btn></>}
        <input ref={kies} type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" className="sr-only" tabIndex={-1} aria-label="Kies een bestand" onChange={e => void neem(e.target.files?.[0])} />
        {fout && <p role="alert" className="max-w-[60ch] text-[14px] text-cine-negative">{fout}</p>}
      </div>
      <Vlak toon="amber" className="flex flex-col gap-3 text-[14px] leading-relaxed text-cine-fg-2"><h2 className="flex items-center gap-2 text-[15px] font-semibold text-cine-fg"><TriangleAlert className="size-4 text-cine-warning" aria-hidden="true" />Geen vertrouwelijke documenten</h2>
        <p>De tekst van uw document gaat {waarheen}. Kies dus alleen iets wat daarheen mag.</p>
        <p>Uw browser opent het bestand; het bestand zelf wordt niet verstuurd. Scholar bewaart de tekst niet, wel de gevonden begrippen en velden met korte citaten. Die staan bij uw account tot u ze verwijdert.</p></Vlak>
    </div>
  );
}

function DocRij({ d, weg }: { d: DocumentKort; weg: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-cine-line px-4 py-3 first:border-0 md:px-5">
      <FileText className="size-4 shrink-0 text-cine-fg-3" aria-hidden="true" />
      <div className="min-w-[200px] flex-1"><a href={docHref(d.id)} className="text-[15px] font-medium [overflow-wrap:anywhere] text-cine-fg hover:text-cine-accent">{d.naam}</a><p className="text-[13px] text-cine-fg-3">{datumKort(d.op)}, {d.paginas} {d.paginas === 1 ? 'pagina' : "pagina's"}</p></div>
      {d.staat === 'bezig' ? <Label toon="keus"><LoaderCircle className="draai" aria-hidden="true" />{d.gedaan} van {d.delen} delen</Label> : d.staat === 'klaar' ? <p className="text-[13px] text-cine-fg-2 tabular-nums">{getal(d.termen)} begrippen, {d.velden} velden{d.velden > 0 && `, ${d.nagekeken} nagekeken`}</p> : <Label toon="nee">{d.staat === 'mislukt' ? 'niet gelukt' : 'onderbroken'}</Label>}
      <Verwijder d={d} klaar={weg} />
    </li>
  );
}
function Verwijder({ d, klaar, tekst }: { d: { id: string; naam: string }; klaar: () => void; tekst?: boolean }) {
  const meld = useMelding();
  return <Btn soort="kaal" aria-label={`Verwijder ${d.naam}`} onClick={() => { if (confirm(`“${d.naam}” en alles wat eruit is gehaald verwijderen?`)) api(`/uitlezen/${d.id}`, { body: { actie: 'verwijder' } }).then(() => { meld('Verwijderd.'); klaar(); }, e => meld((e as Error).message)); }}><Trash2 aria-hidden="true" />{tekst && 'Verwijder'}</Btn>;
}

// ---- Eén document
interface Antwoord { document: EigenDocument; bekend: Record<string, TermKort> }
function Een({ id }: { id: string }) {
  const staat = useApi<Antwoord>(`/uitlezen/${encodeURIComponent(id)}`), { opnieuw } = staat, bezig = staat.data?.document.staat === 'bezig';
  useEffect(() => { if (!bezig) return; const t = setInterval(opnieuw, 3000); return () => clearInterval(t); }, [bezig, opnieuw]);
  if (staat.fout) return <Leeg icoon={<FileInput />}><h1>Dit document is er niet</h1><p>{staat.fout.message} Een document is alleen te openen door wie het koos.</p><Btn onClick={() => navigate(href('/uitlezen'))}>Naar uw documenten</Btn></Leeg>;
  return staat.data ? <Uitkomst d={staat.data.document} bekend={staat.data.bekend} opnieuw={opnieuw} /> : <Haal staat={staat} wat="Document laden">{() => null}</Haal>;
}

function Uitkomst({ d, bekend, opnieuw }: { d: EigenDocument; bekend: Record<string, TermKort>; opnieuw: () => void }) {
  useTitel(d.naam);
  const open = d.velden.filter(v => !v.bevestigd).length, bezig = d.staat === 'bezig', meld = useMelding();
  const zet = (veld: string, bevestigd: boolean, waarde?: string) => api<EigenDocument>(`/uitlezen/${d.id}`, { body: { actie: 'veld', veld, bevestigd, ...(waarde !== undefined ? { waarde } : {}) } }).then(opnieuw, e => meld((e as Error).message));
  const csv = () => haalBestand(`${d.naam.replace(/\.[^.]+$/, '')}-begrippen.csv`, csvTekst(['begrip', 'Engels', 'afkorting', 'omschrijving door taalmodel', 'zin uit document', 'definitie in document', 'pagina', 'aantal', 'ook in rapporten'], d.termen.map(t => { const v = t.in[0]; return [t.nl, t.en ?? '', t.afkorting ?? '', v.omschrijving ?? '', v.citaat, v.bepaling ? 'ja' : 'nee', v.pagina, v.aantal, t.bekend && bekend[t.bekend] ? `${bekend[t.bekend].rapporten} rapporten` : '']; })));
  return (
    <div className="flex flex-col gap-5">
      <PaginaKop boven={<a href={href('/uitlezen')}>Uw documenten</a>} titel={<span className="[overflow-wrap:anywhere]">{d.naam}</span>} rechts={<>{d.termen.length > 0 && <Btn onClick={csv}><Download aria-hidden="true" />CSV</Btn>}<Verwijder d={d} tekst klaar={() => navigate(href('/uitlezen'))} /></>}>{datumKort(d.op)}, {d.gelezen < d.paginas ? `${d.gelezen} van de ${d.paginas}` : d.paginas} {d.paginas === 1 ? 'pagina' : "pagina's"} gelezen</PaginaKop>
      {bezig && <Vlak toon="keus" className="flex flex-col gap-2.5"><p role="status" className="flex items-center gap-2 text-[14.5px] text-cine-fg"><LoaderCircle className="draai size-4 text-cine-accent" aria-hidden="true" />Lexicon leest het document, {d.gedaan} van {d.delen} {d.delen === 1 ? 'deel' : 'delen'} klaar</p><span className="staaf h-1.5!"><i style={{ width: `${Math.max(3, (d.gedaan / d.delen) * 100)}%` }} /></span><p className="klein-grijs">U kunt deze pagina verlaten. Het lezen gaat door en het document staat straks in uw lijst.</p></Vlak>}
      {d.melding && <p className="melding">{d.melding}</p>}
      {d.velden.length > 0 && <Vlak id="metadata"><Kop onder="Links de plek in uw document, rechts wat Lexicon ervan maakte. Klopt het, bevestig het dan; klopt het niet, verbeter het." rechts={<Label toon={open ? 'amber' : 'goed'}>{open ? `${open} nog na te kijken` : 'alles nagekeken'}</Label>}>Metadata</Kop>
        <VeldenPaneel velden={d.velden} bron={false} eerst="velden" beeld={<div className="flex flex-col gap-3"><MetadataBeeld velden={d.velden} eigen link={p => `p. ${p}`} /><TekenUitleg eigen /></div>} rij={(v, actief, over) => <EigenRij key={v.veld} v={v} actief={actief} over={over} zet={zet} vast={bezig} />} /></Vlak>}
      {d.termen.length > 0 && <Termen d={d} bekend={bekend} />}
      {!bezig && d.termen.length === 0 && d.staat === 'klaar' && <Leeg icoon={<FileInput />}><p>Lexicon vond geen begrippen in dit document.</p></Leeg>}
      {(d.vervallen > 0 || d.ruis > 0) && !bezig && <p className="klein-grijs">{d.vervallen > 0 && `${d.vervallen} begrippen zijn weggelaten omdat ze nergens in uw document staan. `}{d.ruis > 0 && `${d.ruis} vondsten waren geen begrip maar bijvoorbeeld een kop of een maat.`}</p>}
    </div>
  );
}

function EigenRij({ v, actief, over, zet, vast }: { v: EigenVeld | Veld; actief: boolean; over: (id: string | null) => void; zet: (veld: string, bevestigd: boolean, waarde?: string) => Promise<unknown>; vast: boolean }) {
  const e = v as EigenVeld, [t, zetT] = useState<string | null>(null);
  return (
    <VeldRij v={v} actief={actief} over={over} bron={false} acties={t !== null ? undefined : <>
      {e.gelezen !== undefined && <Duidlabel d={HERKOMST.verbeterd} hier={`Lexicon las: ${e.gelezen}`}>door u verbeterd</Duidlabel>}
      {e.bevestigd ? <button type="button" className="tekstknop" onClick={() => void zet(v.veld, false)} disabled={vast} title="Klik om de bevestiging in te trekken"><Label toon="goed"><Check aria-hidden="true" />nagekeken</Label></button> : <button type="button" className="tekstknop px-1" disabled={vast} onClick={() => void zet(v.veld, true)}><Check size={14} aria-hidden="true" />Klopt</button>}
      <button type="button" className="tekstknop px-1" disabled={vast} onClick={() => zetT(v.waarde)}><Pencil size={13} aria-hidden="true" />Verbeter</button></>}>
      {t !== null && <form className="flex flex-col gap-2" onSubmit={x => { x.preventDefault(); void zet(v.veld, true, t.trim()).then(() => zetT(null)); }}><textarea autoFocus aria-label={v.naam} rows={t.length > 90 ? 3 : 1} maxLength={1200} className={cn(invoer, 'h-auto resize-y py-1.5')} value={t} onChange={x => zetT(x.target.value)} onKeyDown={x => { if (x.key === 'Escape') zetT(null); if (x.key === 'Enter' && !x.shiftKey) { x.preventDefault(); x.currentTarget.form!.requestSubmit(); } }} /><span className="flex gap-2"><Btn type="submit" soort="hoofd">Bewaar</Btn><Btn soort="kaal" onClick={() => zetT(null)}>Annuleer</Btn></span></form>}
    </VeldRij>
  );
}

function Termen({ d, bekend }: { d: EigenDocument; bekend: Record<string, TermKort> }) {
  const [q, zetQ] = useState(''), [wat, zetWat] = useState<'alle' | 'bekend' | 'nieuw' | 'letterlijk'>('alle'), [alles, zetAlles] = useState(false), [max, zetMax] = useState(40), z = q.trim().toLowerCase();
  const heeft = (t: EigenTerm) => !!t.bekend && !!bekend[t.bekend];
  const n = useMemo(() => ({ bekend: d.termen.filter(heeft).length, letterlijk: d.termen.filter(t => t.in[0].bepaling).length }), [d]); // eslint-disable-line
  const keus = d.termen.filter(t => (!z || [t.nl, t.en, t.afkorting, ...t.ook].some(x => x?.toLowerCase().includes(z))) && (wat === 'alle' ? alles || t.kern || !!z : wat === 'bekend' ? heeft(t) : wat === 'nieuw' ? !heeft(t) : t.in[0].bepaling));
  const l = keus.sort((a, b) => Number(b.in[0].bepaling) - Number(a.in[0].bepaling) || Number(heeft(b)) - Number(heeft(a)) || b.in[0].aantal - a.in[0].aantal), rest = d.termen.filter(t => !t.kern).length;
  return (
    <section>
      <Kop onder="Begrippen die uw document zelf uitlegt staan bovenaan, daarna de begrippen die ook in de gelezen rapporten voorkomen.">Begrippen en definities</Kop>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="relative min-w-[210px] flex-1 lg:max-w-[320px]"><span className="sr-only">Zoek een begrip</span><Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-cine-fg-3" aria-hidden="true" /><input type="search" className={cn(invoer, 'pl-9')} value={q} placeholder="Zoek een begrip" onChange={e => zetQ(e.target.value)} /></label>
        <Keuze label="Welke begrippen" waarde={wat} kies={v => { zetWat(v); zetMax(40); }} opties={[['alle', `Alle ${d.termen.length}`], ['letterlijk', `Zelf uitgelegd ${n.letterlijk}`], ['bekend', `Ook in de rapporten ${n.bekend}`], ['nieuw', `Alleen hier ${d.termen.length - n.bekend}`]]} />
        {wat === 'alle' && !z && rest > 0 && <label className="flex cursor-pointer items-center gap-2 text-[13.5px] text-cine-fg-2"><input type="checkbox" checked={alles} onChange={e => zetAlles(e.target.checked)} />Ook {rest} die weinig voorkomen</label>}
      </div>
      {l.length ? <Vlak className="p-0! md:p-0!"><ul>{l.slice(0, max).map(t => <EigenTermRij key={t.id} t={t} k={t.bekend ? bekend[t.bekend] : undefined} />)}</ul></Vlak> : <Leeg><p>Geen begrip past bij deze keuze.</p></Leeg>}
      {l.length > max && <Btn className="mt-3" onClick={() => zetMax(m => m + 80)}>Toon er meer ({getal(l.length - max)})</Btn>}
    </section>
  );
}
function EigenTermRij({ t, k }: { t: EigenTerm; k?: TermKort }) {
  const v = t.in[0], vormen = [t.nl, t.en, t.afkorting, ...t.ook];
  return (
    <VertaalGroep><li className="grid gap-x-6 gap-y-3 border-t border-cine-line px-4 py-4 first:border-0 md:px-5 lg:grid-cols-[210px_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0"><h3 className="text-[15.5px] leading-snug font-semibold text-cine-fg">{t.nl}</h3><p className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-cine-fg-3">{t.afkorting && <Label className="font-mono">{t.afkorting}</Label>}{t.en && t.en.toLowerCase() !== t.nl.toLowerCase() && <span lang="en">{t.en}</span>}</p><p className="mt-1 text-[12.5px] text-cine-fg-3">p. {v.pagina}, {v.aantal} keer genoemd</p></div>
      <div className="flex min-w-0 flex-col items-start gap-2"><UitlegLabel soort={soortVan(v)} />{!v.bepaling && v.omschrijving && <p className="text-[14.5px] leading-relaxed text-cine-fg"><T t={v.omschrijving} taal={v.taal} /></p>}<blockquote className="papier w-full text-[13.5px]"><T t={v.citaat} taal={v.taal} toon={<>“<MetTerm tekst={v.citaat} vormen={vormen} />”</>} maak={x => <MetTerm tekst={x} vormen={vormen} />} /></blockquote><VertaalKnop wat={t.nl} /></div>
      {k ? <div className="flex min-w-0 flex-col items-start gap-2 rounded-[10px] bg-cine-surface-2 p-3"><p className="text-[12.5px] text-cine-fg-3">In {k.rapporten} van de gelezen rapporten</p><p className="text-[14px] leading-relaxed text-cine-fg-2"><T t={k.uitleg} toon={k.soort === 'model' ? undefined : `“${k.uitleg}”`} /></p><p className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><UitlegLabel soort={k.soort} /><a href={termHref(k.id)} className="inline-flex items-center gap-1 text-[13px] text-cine-accent">Vergelijk<ArrowRight className="size-3.5" aria-hidden="true" /></a></p></div> : <p className="self-center text-[13px] text-cine-fg-3 max-lg:hidden">Niet in de gelezen rapporten</p>}
    </li></VertaalGroep>
  );
}
