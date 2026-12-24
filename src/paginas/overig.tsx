// Auteur en bibliotheek.
import { Bookmark, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Auteurteken } from '../auteurteken.tsx';
import { Band } from '../band.tsx';
import type { Bieb, WerkKort } from '../../shared/types.ts';
import { GastUitleg } from '../aanmelden.tsx';
import { api, useApi } from '../api.ts';
import { Begrippen, datumKort, getal, Haal, Jaren, useMelding, useTitel, WerkRegel } from '../delen.tsx';
import { auteurHref, basePath, href, updateQuery, useLocation } from '../router.ts';
import { ReeksKnop } from '../samenvatting.tsx';
import { useSessie } from '../sessie.ts';
import { Btn, invoer, Kies, Kop, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { Zij } from './begrippen.tsx';

// ---- Auteur
interface AuteurAntwoord { naam: string; aantal: number; jaren: { jaar: number; aantal: number }[]; samen: { naam: string; aantal: number }[]; begrippen: { id: string; naam: string; aantal: number }[]; instituten: { naam: string; aantal: number }[]; werken: WerkKort[] }
export function Auteur() {
  const { query } = useLocation(), naam = query.get('naam') ?? '';
  useTitel(naam);
  return <Haal staat={useApi<AuteurAntwoord>(`/auteurs/${encodeURIComponent(naam)}`)} wat="Auteur laden">{d => (
    <div className="flex flex-col gap-5">
      <Band teken={<Auteurteken naam={d.naam} className="size-[52px] text-[19px]!" />} patroon="lucht" naam={d.naam} boven="Auteur" titel={d.naam} rechts={<ReeksKnop werken={d.werken} />}>{getal(d.aantal)} {d.aantal === 1 ? 'publicatie' : 'publicaties'} bij {d.instituten.map(i => i.naam).join(' en ')}</Band>
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4">{d.jaren.length > 1 && <Vlak><Jaren jaren={d.jaren} /></Vlak>}<Vlak className="p-0! md:p-0!"><div className="werken">{d.werken.map(w => <WerkRegel key={w.id} werk={w} />)}</div></Vlak></div>
        <aside className="flex min-w-0 flex-col gap-4">
          {d.begrippen.length > 0 && <Zij titel="Onderwerpen"><Begrippen lijst={d.begrippen.map(b => ({ id: b.id, nl: b.naam }))} /></Zij>}
          {d.samen.length > 0 && <Zij titel="Schreef samen met"><ul className="compact">{d.samen.map(s => <li key={s.naam}><a href={auteurHref(s.naam)}>{s.naam}</a><small>{s.aantal} keer</small></li>)}</ul></Zij>}
          <p className="klein-grijs px-1">Dit is een naam uit de metadata, geen vastgestelde persoon. Twee mensen met dezelfde naam en voorletters staan hier bij elkaar.</p>
        </aside>
      </div>
    </div>
  )}</Haal>;
}

// ---- Bibliotheek
type BiebAntwoord = Omit<Bieb, 'samenvattingen'> & { samenvattingen: { id: string }[] } & { werken: Record<string, WerkKort> };
export function Bibliotheek() {
  useTitel('Bibliotheek');
  const staat = useApi<BiebAntwoord>('/bibliotheek'), { query } = useLocation(), label = query.get('label'), meld = useMelding(), { gast } = useSessie();
  const doe = (body: object, tekst: string) => api('/bibliotheek', { body }).then(() => { meld(tekst); staat.opnieuw(); }, e => meld((e as Error).message));
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Bookmark} patroon="zee" titel="Bibliotheek">Alleen u ziet wat hier staat.{gast && <> <GastUitleg wat="Bewaarde publicaties verdwijnen" /></>}</Band>
      <Haal staat={staat} wat="Bibliotheek laden">{b => {
        const labels = [...new Set(b.items.flatMap(i => i.labels))].sort(), l = b.items.filter(i => b.werken[i.werk] && (!label || i.labels.includes(label)));
        return (
          <div className="flex flex-col gap-4">
            {b.samenvattingen.length > 0 && <p className="text-[14px] text-cine-fg-2">U heeft ook {b.samenvattingen.length === 1 ? 'één samenvatting' : `${b.samenvattingen.length} samenvattingen`} bewaard. <a href={href('/samenvatting')}>Naar uw samenvattingen</a></p>}
            {b.zoekopdrachten.length > 0 && <Vlak><Kop>Bewaarde zoekopdrachten</Kop><ul>{b.zoekopdrachten.map(z => <li key={z.id} className="flex flex-wrap items-center gap-x-4 border-t border-cine-line py-2 text-[14.5px] first:border-0"><a className="mr-auto text-cine-fg hover:text-cine-accent" href={`${basePath}/zoeken?${z.vraag}`}>{z.naam}</a><span className="text-[13px] text-cine-fg-3">{datumKort(z.op)}</span><button type="button" className="tekstknop" onClick={() => void doe({ actie: 'verwijder-zoekopdracht', id: z.id }, 'Zoekopdracht verwijderd.')}>Verwijder</button></li>)}</ul></Vlak>}
            {b.items.length === 0 ? <Leeg icoon={<Bookmark />}><p>Uw bibliotheek is leeg. Klik bij een publicatie op “Bewaar”, dan staat hij hier.</p><LinkKnop href={href('/zoeken')}>Zoek een publicatie</LinkKnop></Leeg> : <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-cine-fg-2"><p className="mr-auto"><strong className="font-semibold text-cine-fg tabular-nums">{getal(l.length)}</strong> {l.length === 1 ? 'publicatie' : 'publicaties'}</p>{labels.length > 0 && <Kies label="Label" value={label ?? ''} onChange={e => updateQuery({ label: e.target.value })}><option value="">Alle</option>{labels.map(x => <option key={x}>{x}</option>)}</Kies>}<ReeksKnop werken={l.map(i => b.werken[i.werk]!)} className="px-0" /><span className="links-rij">Exporteer {(['bibtex', 'ris', 'apa'] as const).map(v => <a key={v} download href={`${basePath}/api/v1/bibliotheek/export?vorm=${v}`}>{v === 'bibtex' ? 'BibTeX' : v.toUpperCase()}</a>)}</span></div>
              <Vlak className="p-0! md:p-0!"><div className="werken">{l.map(i => <WerkRegel key={i.werk} werk={b.werken[i.werk]} extra={<Notitie item={i} bewaar={(labels2, notitie) => doe({ actie: 'bewaar', werk: i.werk, labels: labels2, notitie }, 'Bewaard.')} />} />)}</div></Vlak></>}
          </div>
        );
      }}</Haal>
    </div>
  );
}
function Notitie({ item, bewaar }: { item: Bieb['items'][number]; bewaar: (labels: string[], notitie: string) => Promise<unknown> }) {
  const [open, zet] = useState(false), [l, zetL] = useState(item.labels.join(', ')), [n, zetN] = useState(item.notitie);
  if (!open) return <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[14px] text-cine-fg-2">{item.labels.map(x => <a key={x} className="chip" href={href('/bibliotheek', { label: x })}>{x}</a>)}{item.notitie}<button type="button" className="tekstknop" onClick={() => zet(true)}><Pencil size={13} aria-hidden="true" />{item.notitie || item.labels.length ? 'Wijzig' : 'Label of notitie toevoegen'}</button></p>;
  return <form className="mt-2 flex max-w-[620px] flex-col gap-3 rounded-[10px] bg-cine-surface-2 p-3.5" onSubmit={e => { e.preventDefault(); void bewaar(l.split(',').map(x => x.trim()).filter(Boolean), n).then(() => zet(false)); }}><label className="veld">Labels, met komma's ertussen<input className={invoer} value={l} onChange={e => zetL(e.target.value)} /></label><label className="veld">Notitie<textarea className={`${invoer} h-auto py-2`} value={n} rows={3} maxLength={2000} onChange={e => zetN(e.target.value)} /></label><div className="flex gap-2"><Btn type="submit" soort="hoofd">Bewaar</Btn><Btn soort="kaal" onClick={() => zet(false)}>Annuleer</Btn></div></form>;
}
