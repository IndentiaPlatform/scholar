// De secties van een document, naast de tekst. De lijst rolt mee tijdens het lezen; een klik springt naar de sectie.
import { useEffect, useRef } from 'react';
import type { Sectie } from '../shared/opbouw.ts';
import { cn } from './ui.tsx';

export function Secties({ lijst, nu, ga, deel = 'p.' }: { lijst: readonly Sectie[]; /** De hoeveelste sectie in beeld is. */ nu: number; ga: (n: number) => void; deel?: string }) {
  const vak = useRef<HTMLElement>(null);
  // De lijst rolt mee met het document, zonder de pagina zelf te verschuiven.
  useEffect(() => {
    const v = vak.current, el = v?.querySelector<HTMLElement>('[aria-current]');
    if (!v || !el) return;
    const e = el.getBoundingClientRect(), r = v.getBoundingClientRect();
    if (e.top < r.top + 8 || e.bottom > r.bottom - 8) v.scrollTop += e.top - r.top - r.height / 3;
  }, [nu]);
  return (
    <section aria-label="Secties" className="leesvlak">
      <h2 className="leesbalk text-[14px]! font-semibold">Secties <span className="font-normal text-cine-fg-3 tabular-nums">{lijst.length}</span></h2>
      <nav ref={vak} aria-label="Secties van het document" className="min-h-0 flex-1 overflow-auto p-2 [scrollbar-width:thin]"><ul className="m-0 flex list-none flex-col gap-px p-0">{lijst.map((s, n) => (
        <li key={s.i}><button type="button" aria-current={n === nu ? 'location' : undefined} onClick={() => ga(n)} style={{ paddingLeft: 8 + (Math.min(s.diep, 4) - 1) * 14 }}
          className={cn('flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-[8px] py-1.5 pr-2 text-left text-[13.5px] leading-snug outline-none hover:bg-cine-accent/8 focus-visible:ring-2 focus-visible:ring-cine-accent aria-[current]:bg-cine-accent/14 aria-[current]:text-cine-fg', s.n === 1 ? 'font-medium text-cine-fg' : 'text-cine-fg-2')}>
          <span className="min-w-0 break-words">{s.t}</span><span className="flex-none text-[12.5px] font-normal text-cine-fg-3 tabular-nums">{deel} {s.p}</span></button></li>))}</ul></nav>
    </section>
  );
}
/** Dezelfde lijst als keuzelijst, voor een smal scherm. */
export const SectieKeuze = ({ lijst, nu, ga, deel = 'p.', className }: { lijst: readonly Sectie[]; nu: number; ga: (n: number) => void; deel?: string; className?: string }) => (
  <select aria-label="Ga naar een sectie" value={nu} onChange={e => ga(Number(e.target.value))} className={cn('h-8 min-w-0 flex-1 basis-[150px] cursor-pointer max-sm:basis-[90px] rounded-[8px] border border-cine-line-strong bg-cine-surface px-2 text-[13px] text-cine-fg outline-none focus-visible:ring-2 focus-visible:ring-cine-accent', className)}>{nu < 0 && <option value={-1}>Secties</option>}{lijst.map((s, n) => <option key={s.i} value={n}>{' '.repeat((s.diep - 1) * 3)}{s.t.slice(0, 90)} · {deel} {s.p}</option>)}</select>
);
