// De hele tekst van een document achter elkaar, uit de DocLang of uit de Markdown, met de secties ernaast. Elke bladzijde houdt zijn nummer,
// zodat een verwijzing klopt en de PDF bij het instituut op dezelfde plek opent. Alles staat in de pagina: zoeken met de browser vindt het hele document.
import { ChevronLeft, ChevronRight, Check, Code, Copy, Download, ImageIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MAAKSEL } from '../shared/duiding.ts';
import { sectiesUit } from '../shared/opbouw.ts';
import type { DocumentMeta, Werk, WerkKort } from '../shared/types.ts';
import { ApiFout, type Staat } from './api.ts';
import { Fout, getal, Laden, Uit } from './delen.tsx';
import { herhaald, leesDocLang, leesMarkdownBlokken, type Blok, type Pagina } from './doclang.ts';
import { Duid } from './duid.tsx';
import { Formule } from './formule.tsx';
import { LeesKeuze, pdfHref } from './leeskeuze.tsx';
import { basePath } from './router.ts';
import { SectieKeuze, Secties } from './secties.tsx';
import { Rust, T, useVertaler, VertaalKnop } from './vertaal.tsx';

const mb = (n: number) => n >= 1e6 ? `${(n / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MB` : `${getal(Math.max(1, Math.round(n / 1000)))} kB`;
const bestand = (id: string, ext: string, download = false) => `${basePath}/api/v1/documenten/${id}.${ext}${download ? '?download=1' : ''}`;

/** Haalt de tekst van een document op en leest hem in: de DocLang, of de Markdown als die gevraagd is of er niets anders is. */
export function useTekst(m: DocumentMeta | undefined, als?: 'md'): Staat<Pagina[]> {
  const md = als === 'md' || !m?.doclang, url = m ? bestand(m.id, md ? 'md' : 'dclg.xml') : null;
  const [s, zet] = useState<{ url: string | null; data?: Pagina[]; fout?: ApiFout }>({ url: null }), [n, tel] = useState(0);
  useEffect(() => {
    if (!url) return;
    const c = new AbortController();
    zet({ url });
    fetch(url, { signal: c.signal }).then(async r => {
      if (!r.ok) throw new ApiFout(r.status, r.status === 503 ? 'De tekst van dit document is nu niet bereikbaar. Probeer het over een minuut opnieuw.' : `De server gaf een fout (${r.status}).`);
      zet({ url, data: (md ? leesMarkdownBlokken : leesDocLang)(await r.text()) });
    }).catch(e => { if (!c.signal.aborted) zet({ url, fout: e instanceof ApiFout ? e : new ApiFout(0, 'Dit bestand is niet geladen. Controleer uw netwerk en probeer het opnieuw.') }); });
    return () => c.abort();
  }, [url, md, n]);
  // Wisselt de lezer van vorm, dan hoort de vorige tekst daar niet meer bij.
  const hier = s.url === url ? s : { url };
  return { data: hier.data, fout: hier.fout, laden: !hier.data && !hier.fout, opnieuw: () => tel(x => x + 1) };
}

/** Waar de lezer heen moet. `tik` telt mee, zodat dezelfde verwijzing opnieuw naar zijn plek schuift. */
export interface Plek { p: number; blok?: string; tik: number }
const ADRES: Record<string, string> = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/', 'CC0': 'https://creativecommons.org/publicdomain/zero/1.0/' };

