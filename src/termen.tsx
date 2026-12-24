// Een begrip uit een rapport tonen: wat het betekent, wie dat zegt, en waar het staat.
import { BookOpenText, CircleDashed, Quote, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TermKort, WerkKort } from '../shared/types.ts';
import { getal } from './delen.tsx';
import { termHref } from './router.ts';
import { TERM } from '../shared/duiding.ts';
import { Duidlabel } from './duid.tsx';
import { cn, Label } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

export interface TermCijfers { lexicon: string; model: string; rapporten: number; termen: number; kern: number; letterlijk: number; meer: number; afkortingen: number; gekoppeld: number; vervallen: number; ruis: number; velden: number; veldenLetterlijk: number; gelijk: number; vollediger: number; anders: number; alleenDocument: number }

const SOORT = {
  letterlijk: { naam: 'Het rapport zelf', icoon: <Quote aria-hidden="true" />, toon: 'goed' },
  model: { naam: 'Taalmodel', icoon: <Sparkles aria-hidden="true" />, toon: 'leeg' },
  zin: { naam: 'Zin uit het rapport', icoon: <BookOpenText aria-hidden="true" />, toon: 'stil' },
  genoemd: { naam: 'Alleen genoemd', icoon: <CircleDashed aria-hidden="true" />, toon: 'leeg' },
} as const;
export const UitlegLabel = ({ soort, className }: { soort: TermKort['soort']; className?: string }) => <Duidlabel d={TERM[soort]} toon={SOORT[soort].toon} className={className}>{SOORT[soort].icoon}{SOORT[soort].naam}</Duidlabel>;

/** De tekst met het begrip erin gemarkeerd. */
export function MetTerm({ tekst, vormen }: { tekst: string; vormen: (string | undefined)[] }): ReactNode {
  const l = [...new Set(vormen.flatMap(v => (v && v.length > 1 ? [v] : [])))].sort((a, b) => b.length - a.length).map(v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
  if (!l.length) return tekst;
  return tekst.split(new RegExp(`(?<![\\p{L}\\d])(${l.join('|')})(?![\\p{L}\\d])`, 'giu')).map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s));
}

/** Eén regel in een woordenlijst: links het woord, midden de betekenis, rechts de bron. */
export function TermRij({ t, werk, bron = true, extra, naar = termHref(t.id) }: { t: TermKort; werk?: WerkKort; bron?: boolean; extra?: ReactNode; naar?: string }) {
  const vormen = [t.nl, t.en, t.afkorting];
  return (
    <VertaalGroep><li className={cn('grid gap-x-6 gap-y-2 border-t border-cine-line px-4 py-3.5 first:border-0 md:px-5', bron ? 'lg:grid-cols-[minmax(180px,260px)_minmax(0,1fr)_170px]' : 'lg:grid-cols-[minmax(180px,260px)_minmax(0,1fr)]')}>
      <div className="min-w-0"><a href={naar} className="text-[15.5px] leading-snug font-semibold text-cine-fg hover:text-cine-accent">{t.nl}</a>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-cine-fg-3">{t.afkorting && <Label className="font-mono">{t.afkorting}</Label>}{t.zonderNl ? <span>Engels begrip</span> : t.en && t.en.toLowerCase() !== t.nl.toLowerCase() ? <span lang="en">{t.en}</span> : null}</p></div>
      <div className="min-w-0">{t.soort !== 'genoemd' && <p className={cn('max-w-[76ch] text-[14.5px] leading-relaxed text-cine-fg-2', t.soort === 'letterlijk' && 'text-cine-fg')}>{t.soort === 'model' ? <T t={t.uitleg} taal={werk?.taal} /> : <T t={t.uitleg} taal={werk?.taal} toon={<>“<MetTerm tekst={t.uitleg} vormen={vormen} />”</>} maak={x => <MetTerm tekst={x} vormen={vormen} />} />}</p>}<p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1"><UitlegLabel soort={t.soort} />{extra}<VertaalKnop wat={t.nl} /></p></div>
      {bron && <p className="text-[13px] leading-normal text-cine-fg-3">{werk && <>{werk.instituut} {werk.jaar}, p. {t.pagina}<br /></>}{t.rapporten > 1 ? <strong className="font-medium text-cine-fg-2">in {t.rapporten} rapporten</strong> : `${getal(t.aantal)} keer genoemd`}</p>}
    </li></VertaalGroep>
  );
}
