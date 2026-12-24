// De assistent naast een open document. Een gesprek hoort bij dat document en staat ook gewoon bij de andere gesprekken.
import { Maximize2, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AssistentStatus, GesprekKort } from '../../shared/gesprek.ts';
import type { DocumentMeta } from '../../shared/types.ts';
import { GastUitleg } from '../aanmelden.tsx';
import { useApi } from '../api.ts';
import { datumKort, Fout, Laden, useMelding } from '../delen.tsx';
import { href } from '../router.ts';
import { useSessie, useWaarheen } from '../sessie.ts';
import { LinkKnop } from '../ui.tsx';
import { gesprekHref, Invoer, stel, Verloop } from './assistent.tsx';

const NIEUW = 'nieuw';
export interface OpenDocument { m: DocumentMeta; titel: string; pagina: number; /** Waar het document te lezen is, als de tekst niet in Scholar staat. De lezer noemt dan zelf de bladzijde waar hij is. */ instituut?: string; kies?: (p: number) => void; /** De tekst van het blok dat de lezer aanwees. */ passage?: string; /** Zet de cursor in het invoerveld. */ focus: boolean }

/** Staat de tekst niet hier, dan weten we alleen welke bladzijde open ligt als de lezer dat zegt. */
const inBeeld = (d: OpenDocument) => (d.kies && d.pagina === 1 ? undefined : d.pagina);

export function DocumentAssistent(d: OpenDocument) {
  const { m, titel } = d, status = useApi<AssistentStatus>('/assistent'), lijst = useApi<GesprekKort[]>(m.leesbaar ? `/gesprekken?document=${encodeURIComponent(m.id)}` : null), [keus, kies] = useState('');
  if (!m.leesbaar) return <div className="leesinhoud"><GeenTekst m={m} wat="De assistent kan dit document niet lezen" /><p className="mt-3"><LinkKnop href={href('/assistent', { vraag: `Wat staat er in Scholar over het onderwerp van “${titel}”?` })}>Vraag over het onderwerp in heel Scholar</LinkKnop></p></div>;
  const mis = lijst.fout ? lijst : status.fout ? status : undefined, s = status.data;
  if (mis) return <div className="leesinhoud"><Fout fout={mis.fout!} opnieuw={mis.opnieuw} /></div>;
  if (!lijst.data || !s) return <Laden wat="Assistent laden" />;
  const alle = lijst.data, nu = keus || alle[0]?.id || NIEUW;
  return (
    <>
      {alle.length > 0 && <div className="leesbalk">
        <select aria-label="Gesprek over dit document" value={nu} onChange={e => kies(e.target.value)} className="h-8 min-w-0 flex-1 basis-[180px] cursor-pointer rounded-[8px] border border-cine-line-strong bg-cine-surface px-2 text-[13px] text-cine-fg outline-none focus-visible:ring-2 focus-visible:ring-cine-accent">
          {nu !== NIEUW && !alle.some(g => g.id === nu) && <option value={nu}>Dit gesprek</option>}
          {alle.map(g => <option key={g.id} value={g.id}>{g.titel} · {datumKort(g.gewijzigd)}</option>)}
          <option value={NIEUW}>Nieuw gesprek</option>
        </select>
        <button type="button" className="tekstknop" disabled={nu === NIEUW} onClick={() => kies(NIEUW)}><Plus size={14} aria-hidden="true" />Nieuw</button>
        {nu !== NIEUW && <a className="tekstknop" href={gesprekHref(nu)}><Maximize2 size={13} aria-hidden="true" />Hele pagina</a>}
      </div>}
      {nu === NIEUW ? <Begin {...d} status={s} klaar={id => { kies(id); lijst.opnieuw(); }} />
        : <Verloop key={nu} id={nu} status={s} ververs={lijst.opnieuw} paneel={{ titel, pagina: inBeeld(d), snel: stuur => <Snel {...d} stuur={stuur} /> }} />}
    </>
  );
}

/** Waarom er van dit document niets te lezen valt voor een taalmodel. */
export const GeenTekst = ({ m, wat }: { m: DocumentMeta; wat: string }) => <p className="melding">{wat}: {m.besloten ? 'het noemt zichzelf vertrouwelijk of beperkt verspreidbaar. Daarom gaat de tekst niet naar een taalmodel.' : 'in de PDF zit geen tekst die een computer kan lezen, zoals bij een scan.'}</p>;

