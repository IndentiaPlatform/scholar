// Hoe iemand een publicatie leest: doorlopend, in de DocLang Viewer, als Markdown, of als PDF bij het instituut. Staat op beide leespagina's op dezelfde plek.
import { ExternalLink } from 'lucide-react';
import type { WerkKort } from '../shared/types.ts';
import { doclangHref, documentHref } from './router.ts';
import { cn } from './ui.tsx';

export type Leeswijze = 'lezen' | 'doclang' | 'md';
/** Het adres van de PDF bij de bron, op deze bladzijde. */
export const pdfHref = (pdf: string, p = 1) => (p > 1 ? `${pdf}#page=${p}` : pdf);
const vak = 'inline-flex h-[30px] items-center gap-1.5 rounded-[7px] px-3 text-[13px] whitespace-nowrap text-cine-fg-3 no-underline outline-none hover:text-cine-fg focus-visible:ring-2 focus-visible:ring-cine-accent max-sm:px-2.5';
export function LeesKeuze({ w, nu, pagina }: { w: WerkKort; nu: Leeswijze; /** Waar de lezer is; de andere weergave begint daar. */ pagina: number }) {
  const keuzes = [['lezen', 'Lezen', documentHref(w.id, { p: pagina })], ...(w.doclang ? [['doclang', 'DocLang Viewer', doclangHref(w.id, pagina)]] : []), ['md', 'Markdown', documentHref(w.id, { p: pagina, als: 'md' })]] as const;
  return (
    <nav aria-label="Lees als" className="inline-flex max-w-full flex-wrap gap-0.5 rounded-[9px] border border-cine-line bg-cine-bg p-0.5">
      {keuzes.map(([k, naam, naar]) => <a key={k} href={naar} aria-current={k === nu ? 'page' : undefined} className={cn(vak, k === nu && 'bg-cine-surface-3 font-medium text-cine-fg')}>{naam}</a>)}
      {w.pdf && <a href={pdfHref(w.pdf, pagina)} target="_blank" rel="noreferrer" className={vak} title={`Het origineel, op de site van ${w.instituut}. Opent in een nieuw tabblad${pagina > 1 ? `, op bladzijde ${pagina}` : ''}.`}>PDF<span className="max-sm:sr-only">bij {w.instituut}</span><ExternalLink size={13} aria-hidden="true" /></a>}
    </nav>
  );
}
