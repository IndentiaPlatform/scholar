// Een auteur als rondje met initialen. De kleur volgt uit de naam, zodat iemand overal dezelfde heeft.
import { hash } from './patroon.ts';
import { cn } from './ui.tsx';

export const initialen = (n: string) => { const [a, v = ''] = n.split(','); return `${v.trim()[0] ?? ''}${a.trim()[0] ?? ''}`.toUpperCase() || '?'; };
const INKT = ['#46617f', '#5a5690', '#3d6e78', '#7a5470', '#4c6b57', '#7a5d3f'] as const;
export const auteurKleur = (n: string) => INKT[hash(n) % INKT.length];
export const Auteurteken = ({ naam, className }: { naam: string; className?: string }) => <span className={cn('auteurteken', className)} style={{ background: auteurKleur(naam) }} aria-hidden="true">{initialen(naam)}</span>;
