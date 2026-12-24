// Kleine bouwstenen in de vormtaal van de ontwerpstudie (poc-ui-clones/indentia-dss), op de primitieven van @indentia/ui.
import type { ComponentProps, ReactNode } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Button } from '@indentia/ui/primitives/button';

export const cn = (...k: ClassValue[]) => twMerge(clsx(k));
type Soort = 'hoofd' | 'stil' | 'kaal';
const knop = (soort: Soort, className?: string) => cn('h-9 cursor-pointer gap-2 rounded-[8px] px-3.5 text-[13.5px] font-medium shadow-none', soort === 'stil' && 'border-cine-line-strong bg-transparent text-cine-fg hover:bg-cine-surface-3 dark:border-cine-line-strong dark:bg-transparent dark:hover:bg-cine-surface-3', soort === 'kaal' && 'text-cine-fg-2 hover:bg-cine-surface-3 hover:text-cine-fg dark:hover:bg-cine-surface-3', className);
const variant = { hoofd: 'default', stil: 'outline', kaal: 'ghost' } as const;
export const Btn = ({ soort = 'stil', className, ...p }: ComponentProps<typeof Button> & { soort?: Soort }) => <Button type="button" size="sm" variant={variant[soort]} {...p} className={knop(soort, className)} />;
/** Een link die eruitziet als een knop. */
export const LinkKnop = ({ soort = 'stil', className, children, ...p }: ComponentProps<'a'> & { soort?: Soort }) => <Button asChild size="sm" variant={variant[soort]} className={knop(soort, className)}><a {...p}>{children}</a></Button>;