interface LeesProps { m: DocumentMeta; w: Werk; kort: WerkKort; tekst: Staat<Pagina[]>; als?: 'md'; pagina: number; plek: Plek; naar: (p: number, blok?: string) => void; opPagina: (p: number) => void; /** Een klik kiest een alinea, als vraag voor de assistent. */ kiesbaar: boolean; /** Er is plaats voor de secties naast de tekst. */ zij: boolean }
export function Leestekst({ m, w, kort, tekst, als, pagina, plek, naar, opPagina, kiesbaar, zij }: LeesProps) {
  const [bron, zetBron] = useState(false), ruw = bron && als === 'md', paginas = tekst.data, stuk = m.delen ? 'deel' : 'pagina', Stuk = m.delen ? 'Deel' : 'Pagina', deel = m.delen ? 'deel' : 'p.';
  const { koppen, secties, weg, diep } = useMemo(() => {
    const koppen = paginas?.flatMap(p => p.blokken).filter(b => b.soort === 'heading') ?? [], secties = sectiesUit(koppen.map((b, i) => ({ t: b.tekst, p: b.pagina, i })));
    return { koppen, secties, weg: herhaald(paginas ?? []), diep: new Map(secties.map(s => [koppen[s.i]!.id, s.n])) };
  }, [paginas]);
  // De broncode heeft geen koppen om op te letten; daar telt de bladzijde.
  const [kop, zetSectie] = useState(-1), sectie = ruw ? secties.findLastIndex(s => s.p <= pagina) : kop, ga = (n: number) => { const k = koppen[secties[n]!.i]!; naar(k.pagina, k.id); zetSectie(n); };
  const stap = (n: number) => naar(Math.min(Math.max(n, 1), m.paginas)), metZij = zij && secties.length > 1;
  const keuze = secties.length > 1 && <SectieKeuze lijst={secties} nu={sectie} ga={ga} deel={deel} className={metZij ? 'als-geen-zij' : undefined} />;
  return (
    <>
      {metZij && <Secties lijst={secties} nu={sectie} ga={ga} deel={deel} />}
      <section aria-label="Document" className="leesvlak">
        <div className="leesbalk">
          <LeesKeuze w={kort} nu={als ?? 'lezen'} pagina={pagina} />
          <div className="flex items-center gap-1 text-[13px] whitespace-nowrap text-cine-fg-2">
            <button type="button" className="icoonknop" aria-label={`${m.delen ? 'Vorig' : 'Vorige'} ${stuk}`} disabled={pagina <= 1} onClick={() => stap(pagina - 1)}><ChevronLeft aria-hidden="true" /></button>
            <label className="flex items-center gap-1.5">{Stuk}<input key={pagina} inputMode="numeric" defaultValue={pagina} aria-label={`Ga naar ${stuk}`} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const n = Math.trunc(Number(e.target.value)); if (n > 0 && n !== pagina) stap(n); else e.target.value = String(pagina); }} className="h-7 w-[44px] rounded-[7px] border border-cine-line-strong bg-cine-surface text-center text-cine-fg tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-cine-accent" /></label><span className="tabular-nums">van {m.paginas}</span>
            <button type="button" className="icoonknop" aria-label={`${m.delen ? 'Volgend' : 'Volgende'} ${stuk}`} disabled={pagina >= m.paginas} onClick={() => stap(pagina + 1)}><ChevronRight aria-hidden="true" /></button>
          </div>
          {keuze}
          <div className="ml-auto flex items-center gap-3">{als === 'md' && <button type="button" className="tekstknop" aria-pressed={bron} onClick={() => zetBron(!bron)}><Code size={14} aria-hidden="true" />{bron ? 'Opgemaakt' : 'Broncode'}</button>}{ruw && paginas ? <Kopieer tekst={paginas.map(p => p.bron).join('\n\n')} /> : <VertaalKnop klein={!zij} wat="Document" />}</div>
        </div>
        {tekst.fout ? <div className="leesinhoud"><Fout fout={tekst.fout} opnieuw={tekst.opnieuw} /></div> : !paginas ? <div className="leesinhoud"><Laden wat="Document openen" /></div> : <Vellen key={`${als}|${ruw}`} paginas={paginas} taal={w.taal} ruw={ruw} plek={plek} opPagina={opPagina} opKop={id => zetSectie(secties.findIndex(s => koppen[s.i]!.id === id))} diep={diep} weg={weg} kies={kiesbaar ? naar : undefined} pdf={kort.pdf} bij={w.instituut} deel={deel} />}
        <footer className="leesvoet">
          {m.licentie ? <span>Licentie: {ADRES[m.licentie] ? <a href={ADRES[m.licentie]} target="_blank" rel="noreferrer">{m.licentie}</a> : m.licentie}, volgens {m.ingest ? 'de bron' : 'het document zelf'}</span> : !m.ingest && <span>De rechten blijven bij de uitgever.</span>}
          {(m.licentie || m.ingest) && ([['md', 'Markdown', m.md], ['dclg.xml', 'DocLang', m.doclang]] as const).map(([ext, naam, b]) => b && <a key={ext} href={bestand(m.id, ext, true)} download className="inline-flex items-center gap-1" aria-label={`${naam} downloaden, ${mb(b.bytes)}`}><Download size={13} aria-hidden="true" />{naam} ({mb(b.bytes)})</a>)}
          {!kort.pdf && !w.zonderAdres && <Uit naar={w.url}>Pagina bij {m.ingest ? 'de bron' : w.instituut}</Uit>}
          {m.ingest ? <span className="ml-auto">{m.delen ? 'De bron gaf geen bladzijden; de tekst is in delen geknipt. ' : ''}Het origineel is leidend.</span> : <span className="ml-auto" title={Object.entries(m.docling ?? {}).map(([k, v]) => `${k} ${v}`).join(', ')}>{m.ocr ? 'Gelezen met tekstherkenning door' : 'Omgezet door'} Docling.{m.formules ? <> <Duid d={MAAKSEL.formules}>{m.formules === 1 ? 'Eén formule' : `${m.formules.toLocaleString('nl-NL')} formules`}</Duid> opnieuw opgebouwd.</> : ''}{m.opnieuw ? <> <span title={`Bladzijde ${m.opnieuw.join(', ')}`}>{m.opnieuw.length === 1 ? 'Eén bladzijde' : `${m.opnieuw.length} bladzijden`} met tekstherkenning.</span></> : ''}{m.kaal ? <> <span title={`Bladzijde ${m.kaal.join(', ')}`}>{m.kaal.length === 1 ? 'Eén bladzijde' : `${m.kaal.length} bladzijden`} zonder opmaak.</span></> : ''} De PDF bij {w.instituut} is leidend.</span>}
        </footer>
      </section>
    </>
  );
}

