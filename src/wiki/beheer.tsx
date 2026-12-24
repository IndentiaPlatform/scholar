// Aandachtspunten, bronnen en de laatste wijzigingen in de hele wiki.
import { Sparkles } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { kaal, zinnenVan, type Gezondheid, type Keuring, type Punt, type PuntSoort } from '../../shared/wiki.ts';
import { useApi } from '../api.ts';
import { Haal, Uit, useMelding, useTitel } from '../delen.tsx';
import { plekHref, werkHref } from '../router.ts';
import { Btn, Kop, Leeg, LinkKnop, Vlak } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { aantal, Regel, tabHref, tijdstip, useWiki, Vergelijk, wikiHref, zinHref } from './delen.tsx';

const GROEP: [PuntSoort, string, string][] = [
  ['open', 'De bronnen verschillen', 'Beide kanten staan bij het artikel. Scholar kiest er geen.'],
  ['deels', 'Het citaat dekt de zin deels', 'Herschrijf de zin zo dat alles erin ook in het citaat staat, of zoek een citaat erbij.'],
  ['nieuwer', 'Er is een nieuwere uitgave', 'Kijk of de nieuwe uitgave nog hetzelfde zegt.'],
  ['verlopen', 'De voorspelling is ingehaald', 'Het jaar is voorbij. Zoek op of het uitkwam.'],
  ['een-bron', 'Eén onafhankelijke bron', 'Rapporten uit dezelfde reeks of hetzelfde model tellen samen als één.'],
  ['gemist', 'Staat wel in de rapporten, niet in de wiki', 'Uitspraken over dit onderwerp uit rapporten die het artikel al aanhaalt.'],
  ['los', 'Zonder verband', 'Deze artikelen hangen nog nergens aan vast.'],
  ['gewenst', 'Nog niet geschreven', 'Een artikel verwijst ernaar.'],
  ['begrip', 'Genoeg gelezen voor een artikel', 'Begrippen waar minstens drie volledig gelezen rapporten over gaan.'],
];
export function GezondheidDeel() {
  const { w } = useWiki(), staat = useApi<Gezondheid>('/wiki/gezondheid'), { opnieuw } = staat;
  useTitel('Aandachtspunten · Wiki');
  useEffect(() => { opnieuw(); }, [w, opnieuw]);
  return <Haal staat={staat} wat="Nakijken">{g => {
    const er = GROEP.map(([s, kop, uitleg]) => ({ s, kop, uitleg, l: g.punten.filter(p => p.soort === s) })).filter(x => x.l.length);
    return (
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-cine-line bg-cine-line md:grid-cols-4">{([[g.zinnen, 'zinnen'], [g.citaten, 'citaten'], [g.bronnen, 'publicaties'], [g.onafhankelijk, 'onafhankelijke bronnen']] as const).map(([n, t]) => <div key={t} className="flex flex-col-reverse bg-cine-surface px-4 py-3"><dt className="text-[13px] text-cine-fg-3">{t}</dt><dd className="font-disp text-[25px] leading-tight font-semibold tabular-nums">{n}</dd></div>)}</dl>
        <p className="max-w-[80ch] text-[14px] text-cine-fg-3">Deze lijst volgt uit tellen en vergelijken; er komt geen taalmodel aan te pas. Een punt is een vraag aan u, geen fout.</p>
        <div className="gap-4 lg:columns-2 [&>section]:mb-4 [&>section]:break-inside-avoid">{er.map(({ s, kop, uitleg, l }) => <Vlak key={s}><Kop onder={uitleg} rechts={<span className="text-[13px] text-cine-fg-3 tabular-nums">{l.length}</span>}>{kop}</Kop><ul className="flex flex-col">{l.map((p, i) => <li key={i} className="border-t border-cine-line py-3 first:border-t-0 first:pt-0 last:pb-0"><PuntRegel p={p} /></li>)}</ul></Vlak>)}<Keurmeting k={g.keuring} /></div>
      </div>
    );
  }}</Haal>;
}
function PuntRegel({ p }: { p: Punt }) {
  const { w, lezer } = useWiki(), v = p.citaat && w.werken[p.citaat.werk];
  const knop = (naar: string, t: ReactNode) => <LinkKnop className="h-8 text-[13px]" href={naar}>{t}</LinkKnop>;
  return (
    <div className="flex flex-col items-start gap-1.5 text-[14px] leading-snug">
      {p.citaat ? <><p className="text-[13px] text-cine-fg-3">{p.titel}</p><VertaalGroep><blockquote className="papier w-full text-[14px]"><T t={p.citaat.tekst} taal={p.citaat.taal} /></blockquote><p className="text-[13px] text-cine-fg-3"><a href={werkHref(p.citaat.werk)}>{p.citaat.bron}</a>, {v?.vrij ? <a href={plekHref(v, p.citaat.pagina, p.citaat.tekst)}>pagina {p.citaat.pagina}</a> : v?.pdf ? <Uit naar={plekHref(v, p.citaat.pagina)}>pagina {p.citaat.pagina}</Uit> : `pagina ${p.citaat.pagina}`} <VertaalKnop klein wat="Citaat" /></p></VertaalGroep>{!lezer && knop(`${zinHref(p.artikel!)}&nieuw=${p.citaat.uitspraak}`, 'Schrijf hier een zin bij')}</>
        : <><p className="font-medium text-cine-fg">{p.titel}</p>{p.uitleg && <p className="text-[13px] leading-normal text-cine-fg-3">{p.uitleg}</p>}
          <div className="mt-0.5 flex flex-wrap gap-2">{p.artikel && knop(zinHref(p.artikel, p.zin), p.zin ? 'Ga naar de zin' : 'Open het artikel')}{p.werk && knop(werkHref(p.werk), 'Bekijk de nieuwe uitgave')}{p.soort === 'gewenst' && !lezer && knop(wikiHref('nieuw', { titel: p.titel }), 'Schrijf dit artikel')}{p.maak && !lezer && w.maken && knop(wikiHref('maken', { onderwerp: p.maak.onderwerp, werken: p.maak.werken.join(',') }), <><Sparkles aria-hidden="true" />Maak dit artikel</>)}</div></>}
    </div>
  );
}
/** Zonder deze telling weten we niet hoe goed de keurder is. */
function Keurmeting({ k }: { k: Keuring }) {
  const NAAM: Record<string, string> = { steunt: 'Dekt de zin', deels: 'Dekt de zin deels', niet: 'Dekt de zin niet' }, rijen = Object.entries(NAAM).filter(([s]) => k[s]), n = rijen.reduce((t, [s]) => t + k[s].goed + k[s].af, 0);
  if (!n) return null;
  return (
    <Vlak><Kop onder="Zo kunt u zien hoeveel het oordeel van het taalmodel waard is.">Zijn mens en keurder het eens?</Kop>
      <table className="w-full text-[14px] tabular-nums"><thead><tr className="text-left text-[13px] text-cine-fg-3"><th className="py-1.5 font-normal">De keurder zei</th><th className="py-1.5 text-right font-normal">Goedgekeurd</th><th className="py-1.5 text-right font-normal">Afgewezen</th></tr></thead><tbody>{rijen.map(([s, naam]) => <tr key={s} className="border-t border-cine-line"><th scope="row" className="py-2 text-left font-medium">{naam}</th><td className="py-2 text-right">{k[s].goed}</td><td className="py-2 text-right">{k[s].af}</td></tr>)}</tbody></table>
      {n < 50 && <p className="mt-3 text-[13px] text-cine-fg-3">{aantal(n, 'besluit', 'besluiten')} is te weinig voor een percentage.</p>}</Vlak>
  );
}

