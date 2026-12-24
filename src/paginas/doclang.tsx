// Het document in de DocLang Viewer van doclang-project, met de secties ernaast. De bron (XML) staat uit; een knop zet hem ernaast, met de
// controle tegen de specificatie. Draait op deze site zelf; het document gaat nergens anders heen. Berichten volgens API.md van de viewer (versie 1).
import { ArrowLeft, CodeXml } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { leesSecties, type Sectie } from '../../shared/opbouw.ts';
import type { Werk, WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Fout, Laden, useTitel } from '../delen.tsx';
import { useTekstVan } from '../rdf.tsx';
import { LeesKeuze } from '../leeskeuze.tsx';
import { SectieKeuze, Secties } from '../secties.tsx';
import { basePath, useLocation, werkHref } from '../router.ts';

const BOUW = import.meta.env.BASE_URL.replace(/\/$/, '');
const BREED = '(min-width: 1080px)';
const useBreed = () => useSyncExternalStore(f => { const m = matchMedia(BREED); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(BREED).matches);
/** Het thema van de pagina zelf: useShellTheme() weet niet dat een ander onderdeel, de knop in de kop, van thema wisselt. */
const useThema = () => useSyncExternalStore(f => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: ['class'] }); return () => o.disconnect(); }, () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
const plat = (t: string | null) => (t ?? '').replace(/\s+/g, '');

export function DoclangPagina() {
  const { query } = useLocation(), id = query.get('id') ?? '', d = useApi<{ werk: Werk; kort: WerkKort }>(`/werken/${encodeURIComponent(id)}`).data, werk = d?.werk, xml = useTekstVan(`${basePath}/api/v1/documenten/${encodeURIComponent(id)}.dclg.xml`);
  const breed = useBreed(), [metBron, zetBron] = useState(false), bron = metBron && breed, spring = useRef<(n: number) => void>(() => {});
  const { secties, koppen } = useMemo(() => (xml.data ? leesSecties(xml.data) : { secties: [], koppen: 0 }), [xml.data]);
  // Wie van een andere weergave komt, begint bij de sectie van dezelfde bladzijde.
  const p = Number(query.get('p')) || 1, begin = Math.max(secties.findLastIndex(s => s.p <= p), 0), [gekozen, zetNu] = useState<number>(), nu = gekozen ?? begin;
  useTitel(werk ? `${werk.titel} · DocLang Viewer` : 'DocLang Viewer');
  useEffect(() => zetNu(undefined), [id]);
  const ga = (n: number) => { zetNu(n); spring.current(n); }, pagina = gekozen === undefined ? p : secties[nu]?.p ?? p;
  return (
    <div className="leeszaal">
      <header className="flex items-center gap-3">
        <a href={werkHref(id)} className="icoonknop" aria-label="Terug naar de publicatie"><ArrowLeft aria-hidden="true" /></a>
        <h1 className="min-w-0 flex-1 truncate font-disp text-[17px] font-semibold text-cine-fg">{werk?.titel ?? id}</h1>
        <span className="text-[13px] text-cine-fg-3 max-lg:hidden">DocLang Viewer van <a href="https://github.com/doclang-project/viewer" target="_blank" rel="noreferrer">doclang-project</a></span>
      </header>
      {xml.fout ? <Fout fout={xml.fout} opnieuw={xml.opnieuw} /> :
        <div className="leesvlakken" data-vorm="lezen">
          {breed && secties.length > 1 && <Secties lijst={secties} nu={nu} ga={ga} />}
          <section aria-label="Document" className="leesvlak">
            <div className="leesbalk">{d && <LeesKeuze w={d.kort} nu="doclang" pagina={pagina} />}{!breed && secties.length > 1 && <SectieKeuze lijst={secties} nu={nu} ga={ga} />}
              {breed && <button type="button" className="tekstknop ml-auto" aria-pressed={bron} onClick={() => zetBron(x => !x)} title="De DocLang-bron naast het document, met controle tegen de specificatie"><CodeXml size={14} aria-hidden="true" />{bron ? 'XML verbergen' : 'XML'}</button>}</div>
            <Viewer key={`${id}|${bron}`} id={id} xml={xml.data} bron={bron} secties={secties} koppen={koppen} begin={nu} opPlek={zetNu} spring={spring} />
          </section>
        </div>}
    </div>
  );
}

