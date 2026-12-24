// Aanvoer: rapporten kiezen, laten omzetten door Docling en naar het Pulsar-topic sturen.
import { ChevronLeft, ChevronRight, CircleAlert, FileText, LoaderCircle, Pause, Play, Search, Send, Undo2, Waypoints } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CinematicTheme } from '@indentia/ui/ops/cinematic/core';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@indentia/ui/primitives/alert-dialog';
import { PortalContainerProvider } from '@indentia/ui/primitives/portal-container';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@indentia/ui/primitives/sheet';
import { IndentiaShell, useShellTheme } from '@indentia/ui/shell';
import { DISPLAY, FONT, GRAFIET, MONO, PAPIER } from '../../src/thema/palet.ts';
import { Btn, cn, invoer, Keuze as Keuzeknoppen, Kies, Label, Leeg, PaginaKop, type Toon, Vlak } from '../../src/ui.tsx';
import { useVers, vraag, type Detail, type Doe, type Keuze, type Lijst, type Regel, type StaatNaam, type Stand } from './api.ts';

const getal = (n: number) => n.toLocaleString('nl-NL');
const mv = (n: number, een: string, meer: string) => `${getal(n)} ${n === 1 ? een : meer}`;
const tijdstip = (t: string) => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Een schatting, dus grof afgerond. */
const duur = (s: number) => (s < 90 ? 'ongeveer een minuut' : s < 5400 ? `ongeveer ${Math.round(s / 60)} minuten` : s < 172_800 ? `ongeveer ${Math.round(s / 3600)} uur` : `ongeveer ${Math.round(s / 86_400)} dagen`);
const SOORT: Record<string, string> = { rapport: 'Rapport', artikel: 'Artikel', vakblad: 'Vakblad', congresbijdrage: 'Congresbijdrage', proefschrift: 'Proefschrift', presentatie: 'Presentatie', hoofdstuk: 'Hoofdstuk', boek: 'Boek', overig: 'Overig' };
const STAAT: Record<StaatNaam, readonly [string, Toon]> = {
  geen: ['Niet verstuurd', 'leeg'], wacht: ['In de rij', 'stil'], bezig: ['Docling leest', 'stil'], gereed: ['Klaar om te versturen', 'stil'], verstuurd: ['Verstuurd', 'goed'],
  mislukt: ['Mislukt', 'nee'], intrekken: ['Wordt ingetrokken', 'stil'], ingetrokken: ['Ingetrokken', 'leeg'],
};
const LOPEND: readonly StaatNaam[] = ['wacht', 'bezig', 'gereed', 'intrekken'];
const lopend = (s?: Stand) => !!s && LOPEND.some(x => s.tel[x]);

function StaatLabel({ r }: { r: Regel }) {
  const [t, toon] = STAAT[r.staat];
  return <Label toon={toon} className="tabular-nums">{r.staat === 'bezig' && <LoaderCircle className="draai" aria-hidden="true" />}{r.staat === 'mislukt' && <CircleAlert aria-hidden="true" />}{t}{r.staat === 'bezig' && ` ${r.gedaan ?? 0}/${r.paginas}`}</Label>;
}

