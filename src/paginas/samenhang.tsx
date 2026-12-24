// Verbanden tussen publicaties: rond één publicatie, of tussen de treffers van een zoekvraag.
import { Waypoints } from 'lucide-react';
import { useMemo } from 'react';
import { Band } from '../band.tsx';
import type { Samenhang } from '../../shared/samenhang.ts';
import type { WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { getal, Haal, useTitel, Zoekveld } from '../delen.tsx';
import { Graafbeeld } from '../graaf.tsx';
import { href, navigate, updateQuery, useLocation, werkHref } from '../router.ts';
import { cn, Keuze, Leeg } from '../ui.tsx';

/** Eén publicatie, van binnen of met haar omgeving. Ook te zien op de pagina van de publicatie zelf. */
export function WerkSamenhang({ id, laag, kies, hoog }: { id: string; laag: 'binnen' | 'tussen'; kies: (l: 'binnen' | 'tussen') => void; hoog?: string }) {
  const { query } = useLocation(), ruim = query.get('ruim') === '1', s = useApi<Samenhang>(`/werken/${encodeURIComponent(id)}/samenhang?laag=${laag}${ruim ? '&ruim=1' : ''}`);
  return (
    <Haal staat={s} wat="Graaf tekenen">{d => <Graafbeeld key={`${id}-${laag}-${ruim}`} data={d} werk={id} hoog={hoog} onKies={w => navigate(href('/samenhang', { werk: w }))}
      kop={<Keuze label="Laag" waarde={laag} kies={kies} opties={[['binnen', 'Binnen deze publicatie'], ['tussen', 'Met andere publicaties']]} />}
      meer={<button type="button" className="tekstknop" onClick={() => updateQuery({ ruim: ruim ? undefined : '1' }, { replace: true })}>{ruim ? 'Toon minder' : 'Toon meer'}</button>} />}</Haal>
  );
}
const VOORBEELD = ['windpark aanvaring', 'waterstof', 'duurzame kerosine', 'quantumveilig', 'cavitatie', 'drones'];
export function SamenhangPagina() {
  const { query } = useLocation(), werk = query.get('werk') ?? '', q = query.get('q') ?? '', per = query.get('per') === '40' ? '40' : '18';
  useTitel(werk ? 'Samenhang' : q ? `Samenhang: ${q}` : 'Samenhang tussen publicaties');
  return (
    <div className="flex flex-col gap-3">
      <Band icoon={Waypoints} patroon="lucht" naam="samenhang" titel="Samenhang" rechts={<div className="w-[440px] max-w-full"><Zoekveld waarde={q} naar="/samenhang" /></div>}
        onder={!werk && <div className="flex flex-wrap items-center gap-1.5"><a className={cn('chip', !q && 'nu')} href={href('/samenhang')}>Alle stellingen</a>{VOORBEELD.map(v => <a key={v} className={cn('chip', v === q && 'nu')} href={href('/samenhang', { q: v })}>{v}</a>)}</div>}>Begrippen, auteurs, verwijzingen en stellingen die publicaties verbinden.</Band>
      {werk ? <RondWerk id={werk} laag={query.get('laag') === 'binnen' ? 'binnen' : 'tussen'} /> : <Zoekgraaf q={q} per={per} />}
    </div>
  );
}
function RondWerk({ id, laag }: { id: string; laag: 'binnen' | 'tussen' }) {
  const w = useApi<{ kort: WerkKort }>(`/werken/${encodeURIComponent(id)}`).data?.kort;
  return <><p className="text-[15px] text-cine-fg-2">{w && <>Rond <a href={werkHref(id)} className="font-medium">{w.titel}</a> ({w.instituut} {w.jaar}). </>}<a className="tekstknop" href={href('/samenhang')}>Ander onderwerp</a></p><WerkSamenhang id={id} laag={laag} kies={l => updateQuery({ laag: l }, { replace: true })} hoog="max(480px, calc(100dvh - 250px))" /></>;
}
function Zoekgraaf({ q, per }: { q: string; per: string }) {
  const s = useApi<Samenhang & { totaal: number }>(`/samenhang?${new URLSearchParams({ q, per })}`), leeg = useMemo(() => s.data && s.data.knopen.length === 0, [s.data]);
  if (leeg) return <Leeg icoon={<Waypoints />}><p>Geen publicatie past bij “{q}”. Probeer minder of andere woorden.</p></Leeg>;
  return <Haal staat={s} wat="Graaf tekenen">{d => <Graafbeeld key={`${q}-${per}`} data={d} hoog="max(480px, calc(100dvh - 260px))" onKies={w => navigate(href('/samenhang', { werk: w }))}
    kop={q ? <span className="text-[13px] text-cine-fg-3 tabular-nums">{getal(Math.min(Number(per), d.totaal))} van {getal(d.totaal)} publicaties</span> : undefined} meer={q && d.totaal > 18 ? <button type="button" className="tekstknop" onClick={() => updateQuery({ per: per === '40' ? undefined : '40' }, { replace: true })}>{per === '40' ? 'Toon minder' : 'Toon meer'}</button> : undefined} />}</Haal>;
}
