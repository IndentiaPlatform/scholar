// Metadata uit een document tonen: links het papier met de plek waar het staat, rechts het veld. Dezelfde onderdelen
// dienen voor de gelezen rapporten en voor een document van de gebruiker.
import { Check, CircleAlert, CircleDashed, FileText, Globe, Plus, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ExtractConfidenceStrip, ExtractJsonView, ExtractMark } from '@indentia/ui/ops/cinematic/extract';
import type { EigenVeld, Veld, VeldOordeel } from '../shared/types.ts';
import { href } from './router.ts';
import { HERKOMST, VELD } from '../shared/duiding.ts';
import { Duid, Duidlabel } from './duid.tsx';
import { cn, Keuze, type Toon } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

export const OORDEEL: Record<VeldOordeel, { naam: string; toon: Toon; icoon: ReactNode }> = {
  gelijk: { naam: 'gelijk aan de site', toon: 'goed', icoon: <Check aria-hidden="true" /> },
  vollediger: { naam: 'preciezer dan de site', toon: 'keus', icoon: <Plus aria-hidden="true" /> },
  anders: { naam: 'anders dan de site', toon: 'amber', icoon: <CircleAlert aria-hidden="true" /> },
  'alleen-document': { naam: 'alleen in het rapport', toon: 'stil', icoon: <FileText aria-hidden="true" /> },
};
/** Niet elke waarde staat letterlijk in het document: een onderwerp of soort vat het model zelf samen. */
export const NietLetterlijk = ({ v }: { v: Veld }) => (v.letterlijk ? null : <Duidlabel d={v.pagina ? HERKOMST.nietPrecies : HERKOMST.afgeleid} toon="leeg">{v.pagina ? <><CircleDashed aria-hidden="true" />niet precies zo</> : <><Sparkles aria-hidden="true" />afgeleid door het model</>}</Duidlabel>);

export function VeldRij({ v, taal, actief, over, acties, bron = true, children }: { v: Veld; taal?: string; actief?: boolean; over?: (id: string | null) => void; acties?: ReactNode; /** toon de vergelijking met de site */ bron?: boolean; children?: ReactNode }) {
  const o = bron && v.oordeel ? OORDEEL[v.oordeel] : undefined;
  return (
    <div id={`veld-${v.veld}`} onMouseEnter={over && (() => over(v.veld))} onMouseLeave={over && (() => over(null))} className={cn('grid gap-x-4 gap-y-0.5 rounded-[9px] px-2.5 py-2.5 transition-colors sm:grid-cols-[138px_minmax(0,1fr)]', actief && 'bg-cine-surface-2')}>
      <dt className="pt-px text-[13px] text-cine-fg-3">{v.naam}</dt>
      <dd className="min-w-0">
        {children || <p className={cn('text-[14.5px] leading-normal [overflow-wrap:anywhere] text-cine-fg', (v.veld === 'titel' || v.veld === 'documentnummer') && 'font-medium')}><T t={v.waarde} taal={v.letterlijk ? taal : 'nl'} /></p>}
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5">{o && <Duidlabel d={VELD[v.oordeel!]} toon={o.toon}>{o.icoon}{o.naam}</Duidlabel>}<NietLetterlijk v={v} />{acties}</p>
        {bron && v.oordeel === 'anders' && <p className="mt-1.5 flex gap-2 text-[13px] leading-normal text-cine-fg-2"><Globe className="mt-[3px] size-3.5 shrink-0 text-cine-warning" aria-hidden="true" /><span>De site zegt: {v.catalogus || 'niets'}. {v.verschil}</span></p>}
        {bron && v.oordeel === 'vollediger' && v.catalogus && <p className="mt-1 text-[12.5px] leading-normal text-cine-fg-3">Op de site: {v.catalogus.length > 140 ? `${v.catalogus.slice(0, 140)}…` : v.catalogus}</p>}
      </dd>
    </div>
  );
}

