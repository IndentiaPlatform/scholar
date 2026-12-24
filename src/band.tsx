// De band boven een pagina: een donker vlak met een eigen tekening, in beide thema's hetzelfde. Gaat de pagina over een vakgebied, dan
// draagt de band de kleur daarvan; anders is hij blauw.
import type { LucideIcon } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { CinematicTheme } from '@indentia/ui/ops/cinematic/core';
import type { Gebied } from '../shared/gebied.ts';
import { Beeld } from './omslag.tsx';
import { teken, toeval, VERF } from './patroon.ts';
import { HUIS, NACHT } from './thema/palet.ts';
import { cn } from './ui.tsx';

/** Alles hierbinnen rekent met het donkere palet, ook in het lichte thema. */
export const Nacht = ({ className, children, van, naar }: { className?: string; children: ReactNode; van?: string; naar?: string }) => <CinematicTheme palette={NACHT} scheme="dark" className={cn('thema nacht', className)} style={{ ...(van ? { ['--van' as string]: van } : {}), ...(naar ? { ['--naar' as string]: naar } : {}) }}>{children}</CinematicTheme>;

/** Losse sterren achter een donker vlak. */
const HEMEL = (() => { const r = toeval(7411); return Array.from({ length: 150 }, () => ({ x: r() * 1600, y: r() * 560, s: 0.5 + r() * r() * 1.7, o: 0.25 + r() * 0.65 })); })();
export const Hemel = () => <svg className="sterren" viewBox="0 0 1600 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">{HEMEL.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#dff1ff" opacity={s.o} />)}</svg>;

export function Band({ icoon: I, teken: beeld, patroon = 'overig', gebied, naam, titel, boven, rechts, children, onder, lang }: {
  icoon?: LucideIcon; /** In plaats van een icoon, bijvoorbeeld initialen. */ teken?: ReactNode; /** Welke tekening. De kleur blijft blauw. */ patroon?: Gebied; /** Tekening en kleur van dit vakgebied. */ gebied?: Gebied; naam?: string;
  titel: ReactNode; boven?: ReactNode; rechts?: ReactNode; children?: ReactNode; /** Een zoekveld of keuze, over de volle breedte. */ onder?: ReactNode; lang?: string;
}) {
  const verf = gebied ? VERF[gebied] : HUIS, t = useMemo(() => teken(gebied ?? patroon, naam ?? patroon, 640, 220, verf), [gebied, patroon, naam, verf]);
  return (
    <Nacht className="band" van={verf[0]} naar={verf[1]}>
      <div className="nacht-kader"><Beeld t={t} className="band-beeld" /></div>
      <header className="band-in">
        {beeld ?? (I && <span className="band-teken" aria-hidden="true"><I /></span>)}
        <div className="min-w-0 flex-1 basis-[300px]">{boven ? <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-cine-fg-2">{boven}</p> : null}
          <h1 lang={lang} className="font-disp max-w-[46ch] text-[25px] leading-[1.15] font-semibold text-balance text-cine-fg md:text-[29px]">{titel}</h1>
          {children ? <div className="mt-2 max-w-[70ch] text-[14.5px] leading-relaxed text-cine-fg-2">{children}</div> : null}</div>
        {rechts ? <div className="band-rechts flex max-w-full flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:justify-start">{rechts}</div> : null}
        {onder ? <div className="basis-full">{onder}</div> : null}
      </header>
    </Nacht>
  );
}