/** De viewer zelf. Hij kent geen secties; daarom zoeken we de koppen op in zijn eigen pagina, die van deze site komt. */
function Viewer({ id, xml, bron, secties, koppen, begin, opPlek, spring }: { id: string; xml?: string; bron: boolean; secties: Sectie[]; koppen: number; begin: number; opPlek: (n: number) => void; spring: { current: (n: number) => void } }) {
  const kader = useRef<HTMLIFrameElement>(null), thema = useThema(), [klaar, zet] = useState(false), [getoond, zetGetoond] = useState(false), eerst = useRef(begin);
  if (!getoond) eerst.current = begin;
  useEffect(() => {
    const stuur = (m: object) => kader.current?.contentWindow?.postMessage(m, location.origin), tik = setInterval(() => stuur({ type: 'doclang-viewer:ping' }), 250);
    const hoor = (e: MessageEvent) => { if (e.source !== kader.current?.contentWindow || (e.data as { type?: string } | null)?.type !== 'doclang-viewer:ready') return; clearInterval(tik); zet(true); };
    addEventListener('message', hoor); return () => { clearInterval(tik); removeEventListener('message', hoor); };
  }, []);
  useEffect(() => {
    if (!klaar) return; const el = kader.current!, s = getComputedStyle(el), v = (n: string) => s.getPropertyValue(n).trim(), stuur = (m: object) => el.contentWindow?.postMessage(m, location.origin);
    stuur({ type: 'doclang-viewer:configure', theme: thema, style: { '--bg': v('--cine-bg'), '--panel': v('--cine-surface'), '--border': v('--cine-line'), '--text': v('--cine-fg'), '--muted': v('--cine-fg-3'), '--accent': v('--cine-accent') } });
  }, [klaar, thema]);
  useEffect(() => { if (!klaar || !xml) return; const buffer = new TextEncoder().encode(xml).buffer; kader.current?.contentWindow?.postMessage({ type: 'doclang-viewer:open', name: `${id}.dclg`, buffer }, location.origin, [buffer]); }, [klaar, xml, id]);

  const vlak = useCallback(() => kader.current?.contentDocument?.getElementById('rendered-pane') ?? null, []);
  /** De kop van elke sectie in het document. Telt de viewer evenveel koppen als het bestand, dan op volgorde; anders op tekst. */
  const plekken = useCallback((): (HTMLElement | undefined)[] => {
    const k = [...vlak()?.querySelectorAll<HTMLElement>(':is(h1,h2,h3,h4,h5,h6)') ?? []];
    return k.length === koppen ? secties.map(s => k[s.i]) : secties.map(s => k.find(e => plat(e.textContent) === plat(s.t)));
  }, [vlak, secties, koppen]);
  useEffect(() => {
    if (!klaar || !xml) return;
    let v: HTMLElement | null = null, el: (HTMLElement | undefined)[] = [], beeld = 0, stil = 0;
    const naar = (n: number) => { const e = el[n]; if (!v || !e?.isConnected) return; stil = Date.now() + 250; v.scrollTop += e.getBoundingClientRect().top - v.getBoundingClientRect().top - 14; };
    // Vlak na een sprong telt het rollen niet: de laatste secties halen de bovenkant soms niet.
    const rol = () => { if (Date.now() < stil) return; cancelAnimationFrame(beeld); beeld = requestAnimationFrame(() => { const top = v!.getBoundingClientRect().top + 60, n = el.findLastIndex(e => !!e && e.getBoundingClientRect().top <= top); opPlek(Math.max(n, 0)); }); };
    const tik = setInterval(() => {
      v = vlak(); if (!v?.textContent?.trim()) return;
      el = plekken(); if (secties.length && !el.some(Boolean)) return;
      clearInterval(tik); zetGetoond(true); spring.current = naar; v.addEventListener('scroll', rol, { passive: true });
      if (eerst.current > 0) naar(eerst.current);
    }, 200);
    return () => { clearInterval(tik); cancelAnimationFrame(beeld); v?.removeEventListener('scroll', rol); spring.current = () => {}; };
  }, [klaar, xml, secties, plekken, vlak, opPlek, spring]);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {!getoond && <div className="absolute inset-0 grid place-items-center"><Laden wat="Document openen" /></div>}
      <iframe ref={kader} title="DocLang Viewer" className="h-full w-full flex-1 border-0" src={`${BOUW}/doclang-viewer/index.html?source=embed&panes=${bron ? 'markup,preview' : 'preview'}&preview=paged&header=hide&editing=never`} />
    </div>
  );
}