/** Het papier: per pagina de regels waar een veld vandaan komt. */
export function Papier({ velden, actief, over, link }: { velden: Veld[]; actief: string | null; over: (id: string | null) => void; link?: (pagina: number, citaat: string) => ReactNode }) {
  const per = new Map<number, Veld[]>();
  for (const v of velden) if (v.pagina && v.fragment) per.set(v.pagina, [...(per.get(v.pagina) ?? []), v]);
  if (!per.size) return <p className="rounded-[10px] border border-dashed border-cine-line-strong p-4 text-[13.5px] text-cine-fg-3">Geen van deze velden staat letterlijk in het document.</p>;
  return (
    <div className="flex flex-col gap-3">{[...per].sort((a, b) => a[0] - b[0]).map(([p, l]) => (
      <section key={p} aria-label={`Pagina ${p}`} className="papier px-4! pt-3! pb-4!">
        <p className="mb-2 flex items-baseline justify-between gap-3 text-[12.5px] text-(--papier-zacht)"><span>Pagina {p}</span>{link?.(p, l[0]!.fragment![1].length > 5 ? l[0]!.fragment![1] : l[0]!.fragment!.join(''))}</p>
        <div className="flex flex-col gap-2.5 text-[13.5px] leading-[1.65]">{l.map(v => <p key={v.veld} className="[overflow-wrap:anywhere]"><span className="text-(--papier-zacht)">{v.fragment![0]}</span><ExtractMark fieldId={v.veld} tone={v.oordeel === 'anders' ? 'warning' : 'info'} marked active={actief === v.veld} onHoverChange={h => over(h ? v.veld : null)}><span title={v.naam}>{v.fragment![1]}</span></ExtractMark><span className="text-(--papier-zacht)">{v.fragment![2]}</span></p>)}</div>
      </section>
    ))}</div>
  );
}

interface PaneelProps { velden: (Veld | EigenVeld)[]; rij?: (v: Veld, actief: boolean, over: (id: string | null) => void) => ReactNode; link?: (pagina: number, citaat: string) => ReactNode; bron?: boolean; bijschrift?: ReactNode; /** alles in één beeld */ beeld?: ReactNode; /** taal van het document */ taal?: string; /** begin met de velden in plaats van het beeld */ eerst?: 'velden' }
/** Papier en velden naast elkaar, met de keuze om de ruwe uitkomst te zien. */
export function VeldenPaneel(p: PaneelProps) { return <VertaalGroep><Paneel {...p} /></VertaalGroep>; }
function Paneel({ velden, rij, link, bron, bijschrift, beeld, taal, eerst }: PaneelProps) {
  const [actief, zet] = useState<string | null>(null), [hoe, zetHoe] = useState<'beeld' | 'velden' | 'json'>(beeld && !eerst ? 'beeld' : 'velden'), zeker = velden.filter(v => v.zekerheid !== undefined);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2"><Keuze label="Weergave" waarde={hoe} kies={zetHoe} opties={[...(beeld ? [['beeld', 'Overzicht'] as const] : []), ['velden', beeld ? 'Vindplaatsen' : 'Velden'], ['json', 'JSON']]} />{hoe === 'velden' && <VertaalKnop wat="Velden" />}
        {zeker.length > 0 && <div className="flex items-center gap-2.5 text-[12.5px] text-cine-fg-3" ><Duid d={HERKOMST.zelfcijfer} extra={<p><a href={`${href('/zekerheid')}#metadata`}>Zo vaak klopte het in een steekproef</a></p>}>Zekerheid volgens het model zelf</Duid><ExtractConfidenceStrip bars={zeker.map(v => ({ id: v.veld, value: v.zekerheid!, check: v.oordeel === 'anders' || !v.letterlijk }))} onBarClick={id => { zetHoe('velden'); zet(id); requestAnimationFrame(() => document.getElementById(`veld-${id}`)?.scrollIntoView({ block: 'center' })); }} /></div>}
        {bijschrift}</div>
      {hoe === 'beeld' ? beeld : hoe === 'json' ? <div className="max-h-[560px] overflow-auto rounded-[10px] border border-cine-line bg-cine-bg p-3 text-[12.5px]"><ExtractJsonView value={Object.fromEntries(velden.map(v => [v.veld, { waarde: v.waarde, ...(v.pagina ? { pagina: v.pagina } : {}), letterlijk: v.letterlijk, ...(v.zekerheid !== undefined ? { zekerheid: v.zekerheid } : {}), ...(v.oordeel ? { oordeel: v.oordeel } : {}), ...(v.catalogus ? { site: v.catalogus } : {}) }]))} /></div> : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <Papier velden={velden} actief={actief} over={zet} link={link} />
          <dl className="-mx-2.5 flex flex-col gap-0.5">{velden.map(v => rij?.(v, actief === v.veld, zet) ?? <VeldRij key={v.veld} v={v} taal={taal} actief={actief === v.veld} over={zet} bron={bron} />)}</dl>
        </div>
      )}
    </div>
  );
}