export function BronnenDeel() {
  const { w, lezer, doe, bezig } = useWiki(), [open, zet] = useState<string | null>(null), meld = useMelding();
  useTitel('Bronnen · Wiki');
  useEffect(() => { if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); }, []);
  const alle = w.paginas.flatMap(a => zinnenVan(a).map(z => ({ a, z })));
  const l = Object.values(w.werken).map(v => ({ v, zinnen: alle.filter(x => x.z.claims.some(c => w.claims[c]?.werk === v.id)).map(x => ({ ...x, rest: x.z.claims.filter(c => w.claims[c]?.werk !== v.id).length })) })).sort((x, y) => y.zinnen.length - x.zinnen.length || y.v.jaar - x.v.jaar);
  if (!l.length) return <Leeg><p>Er zijn nog geen publicaties in de wiki gebruikt.</p></Leeg>;
  return (
    <Vlak className="max-w-[900px] py-1!"><ul>{l.map(({ v, zinnen }) => {
      const leeg = zinnen.filter(x => !x.rest).length, aan = open === v.id;
      return (
        <li key={v.id} id={`bron-${v.id}`} className="border-t border-cine-line py-4 first:border-t-0">
          <h3 className="text-[15.5px] leading-snug font-medium"><a href={werkHref(v.id)}>{v.titel}</a></h3><p className="mt-0.5 text-[13px] text-cine-fg-3">{v.instituut}, {v.jaar}. {zinnen.length ? `Draagt ${aantal(zinnen.length, 'zin', 'zinnen')}` : 'Draagt nu geen zin'}. <Uit naar={v.url}>Vindplaats</Uit></p>
          {zinnen.length > 0 && <button type="button" className="tekstknop mt-1" aria-expanded={aan} onClick={() => zet(aan ? null : v.id)}>{aan ? 'Verberg de gevolgen' : 'Wat gebeurt er als deze bron vervalt?'}</button>}
          {aan && <div className="mt-2.5 flex flex-col gap-3 rounded-[10px] border border-cine-line bg-cine-bg p-4"><Regel toon={leeg ? 'let' : 'goed'} kop={leeg ? `${aantal(leeg, 'zin verliest', 'zinnen verliezen')} het enige bewijs` : 'Elke zin houdt ander bewijs over'} />
            <ul className="lijst">{zinnen.map(x => <li key={x.z.id}><a href={zinHref(x.a.id, x.z.id)}>{kaal(x.z.tekst)}</a> <span className="text-cine-fg-3">{x.a.titel}{x.rest ? `, houdt ${aantal(x.rest, 'ander citaat', 'andere citaten')} over` : ''}</span></li>)}</ul>
            {!lezer && <div><Btn disabled={bezig} onClick={() => void doe(`/bronnen/${encodeURIComponent(v.id)}/vervalt`, {}, () => { zet(null); meld('Voorgesteld. Een beoordelaar beslist per zin.'); })}>Laat deze bron vervallen</Btn><p className="mt-2 text-[13px] text-cine-fg-3">Dit maakt een voorstel. Er verandert pas iets als een beoordelaar het goedkeurt.</p></div>}</div>}
        </li>
      );
    })}</ul></Vlak>
  );
}

