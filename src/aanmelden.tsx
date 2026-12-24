// Scholar is openbaar. Wie niet is aangemeld, kan alles lezen en vragen; dit zijn de plekken waar aanmelden iets toevoegt.
import { LogIn } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Sessie } from '../shared/types.ts';
import { useLocation } from './router.ts';
import { useSessie } from './sessie.ts';
import { cn, LinkKnop, Vlak } from './ui.tsx';

/** Naar het aanmelden, en daarna terug naar deze pagina. Dat gaat altijd via de omgeving zelf, niet via scholar.indentia.ai. */
export function aanmeldHref(s: Partial<Sessie>, pad: string, query?: URLSearchParams): string {
  const q = query?.toString();
  return `${s.aanmelden ?? '/'}?terug=${encodeURIComponent(`${pad}${q ? `?${q}` : ''}`)}`;
}
export function AanmeldKnop({ sessie, soort = 'stil', className }: { sessie: Partial<Sessie>; soort?: 'stil' | 'hoofd'; className?: string }) {
  const { path, query } = useLocation();
  return <LinkKnop soort={soort} className={className} href={aanmeldHref(sessie, path, query)}><LogIn aria-hidden="true" />Aanmelden</LinkKnop>;
}
/** In plaats van iets dat een account vraagt. */
export function EerstAanmelden({ titel, children, vlak = true }: { titel: string; children: ReactNode; vlak?: boolean }) {
  const s = useSessie(), Om = vlak ? Vlak : 'div';
  return <Om className={cn('flex flex-col items-start gap-3 text-[14px] leading-relaxed text-cine-fg-2')}><h2 className="text-[15px] font-semibold text-cine-fg">{titel}</h2><p className="max-w-[70ch]">{children}</p><AanmeldKnop sessie={s} /></Om>;
}
/** Waar staat wat een bezoeker maakt, en hoe lang? */
export const GastUitleg = ({ wat }: { wat: string }) => { const { bewaardagen = 30 } = useSessie(); return <>{wat} {bewaardagen} dagen nadat u er voor het laatst iets aan veranderde, en ze horen bij deze browser. Wilt u ze houden of op een ander apparaat zien, meld u dan eerst aan.</>; };
