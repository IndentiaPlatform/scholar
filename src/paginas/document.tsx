// Een document in Scholar, van begin tot eind te lezen (leestekst.tsx). De PDF staat bij het instituut; Scholar geeft hem niet zelf. Een document dat
// zichzelf vertrouwelijk noemt, leest men alleen daar. De samenvatting, de assistent, de metadata en de samenhang openen ernaast.
import { ArrowLeft, ExternalLink, MessagesSquare, Quote, Sparkles, Tags, Target, Waypoints, Wrench, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { Omslag } from '../omslag.tsx';
import type { Hoofdstuk } from '../../shared/opbouw.ts';
import { type DocumentMeta, type Samenvatting, type Veld, type Werk, type WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { bijPagina, Fout, getal, Haal, Laden, Uit, useTitel } from '../delen.tsx';
import { zoekBlok } from '../doclang.ts';
import { Leestekst, useTekst, type Plek } from '../leestekst.tsx';
import { basePath, documentHref, ketenHref, navigate, useLocation, werkHref, type DocumentVorm } from '../router.ts';
import { MetadataBeeld, TekenUitleg } from '../metadata-beeld.tsx';
import { Bezig, SamenActies, Samengevat, SamenHerkomst, useKeusLijst, useSamenvatting } from '../samenvatting.tsx';
import { LexiconKop } from '../voorproef.tsx';
import { Btn, cn, Keuze, LinkKnop } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { DocumentAssistent, GeenTekst } from './document-assistent.tsx';

const WerkSamenhang = lazy(() => import('./samenhang.tsx').then(x => ({ default: x.WerkSamenhang })));

const mb = (n: number) => n >= 1e6 ? `${(n / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MB` : `${getal(Math.max(1, Math.round(n / 1000)))} kB`;
const BREED = '(min-width: 1080px)';
const useBreed = () => useSyncExternalStore(f => { const m = matchMedia(BREED); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(BREED).matches);

interface Antwoord { werk: Werk; kort: WerkKort; hoofdstukken: Hoofdstuk[]; samengevat: Samenvatting | null; uitgelezen: { velden: Veld[] } | null }
export function DocumentPagina() {
  const { query } = useLocation(), id = query.get('id') ?? '', werk = useApi<Antwoord>(`/werken/${encodeURIComponent(id)}`), meta = useApi<DocumentMeta>(`/documenten/${encodeURIComponent(id)}`);
  if (meta.fout?.status === 404 && werk.data) return <NietHier w={werk.data.werk} />;
  return <Haal staat={werk} wat="Document openen">{w => <Haal staat={meta} wat="Document openen">{m => <Lezer key={m.id} d={w} m={m} />}</Haal>}</Haal>;
}
function NietHier({ w }: { w: Werk }) {
  useTitel(w.titel);
  return <div className="flex flex-col items-start gap-3"><h1>{w.titel}</h1><p className="melding">Het instituut geeft van deze publicatie geen vrije PDF. Scholar kent alleen wat er op de pagina van het instituut staat.</p><p className="flex flex-wrap gap-4"><Uit naar={w.pdf ?? w.url}>{w.pdf ? `PDF bij ${w.instituut}` : `Pagina bij ${w.instituut}`}</Uit><a href={werkHref(w.id)}>Naar de publicatie</a></p></div>;
}

const NAAM: Record<DocumentVorm, string> = { document: 'Document', samenvatting: 'Samenvatting', assistent: 'Assistent', metadata: 'Metadata', samenhang: 'Samenhang' };
const ICOON = { samenvatting: Sparkles, assistent: MessagesSquare, metadata: Tags, samenhang: Waypoints } as const;

function Lezer({ d: { werk: w, kort, hoofdstukken, samengevat: samen, uitgelezen }, m }: { d: Antwoord; m: DocumentMeta }) {
  const { query } = useLocation(), breed = useBreed(), vrij = !!kort.vrij, velden = uitgelezen?.velden ?? [];
  const begin = Math.min(Math.max(Number(query.get('p')) || 1, 1), m.paginas), citaat = query.get('c') ?? '', als = vrij && query.get('als') === 'md' ? 'md' : undefined;
  const { aan: samenvatten } = useKeusLijst(), naast = (['samenvatting', 'assistent', 'metadata', 'samenhang'] as const).filter(v => (v === 'samenvatting' ? samenvatten || samen : v === 'metadata' ? velden.length : true));
  const vraag = query.get('vorm') as DocumentVorm | null, vorm: DocumentVorm = vraag && (naast as readonly DocumentVorm[]).includes(vraag) ? vraag : 'document';
  // Is het document hier te lezen, dan krijgt het alle ruimte tot de lezer ergens om vraagt. Anders staat ernaast wat Scholar er wel van weet.
  const rechts = vorm !== 'document' ? vorm : !vrij && breed ? naast.find(v => v === 'metadata') ?? 'samenhang' : undefined;
  const [kring, zetKring] = useState<'binnen' | 'tussen'>('binnen'), [pagina, zetPagina] = useState(begin), [plek, zetPlek] = useState<Plek>({ p: begin, tik: 0 });
  const tekst = useTekst(vrij ? m : undefined, als), paginas = tekst.data, blok = useMemo(() => (plek.blok ? paginas?.flatMap(p => p.blokken).find(b => b.id === plek.blok) : undefined), [paginas, plek.blok]);
  useTitel(w.titel);

  const adres = useCallback((p: number, v: DocumentVorm, c?: string) => navigate(documentHref(m.id, { p, vorm: v, c, als }), { replace: true }), [m.id, als]);
  const sleutel = `${begin}|${citaat}`, gedaan = useRef('');
  /** Naar een bladzijde, en als dat kan naar het blok waar het citaat staat. Dat kan een bladzijde eerder beginnen of later staan dan waar de zin eindigt. */
  const wijs = useCallback((p: number, c: string) => {
    const b = c && paginas ? [p, p + 1, p - 1].map(n => zoekBlok(paginas[n - 1], c)).find(Boolean) : undefined;
    zetPagina(b?.pagina ?? p); zetPlek(o => ({ p: b?.pagina ?? p, blok: b?.id, tik: o.tik + 1 }));
  }, [paginas]);
  useEffect(() => { if ((vrij && !paginas) || gedaan.current === sleutel) return; gedaan.current = sleutel; wijs(begin, citaat); }, [vrij, paginas, sleutel, wijs, begin, citaat]);
  /** Het adres loopt mee met het lezen, zodat een link naar deze bladzijde wijst. Even wachten: de browser wil niet bij elke beweging een nieuw adres. */
  const klok = useRef<ReturnType<typeof setTimeout>>(undefined), nu = useRef({ vorm, begin });
  nu.current = { vorm, begin };
  const opPagina = useCallback((p: number) => {
    zetPagina(p); clearTimeout(klok.current);
    klok.current = setTimeout(() => { if (nu.current.begin === p) return; gedaan.current = `${p}|`; adres(p, nu.current.vorm); }, 500);
  }, [adres]);
  useEffect(() => () => clearTimeout(klok.current), []);
  const naar = useCallback((p: number, blok?: string) => { zetPlek(o => ({ p, blok, tik: o.tik + 1 })); opPagina(p); }, [opPagina]);
  const wissel = (v: DocumentVorm) => { clearTimeout(klok.current); if (pagina !== begin) gedaan.current = `${pagina}|`; adres(pagina, v, pagina === begin ? citaat : undefined); };
  /** Een verwijzing naar dit document verzet de tekst links en laat het paneel staan. Op een smal scherm wisselt hij naar het document. */
  const blijf = (e: MouseEvent) => {
    const a = (e.target as Element).closest('a');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute('download')) return;
    const u = new URL(a.href), q = u.searchParams;
    if (u.origin !== location.origin || u.pathname !== `${basePath}/document` || q.get('id') !== m.id) return;
    e.preventDefault(); clearTimeout(klok.current);
    const n = Number(q.get('p')) || 1, c = q.get('c') ?? '';
    if (breed && sleutel === `${n}|${c}`) wijs(n, c);
    else navigate(documentHref(m.id, { p: n, c, als, vorm: breed ? vorm : 'document' }), { replace: breed });
  };
  const werken = useMemo(() => ({ [kort.id]: kort }), [kort]), links = breed || !rechts;
  return (
    <div className="leeszaal">
      <VertaalGroep><header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={werkHref(w.id)} className="icoonknop" aria-label="Terug naar de publicatie"><ArrowLeft aria-hidden="true" /></a><Omslag w={kort} stil className="-ml-2 w-[33px] max-sm:hidden" />
        <div className="min-w-0 flex-1 basis-[240px]"><h1 className="truncate font-disp text-[17px] leading-snug font-semibold text-cine-fg" title={w.titel}><T t={w.titel} taal={w.taal} /></h1><p className="flex items-center gap-1 text-[13px] text-cine-fg-3"><span className="truncate" title={`Uitgever: ${kort.uitgever.naam ?? 'niet vermeld'}`}>{kort.uitgever.naam ?? w.instituut} {w.jaar}{w.nummer ? ` · ${w.nummer}` : ''} · {m.paginas} {m.delen ? (m.paginas === 1 ? 'deel' : 'delen') : "pagina's"}</span><VertaalKnop klein wat="Titel" /></p></div>
        <div className="hulprij" role="group" aria-label="Hulp bij het lezen">{naast.map(v => { const Icoon = ICOON[v]; return <Btn key={v} aria-pressed={rechts === v} onClick={() => wissel(vorm === v ? 'document' : v)} className="aria-pressed:border-cine-accent aria-pressed:bg-cine-accent/14 [&_svg]:text-cine-accent"><Icoon aria-hidden="true" />{NAAM[v]}</Btn>; })}{samenvatten && kort.samen && <LinkKnop href={ketenHref(w.id)} className="[&_svg]:text-cine-accent"><Target aria-hidden="true" />Effectketen</LinkKnop>}</div>
      </header></VertaalGroep>
      <div className="leesvlakken" data-vorm={!vrij ? 'overzicht' : rechts ? 'naast' : 'lezen'}>
        {links && <VertaalGroep>{vrij ? <Leestekst m={m} w={w} kort={kort} tekst={tekst} als={als} pagina={pagina} plek={plek} naar={naar} opPagina={opPagina} kiesbaar={rechts === 'assistent'} zij={breed} /> : <section aria-label="Document" className="leesvlak"><Overzicht m={m} w={w} kort={kort} hoofdstukken={hoofdstukken} pagina={begin} citaat={citaat} /></section>}</VertaalGroep>}
        {rechts && <VertaalGroep><section aria-label={NAAM[rechts]} className="leesvlak" onClickCapture={blijf}>
          <div className="leesbalk"><Keuze waarde={rechts} kies={wissel} label="Naast het document" opties={naast.map(v => [v, NAAM[v]] as const)} />{(vrij || !breed) && <button type="button" className="icoonknop ml-auto" aria-label={`${NAAM[rechts]} sluiten`} title="Sluiten, alleen het document" onClick={() => wissel('document')}><X aria-hidden="true" /></button>}</div>
          {rechts === 'metadata' ? <div className="leesinhoud" tabIndex={0} role="region" aria-label="Metadata"><MetadataBeeld velden={velden} taal={w.taal} uitgever={kort.uitgever} instituut={w.instituut} auteurs={kort.auteurs} kop={<LexiconKop />} link={bijPagina(kort)} /><div className="mt-3"><TekenUitleg /></div></div>
            : rechts === 'samenhang' ? <div className="min-h-0 flex-1"><Suspense fallback={<Laden />}><WerkSamenhang id={m.id} laag={kring} kies={zetKring} hoog="100%" /></Suspense></div>
            : rechts === 'samenvatting' ? <div className="leesinhoud" tabIndex={0} role="region" aria-label="AI-samenvatting"><SamenNaast m={m} kort={kort} klaar={samen} werken={werken} vraagDoor={() => wissel('assistent')} /></div>
            : <div className="flex min-h-0 flex-1 flex-col"><DocumentAssistent m={m} titel={w.titel} instituut={vrij ? undefined : w.instituut} pagina={pagina} kies={vrij ? undefined : zetPagina} passage={blok?.pagina === pagina ? blok.tekst : undefined} focus={breed} /></div>}
        </section></VertaalGroep>}
      </div>
    </div>
  );
}

/** Als de tekst hier niet staat: waar het document te lezen is, waar het over gaat en wat erin staat, met links naar de bladzijden bij het instituut. */
function Overzicht({ m, w, kort, hoofdstukken, pagina, citaat }: { m: DocumentMeta; w: Werk; kort: WerkKort; hoofdstukken: Hoofdstuk[]; pagina: number; citaat: string }) {
  const bij = bijPagina(kort), pdf = kort.pdf, gelezen = m.leesbaar;
  return (
    <div className="leesinhoud" tabIndex={0} role="region" aria-label="Over dit document"><div className="flex max-w-[78ch] flex-col gap-6">
      <section className="flex items-start gap-5"><Omslag w={kort} className="w-[128px] max-sm:w-[84px]" /><div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <p className="text-[15.5px] text-cine-fg">U leest dit document bij {w.instituut}. Scholar geeft de PDF niet zelf{gelezen ? ', maar kent de inhoud wel: de samenvatting en de assistent noemen bij elke bewering de bladzijde. De tekst staat hier ook zodra Docling hem heeft omgezet.' : '.'}</p>
        <LinkKnop soort="hoofd" href={pdf ? `${pdf}${pagina > 1 && !citaat ? `#page=${pagina}` : ''}` : w.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />{pdf ? `Open de PDF bij ${w.instituut}${pagina > 1 && !citaat ? ` op p. ${pagina}` : ''}` : `Naar de pagina bij ${w.instituut}`}</LinkKnop>
        <p className="klein-grijs">{m.paginas} {m.paginas === 1 ? 'pagina' : "pagina's"}, {mb(m.pdf.bytes)}</p>
        {!!m.hersteld && <p className="flex items-start gap-2 text-[13px] text-cine-fg-2"><Wrench size={15} aria-hidden="true" className="mt-0.5 flex-none text-cine-fg-3" /><span>In de PDF van {w.instituut} ontbreekt op {m.hersteld} pagina's het lettertype; daar is hij onleesbaar. De assistent en de samenvatting gebruiken een herstelde kopie.</span></p>}
        {!gelezen && <GeenTekst m={m} wat="Er is geen samenvatting en geen assistent" />}
      </div></section>
      {citaat && <section className="rounded-[12px] border border-cine-line bg-cine-bg p-4"><h2 className="flex items-center gap-1.5 text-[14px]!"><Quote size={14} aria-hidden="true" className="text-cine-accent" />De passage waar u vandaan komt</h2><blockquote className="mt-2 text-cine-fg" lang={w.taal}>“{citaat}”</blockquote><p className="mt-2 text-[13.5px]">{bij(pagina, citaat)}</p></section>}
      {w.samenvatting && <section><div className="flex items-center justify-between gap-3"><h2 className="text-[16px]!">Volgens {w.instituut}</h2><VertaalKnop wat="Beschrijving" /></div><p className="mt-1.5 leading-[1.65] text-cine-fg-2"><T t={w.samenvatting} taal={w.taal} /></p></section>}
      {hoofdstukken.length > 0 && <section><h2 className="text-[16px]!">Inhoud</h2><ul className="mt-1.5 flex flex-col">{hoofdstukken.map((h, i) => <li key={i} className="flex items-baseline justify-between gap-4 border-b border-cine-line py-1.5 last:border-0"><span className={cn('min-w-0', h.n === 2 ? 'pl-4 text-cine-fg-2' : 'text-cine-fg')}><T t={h.t} taal={w.taal} /></span><span className="flex-none text-[13.5px] tabular-nums">{bij(h.p)}</span></li>)}</ul></section>}
    </div></div>
  );
}

/** De samenvatting naast het document. Ligt er nog geen, dan leest Scholar nu het document en schrijft er een. */
function SamenNaast({ m, kort, klaar, werken, vraagDoor }: { m: DocumentMeta; kort: WerkKort; klaar: Samenvatting | null; werken: Record<string, WerkKort>; vraagDoor: () => void }) {
  const kan = !!klaar || !!kort.samen, g = useSamenvatting([m.id], '', kan && !klaar), s = klaar ?? g.samenvatting;
  if (!kan) return <GeenTekst m={m} wat="Van dit document is geen samenvatting te maken" />;
  if (g.fout) return <Fout fout={g.fout} opnieuw={g.opnieuw} />;
  if (!s) return <Bezig stap={g.stap} paginas={m.leesbaar ? m.paginas : undefined} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><SamenActies s={s} werken={werken} opnieuw={klaar ? undefined : g.opnieuw} />{m.leesbaar && <button type="button" className="tekstknop" onClick={vraagDoor}><MessagesSquare size={14} aria-hidden="true" />Vraag door</button>}</div>
      <Samengevat s={s} werken={werken} />
      <SamenHerkomst s={s} />
    </div>
  );
}
