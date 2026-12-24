// Het vak naast de zoekresultaten: de metadata, de samenvatting en waar u verder kunt, zonder de lijst te verlaten.
import { AppWindow, BookOpenText, Braces, ExternalLink, MessagesSquare, Sparkles, Waypoints, X } from 'lucide-react';
import { Omslag } from './omslag.tsx';
import type { Samenvatting, Uitspraak, Veld, Werk, WerkKort } from '../shared/types.ts';
import { useApi } from './api.ts';
import { Auteurs, Begrippen, BewaarKnop, bijPagina, CiteerKnop, Haal, SOORT, Uit, WerkKlein } from './delen.tsx';
import { MetadataBeeld, TekenUitleg, UitgeverRegel } from './metadata-beeld.tsx';
import { doclangHref, documentHref, href, werkHref } from './router.ts';
import { LinkKnop } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

interface Antwoord { werk: Werk; kort: WerkKort; uitspraken: Uitspraak[]; begrippen: { id: string; nl: string }[]; verwant: WerkKort[]; uitgelezen: { velden: Veld[]; termen: number; bron?: 'pagina' } | null; samengevat: Samenvatting | null }
/** Docling en Lexicon lezen de publicaties na elkaar; een scan zonder tekst komt het laatst. */
export const GEEN = 'Lexicon heeft deze publicatie nog niet gelezen. Van een scan is eerst de tekst nodig.';
export const werkDeel = (id: string, deel?: string) => href('/werk', { id, deel });
export function Voorproef({ id, sluit }: { id: string; sluit?: () => void }) {
  const s = useApi<Antwoord>(`/werken/${encodeURIComponent(id)}`);
  return <aside aria-label="Gekozen publicatie" className="voorproef"><Haal staat={s} wat="Publicatie laden">{d => <Inhoud key={d.werk.id} d={d} sluit={sluit} />}</Haal></aside>;
}
function Inhoud({ d: { werk: w, kort, uitgelezen: u, begrippen, verwant }, sluit }: { d: Antwoord; sluit?: () => void }) {
  return (
    <VertaalGroep><div className="flex flex-col gap-3.5">
      <div className="flex items-start gap-4"><Omslag w={kort} className="w-[96px]" /><div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-start justify-between gap-3"><p className="text-[13px] text-cine-fg-3">{SOORT[w.soort]}{w.nummer ? ` · ${w.nummer}` : ''} · {w.jaar}</p><span className="flex items-center gap-2"><VertaalKnop wat="Publicatie" />{sluit && <button type="button" className="icoonknop" aria-label="Voorbeeld sluiten" onClick={sluit}><X aria-hidden="true" /></button>}</span></div>
      <h2 className="text-[18px]! leading-snug"><a href={werkHref(w.id)}><T t={w.titel} taal={w.taal} /></a></h2>
      <UitgeverRegel werk={kort} /><p className="text-[13.5px] text-cine-fg-2"><Auteurs namen={kort.auteurs} rapport={kort.auteursRapport} max={12} /></p></div></div>
      <div className="flex flex-wrap items-center gap-2">
        {kort.vrij ? <LinkKnop soort="hoofd" href={documentHref(w.id)}><BookOpenText aria-hidden="true" />Lees hier</LinkKnop> : <LinkKnop soort={kort.pdf ? 'hoofd' : undefined} href={kort.pdf ?? w.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />{kort.pdf ? 'PDF' : 'Pagina'} bij {w.instituut}</LinkKnop>}
        {kort.document && <LinkKnop href={documentHref(w.id, { vorm: 'assistent' })}><MessagesSquare aria-hidden="true" />Vraag</LinkKnop>}
        {kort.doclang && <LinkKnop href={doclangHref(w.id)}><AppWindow aria-hidden="true" />DocLang</LinkKnop>}
        <LinkKnop href={werkDeel(w.id, 'samenhang')}><Waypoints aria-hidden="true" />Samenhang</LinkKnop><LinkKnop href={werkDeel(w.id, 'rdf')}><Braces aria-hidden="true" />RDF</LinkKnop>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1"><BewaarKnop werk={kort} /><CiteerKnop werk={kort} /></p>
      {u?.velden.length ? <section className="rounded-[12px] border border-cine-line bg-cine-bg p-3.5"><MetadataBeeld velden={u.velden} taal={w.taal} uitgever={kort.uitgever} instituut={w.instituut} auteurs={kort.auteurs} link={u.bron ? undefined : bijPagina(kort)} kop={<LexiconKop pagina={u.bron === 'pagina'} />} /><div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1"><TekenUitleg /><a className="tekstknop" href={werkDeel(w.id, 'metadata')}>Met vindplaatsen</a></div></section>
        : <p className="melding">{u ? 'Lexicon vond in deze publicatie geen metadata.' : GEEN}</p>}
      {w.samenvatting && <section><h3 className="mb-1">Samenvatting</h3><p className="text-[14.5px] leading-[1.65] text-cine-fg-2"><T t={w.samenvatting} taal={w.taal} /></p></section>}
      {begrippen.length > 0 && <section><h3 className="mb-1.5">Onderwerpen</h3><Begrippen lijst={begrippen} /></section>}
      {verwant.length > 0 && <section><h3 className="mb-1">Verwant</h3><ul className="compact">{verwant.slice(0, 5).map(v => <WerkKlein key={v.id} w={v} />)}</ul></section>}
      <p className="text-[13px]"><Uit naar={w.url}>Pagina bij {w.instituut}</Uit></p>
    </div></VertaalGroep>
  );
}
export const LexiconKop = ({ pagina }: { pagina?: boolean }) => <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-cine-fg" title={pagina ? 'Van deze publicatie is geen PDF vrij beschikbaar. Lexicon las de tekst op de pagina van het instituut.' : undefined}><Sparkles className="size-3.5 text-cine-accent" aria-hidden="true" />{pagina ? 'Van de pagina van het instituut gelezen door Lexicon' : 'Uit de publicatie gelezen door Lexicon'}</p>;