interface VelDeel { taal: string; ruw: boolean; diep: ReadonlyMap<string, 1 | 2>; weg: ReadonlySet<string>; kies?: (p: number, blok?: string) => void; pdf?: string; bij: string; deel: string }
/** Alle bladzijden onder elkaar. Houdt bij welke in beeld zijn, en schuift naar de plek die gevraagd wordt. */
function Vellen({ paginas, plek, opPagina, opKop, ...deel }: VelDeel & { paginas: Pagina[]; plek: Plek; opPagina: (p: number) => void; opKop: (id: string | undefined) => void }) {
  const vak = useRef<HTMLDivElement>(null), stil = useRef(0), gekozen = useRef<string>(undefined), [zicht, zetZicht] = useState<readonly [number, number]>([plek.p, plek.p + 1]), meld = useRef({ opPagina, opKop });
  meld.current = { opPagina, opKop };
  const vellen = () => vak.current!.querySelectorAll<HTMLElement>(':scope > .vel');
  /** Welke bladzijde bovenaan staat en welke onderaan. Halveren, want een document kan honderden bladzijden hebben. */
  const meet = useCallback((melden: boolean) => {
    const v = vak.current; if (!v) return;
    const r = v.getBoundingClientRect(), alle = vellen(), laatste = (y: number) => { let a = 0, b = alle.length - 1; while (a < b) { const k = Math.ceil((a + b) / 2); if (alle[k]!.getBoundingClientRect().top <= y) a = k; else b = k - 1; } return a; };
    const van = laatste(r.top + 80), tot = laatste(r.bottom);
    zetZicht(o => (o[0] === van + 1 && o[1] === tot + 1 ? o : [van + 1, tot + 1]));
    if (melden) { gekozen.current = undefined; meld.current.opPagina(van + 1); }
    // Net op een sectie geklikt: die blijft aangewezen, ook als de volgende kop er vlak onder staat.
    if (gekozen.current) { meld.current.opKop(gekozen.current); return; }
    for (let i = van; i >= 0; i--) { const k = [...alle[i]!.querySelectorAll<HTMLElement>('[data-sectie]')].findLast(e => i < van || e.getBoundingClientRect().top <= r.top + 80); if (k || !i) { meld.current.opKop(k?.dataset.sectie); break; } }
  }, []);
  useEffect(() => {
    const v = vak.current!; let beeld = 0, na = 0;
    const kijk = () => meet(Date.now() > stil.current);
    // Nog een keer als het rollen stopt: een bladzijde die net getekend is, is vaak korter dan geschat.
    const rol = () => { cancelAnimationFrame(beeld); beeld = requestAnimationFrame(kijk); clearTimeout(na); na = window.setTimeout(kijk, 160); };
    v.addEventListener('scroll', rol, { passive: true }); meet(false);
    return () => { cancelAnimationFrame(beeld); clearTimeout(na); v.removeEventListener('scroll', rol); };
  }, [meet, paginas]);
  // Naar de plek. Bladzijden die nog niet getekend zijn hebben een geschatte hoogte; daarom een paar beelden lang bijsturen.
  useEffect(() => {
    const v = vak.current!, el = (plek.blok && v.querySelector<HTMLElement>(`[data-blok="${plek.blok}"]`)) || (plek.p > 1 || v.scrollTop ? vellen()[plek.p - 1] : undefined);
    if (!el) return;
    const waar = () => el.getBoundingClientRect().top - v.getBoundingClientRect().top, boven = el.dataset.blok ? 56 : 0;
    if (el.dataset.blok && !el.dataset.sectie && waar() > 0 && waar() < v.clientHeight - 80) return;
    gekozen.current = el.dataset.sectie;
    let beeld = 0, n = 0;
    const schuif = () => { stil.current = Date.now() + 250; const d = waar() - (el.dataset.sectie ? 12 : boven); if (Math.abs(d) > 1) v.scrollTop += d; if (n++ < 12) beeld = requestAnimationFrame(schuif); };
    schuif(); return () => cancelAnimationFrame(beeld);
  }, [plek, paginas]);
  // Pijltjes, spatie en Page Down werken meteen, zonder eerst in de tekst te klikken.
  useEffect(() => { const v = vak.current!; if (document.activeElement !== document.body) return; v.dataset.stil = ''; v.focus({ preventScroll: true }); v.addEventListener('blur', () => { delete v.dataset.stil; }, { once: true }); }, []);
  const { taal, ruw, diep, weg, kies, pdf, bij, deel: naam } = deel;
  return <div ref={vak} className="leesinhoud doorlopend" tabIndex={0} role="region" aria-label="Tekst van het document" lang={taal}>{paginas.map(p => <Vel key={p.nr} p={p} rust={p.nr < zicht[0] - 1 || p.nr > zicht[1] + 1} gekozen={plek.blok && p.blokken.some(b => b.id === plek.blok) ? plek.blok : undefined} {...{ taal, ruw, diep, weg, kies, pdf, bij, deel: naam }} />)}</div>;
}
const Vel = memo(function Vel({ p, rust, gekozen, taal, ruw, diep, weg, kies, pdf, bij, deel }: VelDeel & { p: Pagina; rust: boolean; gekozen?: string }) {
  const naarPdf = pdf ? pdfHref(pdf, p.nr) : undefined, blokken = p.blokken.filter(b => !weg.has(b.id) || b.id === gekozen);
  return (
    <section className="vel" aria-label={`${deel === 'deel' ? 'Deel' : 'Pagina'} ${p.nr}`}>
      <p className="vel-nummer">{naarPdf ? <a href={naarPdf} target="_blank" rel="noreferrer" title={`Bladzijde ${p.nr} in de PDF bij ${bij}`}>{deel} {p.nr}</a> : <span>{deel} {p.nr}</span>}</p>
      <Rust.Provider value={rust}>{ruw ? <pre className="broncode" lang="en">{p.bron || '(lege pagina)'}</pre> : blokken.length ? blokken.map(b => (
        <div key={b.id} data-blok={b.id} data-sectie={diep.has(b.id) ? b.id : undefined} data-soort={b.soort} data-gekozen={b.id === gekozen || undefined} data-rand={b.rand} className="blok" data-kies={kies ? '' : undefined} onClick={kies && (e => { if (!(e.target as HTMLElement).closest('a,summary,button') && !getSelection()?.toString()) kies(b.pagina, b.id); })}>
          <Inhoud b={b} taal={taal} diep={diep.get(b.id)} pdf={naarPdf} bij={bij} />
        </div>)) : <p className="text-[14px] text-cine-fg-3">Op deze bladzijde staat geen tekst.</p>}</Rust.Provider>
    </section>
  );
});