export const Vlak = ({ className, toon, ...p }: ComponentProps<'section'> & { toon?: 'amber' | 'keus' | 'goed' | 'leeg' }) => (
  <section {...p} className={cn('min-w-0 rounded-[12px] border border-cine-line bg-cine-surface p-4 md:p-5', toon === 'amber' && 'border-cine-warning/45 bg-(--amber-vlak)', toon === 'keus' && 'border-cine-accent', toon === 'goed' && 'border-cine-positive/40', toon === 'leeg' && 'border-dashed border-cine-line-strong bg-transparent', className)} />
);
/** Kop van een vlak of een sectie. */
export const Kop = ({ children, onder, rechts, id, groot }: { children: ReactNode; onder?: ReactNode; rechts?: ReactNode; id?: string; /** Boven een hele sectie, los van een vlak. */ groot?: boolean }) => (
  <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
    <div className={cn('min-w-0 flex-1', rechts ? 'basis-[230px]' : undefined)}><h2 id={id} className={groot ? 'font-disp text-[22px]! leading-tight! font-semibold text-cine-fg' : 'text-[15px] leading-snug font-semibold text-cine-fg'}>{children}</h2>{onder ? <div className="mt-0.5 max-w-[78ch] text-[13px] leading-normal text-cine-fg-3">{onder}</div> : null}</div>
    {rechts ? <div className="flex max-w-full flex-wrap items-center gap-2">{rechts}</div> : null}
  </div>
);
export const PaginaKop = ({ titel, children, rechts, boven, lang }: { titel: ReactNode; children?: ReactNode; rechts?: ReactNode; boven?: ReactNode; lang?: string }) => (
  <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
    <div className="min-w-0 flex-1 basis-[320px]">{boven ? <p className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-cine-fg-3">{boven}</p> : null}
      <h1 lang={lang} className="font-disp max-w-[56ch] text-[24px] leading-[1.18] font-semibold text-balance text-cine-fg md:text-[27px]">{titel}</h1>
      {children ? <div className="mt-2 max-w-[74ch] text-[15px] leading-relaxed text-cine-fg-2">{children}</div> : null}</div>
    {rechts ? <div className="flex max-w-full flex-wrap items-center gap-2">{rechts}</div> : null}
  </header>
);
export type Toon = 'stil' | 'amber' | 'goed' | 'nee' | 'keus' | 'leeg';
/** Hoe een label eruitziet. Zegt het iets over bewijs, zekerheid of herkomst, gebruik dan `Duidlabel` uit duid.tsx: dat legt zichzelf uit. */
export const labelStijl = (toon: Toon = 'stil', className?: string) => cn('inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium whitespace-nowrap [&_svg]:size-3.5', { stil: 'bg-cine-surface-3 text-cine-fg-2', amber: 'bg-cine-warning/15 text-cine-warning', goed: 'bg-cine-positive/14 text-cine-positive', nee: 'bg-cine-negative/14 text-cine-negative', keus: 'bg-cine-accent/16 text-cine-accent', leeg: 'border border-dashed border-cine-line-strong text-cine-fg-3' }[toon], className);
export const Label = ({ toon, children, className, ...p }: ComponentProps<'span'> & { toon?: Toon }) => <span {...p} className={labelStijl(toon, className)}>{children}</span>;
/** Keuze uit een paar mogelijkheden, naast elkaar. */
export function Keuze<T extends string>({ waarde, kies, opties, label, className }: { waarde: T; kies: (v: T) => void; opties: readonly (readonly [T, ReactNode])[]; label: string; className?: string }) {
  return <div role="group" aria-label={label} className={cn('inline-flex w-fit max-w-full flex-wrap gap-0.5 rounded-[9px] border border-cine-line bg-cine-bg p-0.5', className)}>{opties.map(([k, t]) => <button key={k} type="button" aria-pressed={k === waarde} onClick={() => kies(k)} className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13px] text-cine-fg-3 outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent [&_svg]:size-3.5', k === waarde && 'bg-cine-surface-3 font-medium text-cine-fg')}>{t}</button>)}</div>;
}
/** Tabbladen die een eigen adres hebben. */
export const Tabs = ({ items, label }: { items: { naam: ReactNode; href: string; nu: boolean; aantal?: ReactNode }[]; label: string }) => (
  <nav aria-label={label} className="flex gap-1 overflow-x-auto border-b border-cine-line [scrollbar-width:none]">{items.map(t => <a key={t.href} href={t.href} aria-current={t.nu ? 'page' : undefined} className={cn('-mb-px flex h-10 items-center gap-2 border-b-2 border-transparent px-3 text-[14px] font-medium whitespace-nowrap text-cine-fg-3 outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent focus-visible:ring-inset', t.nu && 'border-cine-accent text-cine-fg')}>{t.naam}{t.aantal !== undefined ? <span className="text-[12.5px] font-normal text-cine-fg-3 tabular-nums">{t.aantal}</span> : null}</a>)}</nav>
);
export const Leeg = ({ children, icoon, className }: { children: ReactNode; /** Voor een lege pagina of een leeg vlak dat even aandacht mag hebben. */ icoon?: ReactNode; className?: string }) => <div className={cn('flex flex-col gap-3 rounded-[12px] border border-dashed border-cine-line-strong p-5 text-[14px] text-cine-fg-2', icoon ? 'leeg-groot items-center py-9 text-center' : 'items-start', className)}>{icoon && <span className="leeg-teken" aria-hidden="true">{icoon}</span>}{children}</div>;
export const Veldnaam = ({ children }: { children: ReactNode }) => <span className="text-[12.5px] text-cine-fg-3">{children}</span>;
export const invoer = 'h-9 w-full rounded-[8px] border border-cine-line-strong bg-cine-surface px-3 text-[14px] text-cine-fg outline-none placeholder:text-cine-fg-3 focus-visible:border-cine-accent focus-visible:ring-2 focus-visible:ring-cine-accent/30';
export const Kies = ({ label, className, children, ...p }: ComponentProps<'select'> & { label: ReactNode }) => <label className="flex items-center gap-2 text-[13px] text-cine-fg-3">{label}<select {...p} className={cn('h-9 cursor-pointer rounded-[8px] border border-cine-line-strong bg-cine-surface px-2.5 text-[13.5px] text-cine-fg outline-none focus-visible:ring-2 focus-visible:ring-cine-accent', className)}>{children}</select></label>;