/** Pulsar, de voortgang over de hele verzameling en waar Docling nu mee bezig is. */
function Voortgang({ s, zetPauze }: { s: Stand; zetPauze: (aan: boolean) => void }) {
  const alle = Math.max(1, s.verzameling.documenten), n = (k: StaatNaam) => s.tel[k] ?? 0, rij = n('wacht') + n('bezig') + n('gereed') + n('intrekken'), p = s.pulsar;
  const deel = (x: number, kleur: string, naam: string) => x > 0 && <span key={naam} title={`${naam}: ${getal(x)}`} style={{ width: `${(x / alle) * 100}%`, minWidth: 3, background: kleur }} />;
  return (
    <Vlak toon={p.staat === 'weg' ? 'amber' : undefined} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 text-[14px]">
          <p className="flex items-center gap-2 font-medium text-cine-fg"><span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full', p.staat === 'verbonden' ? 'bg-cine-positive' : p.staat === 'weg' ? 'bg-cine-warning' : 'bg-cine-fg-4')} />{p.staat === 'verbonden' ? 'Verbonden met Pulsar' : p.staat === 'weg' ? 'Pulsar is niet te bereiken' : 'Verbinding met Pulsar zoeken'}</p>
          <p className="mt-0.5 font-mono text-[12.5px] break-all text-cine-fg-3">{p.topic}</p>
          {p.staat === 'weg' && <p className="mt-1.5 max-w-[80ch] text-cine-fg-2">Het omzetten gaat door. Wat klaar is, blijft hier staan en gaat vanzelf weg zodra {p.url} weer antwoordt. De melding: {p.melding}</p>}
        </div>
        <Btn onClick={() => zetPauze(!s.pauze)}>{s.pauze ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}{s.pauze ? 'Verdergaan' : 'Pauzeren'}</Btn>
      </div>
      <div>
        <div className="mb-1.5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-[13.5px] text-cine-fg-2 tabular-nums">
          <p><strong className="font-semibold text-cine-fg">{getal(n('verstuurd'))}</strong> van {getal(s.verzameling.documenten)} verstuurd{rij > 0 && <>, {getal(rij)} in de rij</>}{n('mislukt') > 0 && <>, <span className="text-cine-negative">{getal(n('mislukt'))} mislukt</span></>}</p>
          {s.bladzijden > 0 && <p>nog {mv(s.bladzijden, 'bladzijde', 'bladzijden')} voor Docling{s.seconden ? `, ${duur(s.seconden)}` : ''}</p>}
        </div>
        <div className="balk" role="img" aria-label={`${n('verstuurd')} verstuurd, ${rij} in de rij, ${n('mislukt')} mislukt`}>{deel(n('verstuurd'), 'var(--cine-positive)', 'Verstuurd')}{deel(rij, 'var(--cine-accent)', 'In de rij')}{deel(n('mislukt'), 'var(--cine-negative)', 'Mislukt')}</div>
      </div>
      {s.pauze ? <p className="text-[13.5px] text-cine-fg-2">Gepauzeerd. Docling maakt het stuk af waar het mee bezig is; daarna gebeurt er niets tot u verdergaat.</p>
        : s.nu.length > 0 && <ul className="flex flex-col gap-1 text-[13.5px] text-cine-fg-2" aria-label="Nu bezig">{s.nu.map(x => <li key={x.id} className="flex min-w-0 items-center gap-2"><LoaderCircle size={14} className="draai shrink-0 text-cine-fg-3" aria-hidden="true" /><span className="min-w-0 truncate">{x.titel}</span><span className="shrink-0 text-cine-fg-3 tabular-nums">{x.gedaan} van {mv(x.paginas, 'bladzijde', 'bladzijden')}{x.ocr && ', met tekstherkenning'}</span></li>)}</ul>}
    </Vlak>
  );
}

