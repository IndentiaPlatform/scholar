// Het omslag van een publicatie, het beeld van een vakgebied en de band achter een paginakop.
import { Anchor, Atom, Cpu, HeartPulse, Leaf, Layers, Orbit, Plane, Radar, Shapes, type LucideIcon } from 'lucide-react';
import { memo, useId, useMemo } from 'react';
import { GEBIED, type Gebied } from '../shared/gebied.ts';
import type { WerkKort } from '../shared/types.ts';
import { teken, VERF, type Tekening } from './patroon.ts';
import { HUIS } from './thema/palet.ts';
import { cn } from './ui.tsx';

export const GEBIED_ICOON: Record<Gebied, LucideIcon> = { zee: Anchor, lucht: Plane, ruimte: Orbit, energie: Atom, materiaal: Layers, digitaal: Cpu, milieu: Leaf, mens: HeartPulse, defensie: Radar, overig: Shapes };

export const Beeld = ({ t, snij = 'slice', className }: { t: Tekening; snij?: 'slice' | 'meet'; className?: string }) => {
  const id = useId(), a = (t.hoek * Math.PI) / 180;
  return (
    <svg viewBox={`0 0 ${t.b} ${t.h}`} preserveAspectRatio={`xMidYMid ${snij}`} aria-hidden="true" className={className}>
      <defs><linearGradient id={id} x1={0.5 - Math.cos(a) / 2} y1={0.5 - Math.sin(a) / 2} x2={0.5 + Math.cos(a) / 2} y2={0.5 + Math.sin(a) / 2}><stop stopColor={t.naar} /><stop offset="1" stopColor={t.van} /></linearGradient></defs>
      <rect width={t.b} height={t.h} fill={`url(#${id})`} />
      {t.lagen.map((l, i) => <path key={i} d={l.d} fill={l.vul ?? 'none'} stroke={l.lijn} strokeWidth={l.dik} strokeLinecap="round" opacity={l.o} />)}
    </svg>
  );
};

/** Het omslag. Scholar tekent het zelf uit vakgebied en nummer. Vanaf 84 pixels breed staan instituut en jaar erop. */
export const Omslag = memo(function Omslag({ w, className, stil }: { w: Pick<WerkKort, 'id' | 'gebied' | 'instituut' | 'jaar'>; className?: string; /** Zonder tekst, ook als er plaats is. */ stil?: boolean }) {
  const t = useMemo(() => teken(w.gebied, w.id), [w.gebied, w.id]);
  return (
    <span className={cn('omslag', className)} data-gebied={w.gebied} title={`${GEBIED[w.gebied].naam}. Dit omslag tekent Scholar zelf.`} aria-hidden="true">
      <Beeld t={t} />{!stil && <span className="omslag-tekst"><b>{w.instituut}</b><i>{w.jaar}</i></span>}
    </span>
  );
});
/** Drie omslagen op elkaar, voor een reeks. */
export const Stapel = ({ werken, className }: { werken: readonly Pick<WerkKort, 'id' | 'gebied' | 'instituut' | 'jaar'>[]; className?: string }) => <span className={cn('stapel', className)} aria-hidden="true">{werken.slice(0, 4).map(w => <Omslag key={w.id} w={w} stil />)}</span>;

/** Een tegel of band met de tekening van een vakgebied. */
export const Vakbeeld = memo(function Vakbeeld({ gebied, naam = gebied, b = 320, h = 160, huis, className }: { gebied: Gebied; naam?: string; b?: number; h?: number; /** In het blauw van Scholar in plaats van de kleur van het vakgebied. */ huis?: boolean; className?: string }) {
  const t = useMemo(() => teken(gebied, naam, b, h, huis ? HUIS : undefined), [gebied, naam, b, h, huis]);
  return <Beeld t={t} className={className} />;
});
/** Icoon in de kleur van het vakgebied. */
export const GebiedTeken = ({ gebied, className }: { gebied: Gebied; className?: string }) => { const I = GEBIED_ICOON[gebied]; return <span className={cn('gebiedteken', className)} style={{ ['--v' as string]: VERF[gebied][0], ['--n' as string]: VERF[gebied][1] }} aria-hidden="true"><I /></span>; };