/** Waar iets te zien is dat hier niet staat. */
const InPdf = ({ pdf, bij, children }: { pdf?: string; bij: string; children: ReactNode }) => (pdf ? <a href={pdf} target="_blank" rel="noreferrer">{children} in de PDF bij {bij}</a> : <>{children} in het origineel</>);
function Inhoud({ b, taal, diep, pdf, bij }: { b: Blok; taal: string; /** 1 = hoofdstuk, 2 = paragraaf; leeg voor een andere kop. */ diep?: 1 | 2; pdf?: string; bij: string }): ReactNode {
  const v = useVertaler(taal), tekst = b.url ? <Uit naar={b.url}>{b.tekst ? <T t={b.tekst} taal={taal} /> : b.url}</Uit> : b.tekst && <T t={b.tekst} taal={taal} />;
  if (b.soort === 'heading') { const K = diep === 1 ? 'h2' : diep === 2 ? 'h3' : 'h4'; return <K>{tekst}</K>; }
  if (b.soort === 'picture') return <><p className="flex items-center gap-2 text-cine-fg-3"><ImageIcon size={16} aria-hidden="true" className="flex-none" /><span>{b.bijschrift ? <><T t={b.bijschrift} taal={taal} />{/[.!?]$/.test(b.bijschrift) ? ' ' : '. '}</> : ''}<InPdf pdf={pdf} bij={bij}>{b.bijschrift ? 'Bekijk hem' : 'Afbeelding'}</InPdf></span></p>{!!b.binnen?.length && <details className="mt-1 text-[13px]"><summary className="cursor-pointer text-cine-accent">Tekst in de afbeelding ({b.binnen.length})</summary><p className="mt-1 text-cine-fg-2"><T t={b.binnen.join(' · ')} taal={taal} /></p></details>}</>;
  if (b.rijen) return <>{b.bijschrift && <p className="mb-1.5 text-[13px] font-medium text-cine-fg-2"><T t={b.bijschrift} taal={taal} /></p>}<div className="tabel-rol"><table><tbody>{b.rijen.map((r, i) => <tr key={i}>{r.map((c, j) => { const Cel = c.kop ? 'th' : 'td'; return <Cel key={j} colSpan={c.breed > 1 ? c.breed : undefined} rowSpan={c.hoog > 1 ? c.hoog : undefined}>{v(c.tekst).tekst}</Cel>; })}</tr>)}</tbody></table></div></>;
  if (b.items) return <ul className="m-0 flex list-none flex-col gap-1.5 p-0">{b.items.map((x, i) => <li key={i} className="flex gap-2"><span aria-hidden="true" className="min-w-[1.1em] shrink-0 text-cine-fg-3">{x.merk || (b.genummerd ? `${i + 1}.` : '•')}</span><span className="min-w-0"><T t={x.tekst} taal={taal} /></span></li>)}</ul>;
  if (b.soort === 'formula') return b.tekst ? <Formule t={b.tekst} /> : <p className="text-cine-fg-3">Deze formule kon niet met zekerheid gelezen worden. <InPdf pdf={pdf} bij={bij}>Bekijk hem</InPdf></p>;
  if (b.soort === 'code') return b.tekst ? <code className="block whitespace-pre-wrap">{b.tekst}</code> : <p className="text-cine-fg-3">Niet omgezet. <InPdf pdf={pdf} bij={bij}>Bekijk het</InPdf></p>;
  return <p className={b.soort === 'footnote' || b.rand ? 'text-[13px] text-cine-fg-2' : undefined}>{tekst || <span className="text-cine-fg-3">leeg</span>}</p>;
}


/** Kopieert precies de broncode die eronder staat. */
function Kopieer({ tekst }: { tekst: string }) {
  const [ok, zet] = useState(false);
  return <button type="button" className="tekstknop" onClick={() => void navigator.clipboard.writeText(tekst).then(() => { zet(true); setTimeout(() => zet(false), 1800); }, () => {})}>{ok ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{ok ? 'Gekopieerd' : 'Kopieer alles'}</button>;
}
