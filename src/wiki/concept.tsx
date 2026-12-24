// Een wiki-artikel dat de assistent schreef, met de citaten erbij. Voorleggen doet de gebruiker; de wiki-motor bepaalt of dat mag.
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { Resultaat } from '../../shared/gesprek.ts';
import { kaal } from '../../shared/wiki.ts';
import { api } from '../api.ts';
import { useMelding } from '../delen.tsx';
import { werkHref } from '../router.ts';
import { useSessie } from '../sessie.ts';
import { Btn } from '../ui.tsx';
import { T, VertaalGroep, VertaalKnop } from '../vertaal.tsx';
import { aantal, wikiHref } from './delen.tsx';

export function WikiConceptBlok({ r, id }: { r: Extract<Resultaat, { soort: 'wiki' }>; id: string }) {
  const c = r.concept, [voorstel, zet] = useState(r.overgenomen), [bezig, zetB] = useState(false), { gast } = useSessie(), [afgevallen, zetA] = useState<{ tekst: string; reden: string }[]>([]), meld = useMelding();
  const nr = new Map(Object.keys(c.citaten).map((u, i) => [u, i + 1])), n = c.secties.reduce((t, s) => t + s.zinnen.length, 0);
  const legVoor = () => {
    zetB(true); meld('De keurder leest elke zin naast zijn citaat.');
    api<{ voorstel: string; afgevallen: { tekst: string; reden: string }[] }>(`/gesprekken/${id}/resultaten/${r.id}/overnemen`, { body: {} }).then(x => { zet(x.voorstel); zetA(x.afgevallen); meld('Voorgelegd. Een beoordelaar beslist wat op de pagina komt.'); }, e => { meld((e as Error).message); zetB(false); });
  };
  return (
    <>
      <div className="flex flex-col gap-4">
        <p className="text-[15.5px] leading-relaxed text-cine-fg-2">{c.artikel ? 'Aanvulling op het artikel dat er al staat.' : c.beschrijving}</p>
        {c.secties.map((s, i) => <section key={i}><h4 className="font-disp mb-1.5 text-[17px] font-semibold text-cine-fg">{s.kop}</h4><p className="max-w-[70ch] text-[15.5px] leading-[1.7]">{s.zinnen.map((z, j) => <span key={j}>{kaal(z.tekst)} <span className="text-[12.5px] text-cine-fg-3">[{z.uitspraken.map(u => nr.get(u)).join(', ')}]</span> </span>)}</p></section>)}
        <details><summary>{aantal(nr.size, 'citaat', 'citaten')} onder {aantal(n, 'zin', 'zinnen')}</summary>
          <ol className="mt-3 flex flex-col gap-3">{Object.entries(c.citaten).map(([u, x]) => <VertaalGroep key={u}><li className="flex gap-2.5 text-[14px] leading-normal"><span className="text-cine-fg-3">{nr.get(u)}</span><span className="min-w-0"><T t={x.citaat} taal={x.taal} /> <a className="text-[13px]" href={`${werkHref(x.werk)}#u-${u}`}>{x.bron}{x.pagina ? `, pagina ${x.pagina}` : ', samenvatting'}</a> <VertaalKnop klein wat="Citaat" /></span></li></VertaalGroep>)}</ol></details>
        {afgevallen.length > 0 && <details open><summary>{aantal(afgevallen.length, 'zin viel', 'zinnen vielen')} af</summary><ul className="lijst mt-2">{afgevallen.map((x, i) => <li key={i}>{x.tekst}<span className="block text-cine-fg-3">{x.reden}</span></li>)}</ul></details>}
      </div>
      <p className="grafiek-voet"><span>Een concept. Op de pagina komt het pas als een beoordelaar het goedkeurt.</span>{voorstel ? <a className="tekstknop nadruk" href={wikiHref('beoordelen', { voorstel })}><ExternalLink size={14} aria-hidden="true" />Bekijk het voorstel</a> : gast ? <span>Voorleggen kan als u bent aangemeld.</span> : <Btn disabled={bezig} onClick={legVoor}>{bezig ? 'Bezig' : 'Leg voor aan de beoordelaars'}</Btn>}</p>
    </>
  );
}
