import './wiki.css';
import { PenLine } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { openMeldingen, type WikiAntwoord } from '../../shared/wiki.ts';
import { EerstAanmelden } from '../aanmelden.tsx';
import { api, type ApiFout } from '../api.ts';
import { Fout, Laden, useMelding } from '../delen.tsx';
import { useLocation } from '../router.ts';
import { useSessie } from '../sessie.ts';
import { Kies, LinkKnop, PaginaKop, Tabs } from '../ui.tsx';
import { BronnenDeel, GezondheidDeel, WijzigingenDeel } from './beheer.tsx';
import { Beoordelen } from './beoordelen.tsx';
import { aantal, wikiHref, WikiLeverancier, type DeelNaam } from './delen.tsx';
import { GraafDeel } from './graaf.tsx';
import { ArtikelPagina, Bewerkruimte } from './lezen.tsx';
import { MakenDeel, OkfDeel } from './maken.tsx';
import { Artikelen, Start, ZoekWiki } from './start.tsx';

const DELEN: Record<DeelNaam, [string, React.ComponentType]> = { start: ['Start', Start], artikelen: ['Artikelen', Artikelen], beoordelen: ['Beoordelen', Beoordelen], geschiedenis: ['Wijzigingen', WijzigingenDeel], gezondheid: ['Aandachtspunten', GezondheidDeel], graaf: ['Graaf', GraafDeel], bronnen: ['Bronnen', BronnenDeel], maken: ['Maken', MakenDeel], okf: ['OKF', OkfDeel], nieuw: ['Nieuw artikel', () => <Bewerkruimte />] };
const UITLEG = 'Artikelen uit de publicaties, zin voor zin met het citaat erbij. Elke wijziging gaat langs een beoordelaar.';

export function WikiPagina() {
  if (useSessie().gast) return <div className="flex flex-col gap-5"><PaginaKop titel="Wiki">{UITLEG}</PaginaKop><EerstAanmelden titel="Voor de wiki meldt u zich aan">De wiki werkt met accounts: bij elke wijziging staat wie haar voorstelde en wie haar goedkeurde. Lezen zonder aanmelden kan nog niet.</EerstAanmelden></div>;
  return <Wiki />;
}
function Wiki() {
  const { query } = useLocation(), [w, zet] = useState<WikiAntwoord | null>(null), [fout, zetFout] = useState<ApiFout | null>(null), meld = useMelding();
  const ververs = useCallback(async () => { zet(await api<WikiAntwoord>('/wiki')); zetFout(null); }, []);
  const laad = useCallback(() => { zetFout(null); ververs().catch(zetFout); }, [ververs]);
  useEffect(laad, [laad]);
  if (fout && !w) return <Fout fout={fout} opnieuw={laad} />;
  if (!w) return <Laden wat="Wiki laden" />;
  const lezer = w.ik.rol === 'lezer', mag = (d: DeelNaam) => (d === 'maken' ? w.maken && !lezer : d !== 'nieuw' || !lezer), kan = (Object.keys(DELEN) as DeelNaam[]).filter(mag), vraag = query.get('deel') as DeelNaam, artikel = !kan.includes(vraag) && (query.has('artikel') || query.has('zin')), deel = kan.includes(vraag) ? vraag : 'start', Deel = artikel ? ArtikelPagina : DELEN[deel][1], wacht = w.voorstellen.length + openMeldingen(w).length;
  return (
    <WikiLeverancier w={w} ververs={ververs}><div className="wiki flex flex-col gap-5">
      <div className="niet-printen flex flex-col gap-4">
        <PaginaKop titel="Wiki" rechts={<><ZoekWiki />{!lezer && deel !== 'nieuw' && <LinkKnop href={wikiHref('nieuw')}><PenLine aria-hidden="true" />Nieuw artikel</LinkKnop>}{w.personen && <Kies label="Proef als" value={w.ik.id} onChange={e => { api('/wiki/persoon', { body: { id: e.target.value } }).then(laad, x => meld((x as Error).message)); }}>{w.personen.map(p => <option key={p.id} value={p.id}>{p.naam}, {p.rol}</option>)}</Kies>}</>}>{deel === 'start' && !artikel ? UITLEG : null}</PaginaKop>
        <Tabs label="Onderdelen van de wiki" items={kan.filter(d => d !== 'nieuw').map(d => ({ naam: DELEN[d][0], href: wikiHref(d), nu: artikel || deel === 'nieuw' ? d === 'artikelen' : d === deel, ...(d === 'beoordelen' && wacht ? { aantal: wacht } : {}) }))} />
      </div>
      {w.geknoeid.length > 0 && <div role="alert" className="rounded-[12px] border border-cine-negative/50 bg-cine-surface p-4 text-[14px]"><p className="font-medium">{aantal(w.geknoeid.length, 'tekst is', 'teksten zijn')} buiten de wiki om veranderd.</p><p className="text-cine-fg-2">Ze staan niet op de pagina. Stel de goede tekst opnieuw voor.</p><ul className="lijst mt-2">{w.geknoeid.map(g => <li key={g.plek}>{g.waar}: {g.tekst}</li>)}</ul></div>}
      <Deel />
    </div></WikiLeverancier>
  );
}