export function WijzigingenDeel() {
  const { w, lezer, doe, bezig } = useWiki(), meld = useMelding();
  useTitel('Wijzigingen · Wiki');
  if (!w.log.length) return <Leeg><p>Er is nog niets besloten.</p></Leeg>;
  return (
    <Vlak className="max-w-[900px] py-1!"><ol>{w.log.map((l, i) => {
      const goed = l.besluit === 'goed';
      return (
        <li key={i} className="flex flex-col items-start gap-1.5 border-t border-cine-line py-4 first:border-t-0">
          <p className="text-[15px] font-medium">{l.aantal > 1 ? `${l.aantal} onderdelen ${goed ? 'goedgekeurd' : 'afgewezen'}` : goed ? (l.naar ? 'Tekst goedgekeurd' : 'Zin weggehaald') : 'Voorstel afgewezen'} in {l.pagina && w.paginas.some(p => p.id === l.pagina) ? <a href={tabHref(l.pagina, 'geschiedenis')}>{l.waar}</a> : l.waar}</p>
          {l.aantal > 1 ? null : l.van !== null ? <Vergelijk oud={l.van} nieuw={l.naar ?? ''} klein namen={goed ? ['Was', 'Werd'] : ['Bleef', 'Voorstel']} /> : <p className="text-[14px] text-cine-fg-2">{kaal(l.naar)}</p>}
          <p className="text-[13px] text-cine-fg-3">{tijdstip(l.op)}, {l.door}{l.reden && `. Reden: ${l.reden}`}</p>
          {l.terug && !lezer && <button type="button" className="tekstknop" disabled={bezig} onClick={() => void doe('/terug', l.terug, () => meld('Voorgesteld. Terugdraaien vraagt ook een goedkeuring.'))}>Stel voor dit terug te draaien</button>}
        </li>
      );
    })}</ol></Vlak>
  );
}