const pas = (t: string, n: number) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s; };
/** Vragen bij wat er nu voor de lezer ligt: de open bladzijde, en het gekozen blok. */
function Snel({ m, pagina, kies, passage, stuur, uit }: OpenDocument & { stuur: (v: string) => void; uit?: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-1.5">
      {kies && <label className="flex items-center gap-1.5 text-[13px] text-cine-fg-2">Bladzijde<input type="number" min={1} max={m.paginas} value={pagina} onChange={e => kies(Math.min(Math.max(Math.trunc(Number(e.target.value)) || 1, 1), m.paginas))} className="h-7 w-[64px] rounded-[7px] border border-cine-line-strong bg-cine-surface px-2 text-[13px] text-cine-fg tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-cine-accent" /></label>}
      <button type="button" className="chip cursor-pointer" disabled={uit} onClick={() => stuur(`Leg bladzijde ${pagina} uit in gewone taal.`)}>{kies ? 'Leg uit' : `Leg bladzijde ${pagina} uit`}</button>
      {passage && passage.length > 20 && <button type="button" className="chip cursor-pointer" disabled={uit} title={pas(passage, 200)} onClick={() => stuur(`Leg deze passage van bladzijde ${pagina} uit in gewone taal: “${pas(passage, 320)}”`)}>Leg de gekozen passage uit</button>}
    </p>
  );
}

const VRAGEN = ['Waar gaat dit document over?', 'Wat zijn de belangrijkste uitkomsten, met de getallen erbij?', 'Hoe is dit onderzocht?', 'Welke beperkingen noemen de auteurs?', 'Wat zeggen andere publicaties in Scholar hierover?'];
function Begin({ status, klaar, ...d }: OpenDocument & { status: AssistentStatus; klaar: (id: string) => void }) {
  const [t, zet] = useState(''), [bezig, zetBezig] = useState(false), meld = useMelding(), { gast, eigenModel } = useSessie(), waarheen = useWaarheen();
  useEffect(() => { if (d.focus) document.getElementById('vraag')?.querySelector('textarea')?.focus({ preventScroll: true }); }, [d.focus]);
  const stuur = (v: string) => { if (bezig) return; zetBezig(true); stel(v, undefined, [], { document: d.m.id, pagina: inBeeld(d) }).then(klaar, e => { meld((e as Error).message); zetBezig(false); }); };
  return (
    <>
      <div className="leesinhoud" tabIndex={0} role="region" aria-label="Assistent"><div className="flex flex-col gap-4">
        <div><h2 className="font-disp text-[20px] leading-tight font-semibold text-cine-fg">Vraag dit document</h2><p className="mt-1.5 max-w-[62ch] text-cine-fg-2">De assistent leest dit document en noemt bij elk antwoord de bladzijde. {d.instituut ? `Een verwijzing opent de PDF bij ${d.instituut} op die bladzijde.` : 'Klik op een verwijzing en de tekst gaat erheen.'}</p></div>
        {status.beschikbaar ? <ul className="flex flex-col gap-1.5">{VRAGEN.map(v => <li key={v}><button type="button" disabled={bezig} onClick={() => stuur(v)} className="w-full cursor-pointer rounded-[9px] border border-cine-line bg-cine-bg px-3 py-2 text-left text-[14px] leading-snug text-cine-fg-2 outline-none hover:border-cine-line-strong hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent disabled:cursor-default disabled:opacity-60">{v}</button></li>)}</ul> : <p className="melding">De assistent is nu niet beschikbaar. {status.reden}</p>}
        <p className="klein-grijs">Uw vraag en de tekst van dit document gaan {waarheen}.{eigenModel ? '' : ' Zet er dus geen vertrouwelijke gegevens in.'} Alleen u ziet het gesprek. {gast ? <GastUitleg wat="Het verdwijnt" /> : null}</p>
      </div></div>
      {status.beschikbaar && <div className="paneel-invoer"><Snel {...d} stuur={stuur} uit={bezig} /><Invoer waarde={t} zet={zet} stuur={stuur} bezig={bezig} max={status.maxVraag} uitleg="Stel een vraag over dit document" /></div>}
    </>
  );
}
