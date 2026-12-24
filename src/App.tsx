import { lazy, Suspense, useEffect, useState } from 'react';
import type { Sessie } from '../shared/types.ts';
import { aanmeldHref } from './aanmelden.tsx';
import { haalSessie, zetCsrf, zetVerlopen, type ApiFout } from './api.ts';
import { BiebLeverancier, Fout, Laden, MeldLeverancier } from './delen.tsx';
import { basePath, href, interceptLinks, useLocation } from './router.ts';
import { Schil } from './schil.tsx';
import { KeusBalk, KeusLeverancier } from './samenvatting.tsx';
import { SessieContext } from './sessie.ts';
import { zetVertalen } from './vertaal.tsx';
import { LinkKnop } from './ui.tsx';
import { AssistentPagina } from './paginas/assistent.tsx';
import { BegripPagina, BegrippenPagina } from './paginas/begrippen.tsx';
import { Begin } from './paginas/begin.tsx';
import { Auteur, Bibliotheek } from './paginas/overig.tsx';
import { SamenvattingPagina } from './paginas/samenvatting.tsx';
import { StellingenPagina, StellingPagina } from './paginas/stellingen.tsx';
import { WerkPagina } from './paginas/werk.tsx';
import { Zoeken } from './paginas/zoeken.tsx';

// Deze pagina's brengen zware onderdelen mee (graaftekeningen, een PDF-lezer) en worden pas opgehaald als u ze opent.
const Effecten = lazy(() => import('./paginas/effecten.tsx').then(m => ({ default: m.Effecten })));
const Ontologie = lazy(() => import('./paginas/ontologie.tsx').then(m => ({ default: m.Ontologie })));
const DocumentPagina = lazy(() => import('./paginas/document.tsx').then(m => ({ default: m.DocumentPagina })));
const HerkomstPagina = lazy(() => import('./paginas/herkomst.tsx').then(m => ({ default: m.HerkomstPagina })));
const MetadataPagina = lazy(() => import('./paginas/metadata.tsx').then(m => ({ default: m.MetadataPagina })));
const ZekerheidPagina = lazy(() => import('./paginas/zekerheid.tsx').then(m => ({ default: m.ZekerheidPagina })));
const UitlezenPagina = lazy(() => import('./paginas/uitlezen.tsx').then(m => ({ default: m.UitlezenPagina })));

const SamenhangPagina = lazy(() => import('./paginas/samenhang.tsx').then(m => ({ default: m.SamenhangPagina })));
const BronPagina = lazy(() => import('./paginas/bron.tsx').then(m => ({ default: m.BronPagina })));
const DoclangPagina = lazy(() => import('./paginas/doclang.tsx').then(m => ({ default: m.DoclangPagina })));
const WikiPagina = lazy(() => import('./wiki/index.tsx').then(m => ({ default: m.WikiPagina })));

const PAGINA: Record<string, React.ComponentType> = {
  '/': Begin, '/assistent': AssistentPagina, '/zoeken': Zoeken, '/werk': WerkPagina, '/document': DocumentPagina, '/stellingen': StellingenPagina, '/stelling': StellingPagina, '/effecten': Effecten, '/begrippen': BegrippenPagina, '/begrip': BegripPagina, '/metadata': MetadataPagina,
  '/uitlezen': UitlezenPagina, '/ontologie': Ontologie, '/herkomst': HerkomstPagina, '/auteur': Auteur, '/wiki': WikiPagina, '/bibliotheek': Bibliotheek, '/samenvatting': SamenvattingPagina, '/zekerheid': ZekerheidPagina, '/samenhang': SamenhangPagina, '/bron': BronPagina, '/doclang': DoclangPagina,
};

export function App() {
  const { path } = useLocation(), [sessie, zet] = useState<Sessie | null>(null), [fout, zetFout] = useState<ApiFout | null>(null);
  const laad = () => { zetFout(null); haalSessie().then(s => { zetCsrf(s.csrf); if (s.mode === 'gateway' && !s.gast) zetVerlopen(() => aanmeldHref(s, location.pathname.slice(basePath.length) || '/', new URLSearchParams(location.search))); zetVertalen(!!s.vertalen); zet(s); }, zetFout); };
  useEffect(laad, []);
  useEffect(() => interceptLinks(), []);
  const Pagina = PAGINA[path];
  return (
    <Schil pad={path} sessie={sessie}>
      {fout ? <Fout fout={fout} opnieuw={laad} /> : !sessie ? <Laden wat="Scholar openen" /> : (
        <SessieContext.Provider value={sessie}><MeldLeverancier><BiebLeverancier><KeusLeverancier aan={!!sessie.samenvatten}><Suspense fallback={<Laden />}>{Pagina ? <Pagina /> : <div className="flex flex-col items-start gap-4"><h1>Deze pagina bestaat niet</h1><LinkKnop href={href('/')}>Naar het begin</LinkKnop></div>}</Suspense>{path !== '/samenvatting' && path !== '/document' && path !== '/doclang' && <KeusBalk />}</KeusLeverancier></BiebLeverancier></MeldLeverancier></SessieContext.Provider>
      )}
    </Schil>
  );
}