function Bijzonderheden({ id, sluit, doe }: { id: string | null; sluit: () => void; doe: (d: Doe, ids: string[]) => void }) {
  const { d, fout } = useVers<Detail>(id && `document?id=${encodeURIComponent(id)}`, x => (x && LOPEND.includes(x.document.staat) ? 2000 : 30_000)), [deel, zet] = useState<'gegevens' | 'tekst' | 'bericht'>('gegevens');
  const w = d?.document.id === id ? d?.document : undefined, o = w?.omzetting;
  return (
    <Sheet open={!!id} onOpenChange={x => { if (!x) sluit(); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto border-cine-line bg-cine-bg p-0 sm:max-w-[720px]">
        <div className="flex flex-col gap-4 p-5 pr-14 md:p-6 md:pr-14">
          <div><SheetDescription className="text-[13px] text-cine-fg-3">{w ? `${w.instituut} · ${w.jaar} · ${SOORT[w.soort] ?? w.soort}` : 'Rapport'}</SheetDescription><SheetTitle className="font-disp mt-1 text-[20px] leading-snug font-semibold text-cine-fg">{w?.titel ?? 'Laden'}</SheetTitle></div>
          {fout && <p role="alert" className="text-[14px] text-cine-negative">{fout}</p>}
          {w && <>
            <div className="flex flex-wrap items-center gap-2"><StaatLabel r={w} />
              {!LOPEND.includes(w.staat) && <Btn soort="hoofd" onClick={() => doe('versturen', [w.id])}><Send aria-hidden="true" />{w.staat === 'verstuurd' ? 'Opnieuw versturen' : 'Versturen'}</Btn>}
              {LOPEND.includes(w.staat) && w.staat !== 'intrekken' && <Btn onClick={() => doe('stoppen', [w.id])}>Uit de rij halen</Btn>}
              {o && !LOPEND.includes(w.staat) && <Btn onClick={() => doe('omzetten', [w.id])}>Opnieuw omzetten en versturen</Btn>}
              {w.verstuurd && !LOPEND.includes(w.staat) && <Btn onClick={() => doe('intrekken', [w.id])}><Undo2 aria-hidden="true" />Intrekken</Btn>}</div>
            {w.fout && <p className="rounded-[8px] border border-cine-negative/45 p-3 text-[14px] text-cine-fg">{w.fout}</p>}
            <Keuzeknoppen label="Onderdeel" waarde={deel} kies={zet} opties={[['gegevens', 'Gegevens'], ['tekst', 'Tekst van Docling'], ['bericht', 'Bericht']]} />
            {deel === 'gegevens' && <dl className="feiten">
              {w.auteurs && <><dt>Auteurs</dt><dd>{w.auteurs.join('; ')}</dd></>}
              <dt>Datum</dt><dd>{w.datum}</dd>{w.nummer && <><dt>Nummer</dt><dd>{w.nummer}</dd></>}<dt>Omvang</dt><dd>{mv(w.paginas, 'bladzijde', 'bladzijden')}, {(w.bytes / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MB</dd>
              {w.licentie && <><dt>Licentie</dt><dd>{w.licentie}</dd></>}{w.besloten && <><dt>Markering</dt><dd>Dit rapport noemt zichzelf vertrouwelijk of beperkt verspreidbaar.</dd></>}<dt>Bij het instituut</dt><dd><a href={w.url} target="_blank" rel="noreferrer">{w.url}</a></dd>
              {w.verstuurd && <><dt>Verstuurd</dt><dd>{tijdstip(w.verstuurd)}{w.bericht && <>, bericht <code>{w.bericht}</code></>}</dd></>}
              {o && <><dt>Docling</dt><dd>versie {o.docling.docling}, {o.seconden < 90 ? `${o.seconden} seconden` : `${Math.round(o.seconden / 60)} minuten`}{o.ocr && ', met tekstherkenning omdat de PDF geen tekstlaag heeft'}</dd></>}
              {o && o.kaal.length > 0 && <><dt>Let op</dt><dd>Op {o.kaal.length === 1 ? `bladzijde ${o.kaal[0]}` : `de bladzijden ${o.kaal.join(', ')}`} liep Docling vast. Daar staat de kale tekst uit de PDF, zonder opmaak.</dd></>}
              {w.samenvatting && <><dt>Samenvatting</dt><dd>{w.samenvatting}</dd></>}
            </dl>}
            {deel === 'tekst' && (d!.tekst === null ? <Leeg icoon={<FileText size={20} />}><p>Docling heeft dit rapport nog niet omgezet.</p></Leeg> : <pre>{d!.tekst.length > 200_000 ? `${d!.tekst.slice(0, 200_000)}\n\n(Dit is het begin; het bericht bevat de hele tekst.)` : d!.tekst}</pre>)}
            {deel === 'bericht' && <><p className="text-[13.5px] text-cine-fg-2">Zo gaat het bericht naar Pulsar. De tekst in <code>body</code> is hier ingekort.</p><pre>{JSON.stringify(d!.voorbeeld, null, 2)}</pre></>}
          </>}
        </div>
      </SheetContent>
    </Sheet>
  );
}

const BEGIN = (): { f: Keuze; pagina: number } => { const q = new URLSearchParams(location.search); return { f: Object.fromEntries((['q', 'instituut', 'soort', 'van', 'tot', 'staat'] as const).flatMap(k => (q.get(k) ? [[k, q.get(k)!]] : []))), pagina: Math.max(1, Number(q.get('pagina')) || 1) }; };
const vraagtekst = (f: Keuze, pagina = 1) => new URLSearchParams([...Object.entries(f).filter(([, w]) => w), ...(pagina > 1 ? [['pagina', String(pagina)]] : [])]).toString();

interface Vraag { titel: string; tekst: ReactNode; knop: string; ja: () => void }
function Scherm() {
  const [{ f, pagina }, zetKeuze] = useState(BEGIN), [gekozen, zetGekozen] = useState<ReadonlySet<string>>(new Set()), [open, zetOpen] = useState<string | null>(null), [vraagje, zetVraag] = useState<Vraag | null>(null), [melding, meld] = useState<{ t: string; fout?: true } | null>(null);
  const stand = useVers<Stand>('stand', d => (lopend(d) || d?.pulsar.staat !== 'verbonden' ? 2000 : 8000)), s = stand.d, adres = useDeferredValue(vraagtekst(f, pagina));
  const lijst = useVers<Lijst>(`documenten?${adres}`, () => (lopend(s) && !s?.pauze ? 3000 : 20_000)), l = lijst.d;
  const kies = (x: Partial<Keuze>) => { zetKeuze(k => ({ f: { ...k.f, ...x }, pagina: 1 })); };
  useEffect(() => { history.replaceState(null, '', adres ? `?${adres}` : location.pathname); }, [adres]);
  useEffect(() => { if (!melding || melding.fout) return; const t = setTimeout(() => meld(null), 6000); return () => clearTimeout(t); }, [melding]);
  const laatste = l ? Math.max(1, Math.ceil(l.totaal / l.per)) : 1;
  useEffect(() => { if (l && pagina > laatste) zetKeuze(k => ({ ...k, pagina: laatste })); }, [l, pagina, laatste]);

  const stuur = async (doe: Doe, wat: { ids: string[] } | { keuze: Keuze }) => {
    try {
      const { aantal } = await vraag<{ aantal: number }>('opdracht', { doe, ...wat }), r = mv(aantal, 'rapport', 'rapporten');
      meld({ t: aantal === 0 ? 'Hier viel niets meer voor te doen.' : doe === 'stoppen' ? `${r} uit de rij gehaald.` : doe === 'intrekken' ? `${r} ${aantal === 1 ? 'wordt' : 'worden'} ingetrokken.` : `${r} in de rij gezet.` });
      zetGekozen(new Set());
    } catch (e) { meld({ t: (e as Error).message, fout: true }); }
    stand.nu(); lijst.nu();
  };
  const zetPauze = (aan: boolean) => { vraag('pauze', { aan }).then(stand.nu, (e: Error) => meld({ t: e.message, fout: true })); };
  const allesVersturen = () => {
    if (!l || !s) return;
    const n = l.teVersturen, r = mv(n, 'rapport', 'rapporten');
    zetVraag({
      titel: `${r} versturen?`, knop: `${r} versturen`, ja: () => void stuur('versturen', { keuze: f }),
      tekst: <>Samen hebben de gevonden rapporten {mv(l.paginas, 'bladzijde', 'bladzijden')}.{s.tempo ? ` In het tempo van nu doet Docling daar ${duur((l.paginas / s.tempo) * 60)} over.` : ' Hoe lang dat duurt, ziet u zodra Docling de eerste bladzijden heeft gelezen.'} Wat klaar is, gaat meteen naar Pulsar. U kunt altijd pauzeren, en na een herstart gaat het werk verder.</>,
    });
  };
  const opPagina = l?.documenten ?? [], allemaal = opPagina.length > 0 && opPagina.every(r => gekozen.has(r.id)), leeg = !Object.values(f).some(Boolean);
  const wissel = (ids: string[], aan: boolean) => zetGekozen(g => { const n = new Set(g); for (const i of ids) if (aan) n.add(i); else n.delete(i); return n; });
  const inRij = useMemo(() => (l ? LOPEND.reduce((n, x) => n + (l.facetten.staat[x] ?? 0), 0) : 0), [l]);
  const v = s?.verzameling;
  return (
    <div className="flex flex-col gap-5">
      <PaginaKop titel="Rapporten naar Pulsar">{v ? <>{getal(v.documenten)} rapporten van TNO, MARIN en NLR zitten in deze app, samen {mv(v.paginas, 'bladzijde', 'bladzijden')}. Docling maakt er hier tekst van. Daarna gaat elk rapport als bericht naar het topic.</> : 'Rapporten van TNO, MARIN en NLR.'}</PaginaKop>
      {(stand.fout || melding) && <p role={stand.fout || melding?.fout ? 'alert' : 'status'} className={cn('rounded-[8px] border p-3 text-[14px]', stand.fout || melding?.fout ? 'border-cine-negative/45 text-cine-fg' : 'border-cine-line bg-cine-surface text-cine-fg-2')}>{stand.fout ?? melding?.t}</p>}
      {v && v.documenten === 0 && <Leeg icoon={<FileText size={20} />}><p>Er zitten geen rapporten in dit image. Gebruik het image met de verzameling, of koppel haar op <code>/dataset</code>.</p></Leeg>}
      {s && v && v.documenten > 0 && <Voortgang s={s} zetPauze={zetPauze} />}

      {l && v && v.documenten > 0 && <Vlak className="flex flex-col gap-0 p-0 md:p-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-cine-line p-3.5 md:px-4">
          <label className="relative min-w-[220px] flex-1 basis-[260px]"><span className="sr-only">Zoek op titel, auteur of nummer</span><Search size={16} aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 text-cine-fg-3" /><input type="search" className={cn(invoer, 'pl-9')} placeholder="Zoek een rapport" value={f.q ?? ''} onChange={e => kies({ q: e.target.value })} /></label>
          <Keuzeknoppen label="Instituut" waarde={f.instituut ?? ''} kies={w => kies({ instituut: w })} opties={[['', 'Alle'], ...['TNO', 'MARIN', 'NLR'].map(i => [i, <>{i} <span className="text-cine-fg-3 tabular-nums">{getal(l.facetten.instituut[i] ?? 0)}</span></>] as const)]} />
          <Kies label="Soort" value={f.soort ?? ''} onChange={e => kies({ soort: e.target.value })}><option value="">alle</option>{Object.entries(l.facetten.soort).map(([k, n]) => <option key={k} value={k}>{SOORT[k] ?? k} ({getal(n)})</option>)}{f.soort && !l.facetten.soort[f.soort] && <option value={f.soort}>{SOORT[f.soort] ?? f.soort} (0)</option>}</Kies>
          <span className="flex items-center gap-2 text-[13px] text-cine-fg-3">Jaar{(['van', 'tot'] as const).map(k => <input key={k} inputMode="numeric" maxLength={4} aria-label={k === 'van' ? 'Vanaf jaar' : 'Tot en met jaar'} placeholder={k} className={cn(invoer, 'w-[68px] px-2.5')} value={f[k] ?? ''} onChange={e => kies({ [k]: e.target.value.replace(/\D/g, '') })} />)}</span>
          <Kies label="Stand" value={f.staat ?? ''} onChange={e => kies({ staat: e.target.value })}><option value="">alle</option>{(Object.keys(STAAT) as StaatNaam[]).filter(k => l.facetten.staat[k] || f.staat === k).map(k => <option key={k} value={k}>{STAAT[k][0]} ({getal(l.facetten.staat[k] ?? 0)})</option>)}</Kies>
        </div>
        <div className="flex min-h-[57px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-cine-line px-3.5 py-2.5 text-[14px] md:px-4">
          <p className="text-cine-fg-2 tabular-nums" aria-live="polite">{gekozen.size > 0 ? <><strong className="font-semibold text-cine-fg">{getal(gekozen.size)} gekozen</strong> <button type="button" className="tekstknop ml-2" onClick={() => zetGekozen(new Set())}>Keuze wissen</button></> : <>{mv(l.totaal, 'rapport', 'rapporten')}{leeg ? '' : ' gevonden'}, {mv(l.paginas, 'bladzijde', 'bladzijden')}</>}</p>
          <span className="flex flex-wrap gap-2">
            {gekozen.size > 0 ? <><Btn onClick={() => void stuur('stoppen', { ids: [...gekozen] })}>Uit de rij halen</Btn><Btn onClick={() => void stuur('intrekken', { ids: [...gekozen] })}><Undo2 aria-hidden="true" />Intrekken</Btn><Btn soort="hoofd" onClick={() => void stuur('versturen', { ids: [...gekozen] })}><Send aria-hidden="true" />{getal(gekozen.size)} versturen</Btn></>
              : <>{inRij > 0 && <Btn onClick={() => void stuur('stoppen', { keuze: f })}>{leeg ? 'Rij leegmaken' : inRij === 1 ? 'Uit de rij halen' : `Deze ${getal(inRij)} uit de rij halen`}</Btn>}<Btn soort="hoofd" disabled={l.teVersturen === 0} onClick={allesVersturen}><Send aria-hidden="true" />{l.teVersturen === 0 ? 'Alles is verstuurd of in de rij' : leeg ? `Alle ${getal(l.teVersturen)} versturen` : l.teVersturen === 1 ? 'Dit rapport versturen' : `Deze ${getal(l.teVersturen)} versturen`}</Btn></>}
          </span>
        </div>
        {l.totaal === 0 ? <div className="p-4"><Leeg icoon={<Search size={20} />}><p>Geen rapport past bij deze keuze.</p><Btn onClick={() => zetKeuze({ f: {}, pagina: 1 })}>Filters wissen</Btn></Leeg></div> : <div className="overflow-x-auto"><table className="aanvoer-tabel">
          <thead><tr><th className="w-9"><input type="checkbox" aria-label="Kies alles op deze pagina" checked={allemaal} onChange={e => wissel(opPagina.map(r => r.id), e.target.checked)} /></th><th>Rapport</th><th className="max-md:hidden">Instituut</th><th className="max-md:hidden">Jaar</th><th className="text-right! max-md:hidden">Bladzijden</th><th>Stand</th><th><span className="sr-only">Versturen</span></th></tr></thead>
          <tbody>{opPagina.map(r => (
            <tr key={r.id} data-gekozen={gekozen.has(r.id) ? 'ja' : undefined}>
              <td><input type="checkbox" aria-label={`Kies ${r.titel}`} checked={gekozen.has(r.id)} onChange={e => wissel([r.id], e.target.checked)} className="mt-[3px]" /></td>
              <td className="min-w-[200px]"><button type="button" onClick={() => zetOpen(r.id)} className="cursor-pointer text-left leading-snug font-medium text-cine-fg hover:text-cine-accent">{r.titel}</button>
                <p className="mt-0.5 text-[13px] text-cine-fg-3">{r.auteurs?.length ? `${r.auteurs.slice(0, 3).join('; ')}${r.auteurs.length > 3 ? ' e.a.' : ''}` : r.nummer ?? SOORT[r.soort] ?? r.soort}<span className="md:hidden"> · {r.instituut} {r.jaar} · {r.paginas} blz.</span>{r.besloten && ' · noemt zichzelf vertrouwelijk'}</p>
                {r.staat === 'mislukt' && r.fout && <p className="mt-1 text-[13px] text-cine-negative">{r.fout}</p>}</td>
              <td className="max-md:hidden">{r.instituut}</td><td className="tabular-nums max-md:hidden">{r.jaar}</td><td className="text-right tabular-nums max-md:hidden">{r.paginas}</td>
              <td><StaatLabel r={r} />{r.staat === 'verstuurd' && r.verstuurd && <p className="mt-1 text-[12.5px] whitespace-nowrap text-cine-fg-3">{tijdstip(r.verstuurd)}</p>}</td>
              <td className="text-right">{!LOPEND.includes(r.staat) && r.staat !== 'verstuurd' && <button type="button" className="tekstknop whitespace-nowrap" aria-label={`Verstuur ${r.titel}`} onClick={() => void stuur('versturen', { ids: [r.id] })}><Send size={14} aria-hidden="true" />{r.staat === 'mislukt' ? 'Opnieuw' : 'Verstuur'}</button>}</td>
            </tr>))}</tbody>
        </table></div>}
        {laatste > 1 && <nav aria-label="Pagina's" className="flex items-center justify-between gap-3 border-t border-cine-line px-4 py-2.5 text-[13.5px] text-cine-fg-2"><Btn soort="kaal" disabled={pagina <= 1} onClick={() => zetKeuze(k => ({ ...k, pagina: k.pagina - 1 }))}><ChevronLeft aria-hidden="true" />Vorige</Btn><span className="tabular-nums">Pagina {pagina} van {laatste}</span><Btn soort="kaal" disabled={pagina >= laatste} onClick={() => zetKeuze(k => ({ ...k, pagina: k.pagina + 1 }))}>Volgende<ChevronRight aria-hidden="true" /></Btn></nav>}
      </Vlak>}
      {v && v.documenten > 0 && <p className="max-w-[90ch] text-[13px] text-cine-fg-3">{v.datum && `Verzameld op ${new Date(v.datum).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}. `}{v.publicaties && v.weggelaten ? `Van de ${getal(v.publicaties)} publicaties in Scholar ontbreken er hier ${getal(v.weggelaten.zonder_pdf ?? 0)}, omdat het instituut er geen PDF van aanbiedt. ` : ''}{v.besloten > 0 && `${mv(v.besloten, 'rapport noemt', 'rapporten noemen')} zichzelf vertrouwelijk; zoek op "vertrouwelijk" om ze te zien. `}{v.bij_de_bron && 'Een rapport wordt bij het instituut opgehaald zodra u het omzet; daarvoor is internet nodig. '}{v.proef && 'Dit is een proefimage met een klein deel van de rapporten. '}{s && `De berichten krijgen als rechten: ${s.rechten.join(', ')}.`}</p>}

      <Bijzonderheden id={open} sluit={() => zetOpen(null)} doe={(d, ids) => void stuur(d, { ids })} />
      <AlertDialog open={!!vraagje} onOpenChange={o => { if (!o) zetVraag(null); }}><AlertDialogContent className="border-cine-line-strong bg-cine-surface-2"><AlertDialogHeader><AlertDialogTitle className="text-cine-fg">{vraagje?.titel}</AlertDialogTitle><AlertDialogDescription className="text-[14.5px] leading-relaxed text-cine-fg-2">{vraagje?.tekst}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Annuleren</AlertDialogCancel><AlertDialogAction onClick={() => vraagje?.ja()}>{vraagje?.knop}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

const GEEN: string[] = [];
export function App() {
  const [thema, zetThema] = useShellTheme(), donker = thema === 'dark', [gast, zetGast] = useState<HTMLElement | null>(null);
  return (
    <CinematicTheme palette={donker ? GRAFIET : PAPIER} scheme={donker ? 'dark' : 'light'} fontSans={FONT} fontMono={MONO} fontDisplay={DISPLAY} radius={10} className={cn('thema', donker && 'donker')}>
      <div ref={zetGast}><PortalContainerProvider container={gast}>
        <IndentiaShell appId="scholar" className="scholar zonder-apps" product={{ name: 'Scholar Aanvoer', accent: 'cyan', icon: <Waypoints size={13} aria-hidden="true" /> }} homeHref="./" locale="nl" locales={['nl']} theme={thema} onThemeChange={zetThema} sessionOptions={false} contextEndpoints={GEEN}><div className="inhoud">{gast && <Scherm />}</div></IndentiaShell>
      </PortalContainerProvider></div>
    </CinematicTheme>
  );
}
