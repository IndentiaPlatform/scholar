// Kiezen welke publicaties meedoen, voor een samenvatting of een effectketen.
import { ListPlus, Plus, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Omslag } from './omslag.tsx';
import { MAX_REEKS, type WerkKort, type ZoekAntwoord } from '../shared/types.ts';
import { api } from './api.ts';
import { navigate, werkHref } from './router.ts';
import { Btn, invoer } from './ui.tsx';

/** Zoveel publicaties over een onderwerp komen er in één keer bij. */
const BESTE = 10;
interface Props {
  begin: readonly string[]; werken: Record<string, WerkKort>; accent: string; nieuw?: boolean; /** De nummers in de samenvatting. */ nummers?: string[];
  naar: (ids: readonly string[], accent?: string) => string; knop: string; opnieuw: string; /** De vraag boven het tweede veld. */ vraag: string; voorbeeld: string;
}
export function Samenstellen({ begin, werken, accent, nieuw = false, nummers, naar, knop, opnieuw, vraag, voorbeeld }: Props) {
  const [ids, zetIds] = useState<string[]>([...begin]), [bekend, zetBekend] = useState(werken), [a, zetA] = useState(accent), [q, zetQ] = useState(''), [tref, zetTref] = useState<WerkKort[] | null>(null);
  useEffect(() => zetBekend(o => ({ ...o, ...werken })), [werken]);
  useEffect(() => {
    if (q.trim().length < 2) { zetTref(null); return; }
    const c = new AbortController(), t = setTimeout(() => { api<ZoekAntwoord>(`/zoeken?${new URLSearchParams({ q, per: '20' })}`, { signal: c.signal }).then(d => zetTref(d.treffers.map(x => x.werk)), () => {}); }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [q]);
  const anders = nieuw || a.trim() !== accent || ids.length !== begin.length || ids.some(i => !begin.includes(i)), kan = ids.some(i => bekend[i]?.samen);
  const erbij = (l: readonly WerkKort[]) => { zetBekend(o => ({ ...o, ...Object.fromEntries(l.map(w => [w.id, w])) })); zetIds(o => [...new Set([...o, ...l.map(w => w.id)])].slice(0, MAX_REEKS)); };
  const rest = tref?.filter(w => !ids.includes(w.id)) ?? [], beste = rest.filter(w => w.samen).slice(0, Math.min(BESTE, MAX_REEKS - ids.length));
  return (
    <form className="flex flex-col gap-3.5" onSubmit={e => { e.preventDefault(); if (kan && anders) navigate(naar(ids, a.trim())); }}>
      {ids.length > 0 && <ol className="samen-keus">{ids.map(id => { const w = bekend[id]; const n = (nummers?.indexOf(id) ?? -1) + 1; return <li key={id}>{nummers && <span className={n ? 'nr' : 'nr leeg'}>{n || ''}</span>}{w && <Omslag w={w} stil className="w-[32px]" />}<div className="min-w-0 flex-1">{w ? <><a href={werkHref(id)}>{w.titel}</a><small>{w.instituut} {w.jaar}{w.samen === 'volledig' ? ' · volledige tekst' : w.samen ? ' · samenvatting van de auteurs' : ' · alleen de titel, doet niet mee'}</small></> : id}</div><button type="button" className="icoonknop klein" aria-label={`Haal ${w?.titel ?? id} weg`} onClick={() => zetIds(ids.filter(x => x !== id))}><X aria-hidden="true" /></button></li>; })}</ol>}
      <div className="relative"><Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-cine-fg-3" aria-hidden="true" /><input type="search" className={`${invoer} pl-9`} value={q} onChange={e => zetQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && q.trim()) e.preventDefault(); }} aria-label="Zoek publicaties om toe te voegen" placeholder={ids.length ? 'Publicatie of onderwerp toevoegen' : 'Zoek op titel, auteur of onderwerp'} disabled={ids.length >= MAX_REEKS} /></div>
      {tref && <div className="samen-keus kies">{beste.length > 1 && <p className="border-b border-cine-line py-1.5"><button type="button" className="tekstknop" onClick={() => { erbij(beste); zetQ(''); }}><ListPlus size={15} aria-hidden="true" />Voeg de beste {beste.length} over “{q.trim()}” toe</button></p>}<ul aria-label="Gevonden publicaties">{tref.length === 0 ? <li className="klein-grijs">Niets gevonden.</li> : rest.slice(0, 6).map(w => <li key={w.id}><div className="min-w-0 flex-1"><span>{w.titel}</span><small>{w.instituut} {w.jaar}{w.samen ? '' : ' · alleen de titel is openbaar'}</small></div><button type="button" className="icoonknop klein" disabled={!w.samen} aria-label={`Voeg ${w.titel} toe`} onClick={() => erbij([w])}><Plus aria-hidden="true" /></button></li>)}</ul></div>}
      <label className="veld">{vraag}<input className={invoer} value={a} onChange={e => zetA(e.target.value)} maxLength={200} placeholder={voorbeeld} /></label>
      <Btn type="submit" soort="hoofd" disabled={!kan || !anders} className="self-start"><Sparkles aria-hidden="true" />{nieuw ? knop : opnieuw}</Btn>
    </form>
  );
}
