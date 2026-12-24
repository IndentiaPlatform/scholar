// Een woord of label dat zichzelf uitlegt. De teksten staan in shared/duiding.ts; hier staat hoe ze opengaan: bij aanwijzen met de muis,
// bij focus met het toetsenbord, en bij een tik op een aanraakscherm.
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@indentia/ui/primitives/hover-card';
import { alsTekst, groepVan, hoeVan, type Duiding } from '../shared/duiding.ts';
import { href } from './router.ts';
import { cn, labelStijl, type Toon } from './ui.tsx';

/**
 * Een kaart bij een woord. Op een aanraakscherm opent de eerste tik de kaart in plaats van de link. `knop`: elke klik opent hem.
 * `los`: het woord staat in een link of knop. De muis en de eerste tik openen de kaart; een klik met de muis gaat gewoon door.
 */
export function Kaart({ trigger, children, knop, los, klasse, zij }: { trigger: ReactElement; children: ReactNode; knop?: boolean; los?: boolean; klasse?: string; zij?: 'top' | 'bottom' }) {
  const [open, zet] = useState(false), raak = useRef(false);
  return (
    <HoverCard open={open} onOpenChange={zet} openDelay={180} closeDelay={140}>
      <HoverCardTrigger asChild onPointerDown={e => { raak.current = e.pointerType !== 'mouse'; }} onClick={e => { if (knop || (raak.current && !open)) { e.preventDefault(); if (los) e.stopPropagation(); zet(true); } raak.current = false; }}>{trigger}</HoverCardTrigger>
      <HoverCardContent side={zij} align="start" sideOffset={6} collisionPadding={12} className={cn('bronkaart', klasse)} onClick={e => { e.stopPropagation(); if ((e.target as Element).closest('a')) zet(false); }}>{children}</HoverCardContent>
    </HoverCard>
  );
}

interface DuidProps { d: Duiding; /** Wat er bij dit ene label nog bij hoort, zoals de punten. */ hier?: string; /** Staat in een link of knop: dan geen eigen knop, want die mogen niet in elkaar. */ los?: boolean; naam?: string; className?: string; children: ReactNode; /** Komt in de kaart op de plek van `hier`. */ extra?: ReactNode }
function Uitleg({ d, hier, extra }: Pick<DuidProps, 'd' | 'hier' | 'extra'>) {
  const g = groepVan(d), hoe = hoeVan(d);
  return (
    <>
      <p className="duid-kop">{d.naam}</p>
      <p>{d.wat}</p>
      {extra ?? (hier && <p className="duid-hier">{hier}</p>)}
      {d.niet && <p>{d.niet}</p>}
      {g && <p className="duid-voet">{hoe && <>{hoe} </>}<a href={`${href('/zekerheid')}#${g.id}`}>Alle labels uitgelegd</a></p>}
    </>
  );
}
function Vorm({ d, hier, los, naam, className, children, extra }: DuidProps) {
  const p = { className, 'data-duid': d.naam, 'aria-description': alsTekst(d, hier) };
  // Een lege title houdt de tooltip van de link eromheen weg; anders staan er twee over elkaar.
  return <Kaart knop={!los} los={los} klasse="duiding" trigger={los ? <span {...p} title="">{children}</span> : <button type="button" {...p} aria-label={naam}>{children}</button>}><Uitleg d={d} hier={hier} extra={extra} /></Kaart>;
}
/** Een woord in een zin, met een stippellijn eronder. */
export const Duid = ({ className, ...p }: DuidProps) => <Vorm {...p} className={cn('duid', className)} />;
/** Een teken of balk zonder stippellijn. */
export const Duidvlak = ({ className, ...p }: DuidProps) => <Vorm {...p} className={cn('duidvlak', className)} />;
/** Een label. */
export const Duidlabel = ({ toon, className, ...p }: DuidProps & { toon?: Toon }) => <Vorm {...p} className={cn(labelStijl(toon, className), 'duidlabel')} />;
