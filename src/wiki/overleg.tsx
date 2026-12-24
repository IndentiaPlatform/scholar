// Overleg bij een artikel: vragen en opmerkingen met antwoorden. Iedereen mag meepraten; sluiten doet wie mag schrijven.
import { Check, MessageSquarePlus, Reply } from 'lucide-react';
import { useState } from 'react';
import { draden, type Artikel, type Draad } from '../../shared/wiki.ts';
import { useMelding } from '../delen.tsx';
import { Btn, Kop, Label, Leeg, Vlak } from '../ui.tsx';
import { aantal, tijdstip, useWiki, vak, zinHref, zoekZin } from './delen.tsx';

function Schrijfvak({ label, knop, verstuur, sluit }: { label: string; knop: string; verstuur: (t: string) => Promise<boolean>; sluit?: () => void }) {
  const { bezig } = useWiki(), [t, zet] = useState(''), meld = useMelding();
  return (
    <form className="flex flex-col gap-2.5" onSubmit={async e => { e.preventDefault(); if (!t.trim()) return meld('Schrijf eerst uw opmerking.'); if (await verstuur(t.trim())) { zet(''); sluit?.(); } }}>
      <label className="veld">{label}<textarea className={vak} rows={3} maxLength={2000} autoFocus={!!sluit} value={t} onChange={e => zet(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }} /></label>
      <div className="flex gap-2"><Btn type="submit" soort="hoofd" disabled={bezig}>{knop}</Btn>{sluit && <Btn onClick={sluit}>Annuleer</Btn>}</div>
    </form>
  );
}
export function Overleg({ a }: { a: Artikel }) {
  const { w, doe } = useWiki(), l = draden(w, a.id), open = l.filter(d => !d.begin.gesloten).reverse(), dicht = l.filter(d => d.begin.gesloten).reverse();
  return (
    <div className="flex max-w-[780px] flex-col gap-5">
      <Vlak><Kop onder="Vraag iets over dit artikel, of stel voor wat er beter kan. Een redacteur of beoordelaar leest mee. De tekst zelf verandert hier niet door.">Nieuw onderwerp</Kop><Schrijfvak label="Uw vraag of opmerking" knop="Plaats" verstuur={tekst => doe('/meldingen', { artikel: a.id, tekst })} /></Vlak>
      {!l.length && <Leeg><MessageSquarePlus size={20} aria-hidden="true" className="text-cine-fg-3" /><p>Er is nog geen overleg over dit artikel.</p></Leeg>}
      {open.map(d => <Gesprek key={d.begin.id} d={d} />)}
      {dicht.length > 0 && <details><summary>{aantal(dicht.length, 'afgesloten gesprek', 'afgesloten gesprekken')}</summary><div className="mt-3 flex flex-col gap-4">{dicht.map(d => <Gesprek key={d.begin.id} d={d} />)}</div></details>}
    </div>
  );
}
export function Gesprek({ d }: { d: Draad }) {
  const { w, doe, lezer, bezig } = useWiki(), meld = useMelding(), [antwoord, zet] = useState(false), z = d.begin.over === 'zin' ? zoekZin(w, d.begin.plek) : undefined;
  return (
    <Vlak className="flex flex-col gap-4">
      {d.begin.over === 'zin' && <div className="papier text-[14px]"><p>{d.begin.zin ?? 'De zin waar dit over ging, staat niet meer op de pagina.'}</p>{z && <p className="mt-1 text-[13px]"><a href={zinHref(z.a.id, z.z.id)}>Ga naar deze zin</a></p>}</div>}
      <ol className="flex flex-col gap-4">{[d.begin, ...d.antwoorden].map((m, i) => <li key={m.id} className={i ? 'border-l-2 border-cine-line pl-4' : undefined}><p className="flex flex-wrap items-center gap-x-2 text-[13px] text-cine-fg-3"><strong className="font-medium text-cine-fg">{m.door}</strong>{tijdstip(m.op)}{!i && m.gesloten && <Label toon="goed"><Check aria-hidden="true" />Afgesloten</Label>}</p><p className="mt-1 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.tekst}</p></li>)}</ol>
      {!d.begin.gesloten && (antwoord ? <Schrijfvak label="Uw antwoord" knop="Antwoord" verstuur={tekst => doe('/meldingen', { antwoord_op: d.begin.id, tekst })} sluit={() => zet(false)} />
        : <div className="flex flex-wrap gap-x-4"><button type="button" className="tekstknop" onClick={() => zet(true)}><Reply size={14} aria-hidden="true" />Antwoord</button>{!lezer && <button type="button" className="tekstknop" disabled={bezig} onClick={() => void doe(`/meldingen/${d.begin.id}/sluiten`, {}, () => meld('Afgesloten. Het gesprek blijft hier te lezen.'))}><Check size={14} aria-hidden="true" />Sluit af</button>}</div>)}
    </Vlak>
  );
}
