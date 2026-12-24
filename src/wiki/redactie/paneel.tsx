// Naast de tekst: de bron onder de zin met de cursor, wat de motor van die zin vindt, en wat er nog openstaat.
import { Quote, Search, X } from 'lucide-react';
import { useState } from 'react';
import { zinnenVan, type Aanhaling, type Artikel, type Regeluitslag, type WikiClaim } from '../../../shared/wiki.ts';
import { api } from '../../api.ts';
import { useMelding } from '../../delen.tsx';
import { Btn, cn } from '../../ui.tsx';
import { Zoeker } from '../bewerker.tsx';
import { aantal, plaats, Regel, useWiki, Vergelijk, wikiHref } from '../delen.tsx';
import { type Bewering, type Bron, heeftBron, LEEG } from './schema.ts';

export interface PaneelProps {
  zin?: Bewering; /** De losse zin rond de cursor, om mee te zoeken. */ zoekTekst?: string; uitslag?: Regeluitslag; artikel: Artikel; zoekt: boolean; zetZoekt: (b: boolean) => void;
  wijzig: (z: Bewering, b: Partial<Bron>, verder?: boolean) => void; haalWeg: (z: Bewering) => void; botsing: (z: Bewering, houd: boolean) => void;
  mist: Bewering[]; stuk: Bewering[]; redenVan: (z: Bewering) => string; ga: (z: Bewering) => void; gebleven: string[];
}
export function Paneel(p: PaneelProps) {
  return <div className="flex flex-col gap-5 text-[14px]">{p.zin ? <Dezezin {...p} zin={p.zin} /> : <p className="text-cine-fg-3">Zet de cursor in een zin om te zien waar zij op rust.</p>}<Open {...p} /><Hulp /></div>;
}

function Dezezin({ zin, zoekTekst, uitslag, artikel, zoekt, zetZoekt, wijzig, haalWeg, botsing }: PaneelProps & { zin: Bewering }) {
  const { w } = useWiki(), meld = useMelding(), b = (zin.bron?.attrs as Bron | undefined) ?? LEEG, heeft = heeftBron(zin);
  if (b.reeks) return <section aria-label="Deze zin" className="flex flex-col gap-3"><Kopje>Deze zin</Kopje><Regel toon="neutraal" kop="Dit telt de graaf zelf">De getallen in deze zin veranderen vanzelf mee. Verplaatsen en weghalen kan, de tekst aanpassen niet.</Regel><Btn className="self-start" onClick={() => haalWeg(zin)}>Haal deze zin weg</Btn></section>;
  const gebruik = async (a: Aanhaling, naam: string) => {
    try {
      const k = await api<WikiClaim>('/wiki/citaten', { body: a });
      if (b.claims.includes(k.id) || b.citaten.some(c => c.id === k.id)) return;
      wijzig(zin, w.claims[k.id] ? { eigen: false, claims: [...b.claims, k.id] } : { eigen: false, citaten: [...b.citaten, { werk: k.werk, pagina: k.pagina, citaat: k.citaat, id: k.id, taal: k.taal, naam }] }, true);
      zetZoekt(false); meld('De bron staat achter de zin.');
    } catch (e) { meld((e as Error).message); }
  };
  const stukken = [...b.claims.map(id => ({ id, k: w.claims[id] as WikiClaim | undefined, naam: '' })), ...b.citaten.map(c => ({ id: c.id, k: c, naam: c.naam }))], gebruikt = [...new Set(zinnenVan(artikel).flatMap(z => z.claims))].filter(id => w.claims[id] && !b.claims.includes(id));
  return (
    <section aria-label="Deze zin" className="flex flex-col gap-3.5">
      <Kopje>{zin.vorm.startsWith('tabel') ? 'Deze rij' : 'Deze zin'}</Kopje>
      {uitslag?.nu !== undefined && uitslag.nu !== null ? <Botsing nu={uitslag.nu} tekst={zin.tekst} houd={h => botsing(zin, h)} />
        : !heeft ? <Regel toon="let" kop={zin.vorm === 'tabelrij' ? 'Deze rij mist nog een bron' : 'Deze zin mist nog een bron'}>Zoek de plek in een rapport die dit zegt, of merk de tekst als eigen tekst.</Regel>
        : uitslag && !uitslag.ok ? <Regel toon="fout" kop={uitslag.reden} />
        : zin.vorm === 'tabelkop' && !stukken.length ? <Regel toon="neutraal" kop="De koprij heeft geen bron nodig">Elke rij eronder wel.</Regel>
        : b.eigen ? <Regel toon="neutraal" kop="Eigen tekst van de redactie">Voor een inleiding of een overgang. Lezers zien dat er geen bron onder ligt. Een getal mag er niet in staan.</Regel>
        : uitslag ? <Regel toon="goed" kop={uitslag.soort === 'zelfde' ? 'Deze zin staat zo in de wiki' : 'Het citaat bestaat en de getallen kloppen'}>{uitslag.soort === 'zelfde' ? null : 'Of het citaat de hele zin dekt, leest de keurder als u de tekst voorlegt.'}</Regel> : null}
      {stukken.length > 0 && <ul className="flex flex-col gap-2.5">{stukken.map(({ id, k, naam }) => <li key={id} className="papier relative pr-9! text-[13.5px] leading-normal">{k ? <><span lang={k.taal || undefined}>{k.citaat}</span><small className="mt-1.5 block text-[12.5px]! text-(--papier-zacht)!">{w.werken[k.werk] ? `${w.werken[k.werk].instituut} ${w.werken[k.werk].jaar}, ${w.werken[k.werk].titel}` : naam || k.werk}, {plaats(k)}</small></> : 'Dit citaat staat niet meer in de wiki.'}
        <button type="button" className="icoonknop klein absolute! top-1.5 right-1.5" aria-label="Haal dit citaat weg" onClick={() => wijzig(zin, { claims: b.claims.filter(x => x !== id), citaten: b.citaten.filter(x => x.id !== id) })}><X aria-hidden="true" /></button></li>)}</ul>}
      {zoekt ? <Zoeker key={zin.van} begin={zoekTekst || zin.tekst} heeft={id => b.citaten.some(c => c.id.endsWith(id)) || b.claims.some(c => w.claims[c]?.iri.endsWith(`/${id}`))} gebruik={gebruik} /> : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Btn soort={heeft ? 'stil' : 'hoofd'} onClick={() => zetZoekt(true)}><Search aria-hidden="true" />{stukken.length ? 'Zoek nog een bron' : 'Zoek een bron'}</Btn>
          {!stukken.length && <label className="flex cursor-pointer items-center gap-2 text-[13.5px]"><input type="checkbox" checked={b.eigen} onChange={e => wijzig(zin, { eigen: e.target.checked })} />Eigen tekst, zonder bron</label>}</div>)}
      {!zoekt && gebruikt.length > 0 && <details><summary>Citaten die dit artikel al gebruikt ({gebruikt.length})</summary><ul className="mt-2 flex flex-col">{gebruikt.map(id => { const c = w.claims[id], v = w.werken[c.werk]; return <li key={id} className="border-t border-cine-line py-2.5 text-[13.5px] leading-normal first:border-t-0"><p lang={c.taal || undefined}>{c.citaat}</p><p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-cine-fg-3"><span>{v ? `${v.instituut} ${v.jaar}` : c.werk}, {plaats(c)}</span><button type="button" className="tekstknop" onClick={() => wijzig(zin, { eigen: false, claims: [...b.claims, id] }, true)}><Quote size={14} aria-hidden="true" />Gebruik ook hier</button></p></li>; })}</ul></details>}
    </section>
  );
}
function Botsing({ nu, tekst, houd }: { nu: string; tekst: string; houd: (h: boolean) => void }) {
  const [bezig, zet] = useState(false), kies = (h: boolean) => { zet(true); houd(h); };
  return (
    <div className="flex flex-col gap-3 rounded-[10px] border border-cine-warning/45 bg-(--amber-vlak) p-3.5">
      <p className="font-medium">{nu ? 'Iemand anders veranderde deze zin ook' : 'Iemand anders haalde deze zin weg'}</p>
      {nu && <Vergelijk oud={nu} nieuw={tekst} namen={['In de wiki', 'Uw tekst']} klein />}
      <div className="flex flex-wrap gap-2"><Btn disabled={bezig} onClick={() => kies(true)}>Houd mijn tekst</Btn><Btn disabled={bezig} onClick={() => kies(false)}>{nu ? 'Neem de tekst uit de wiki' : 'Haal de zin ook hier weg'}</Btn></div>
    </div>
  );
}
const Kopje = ({ children }: { children: string }) => <h3 className="text-[14px] font-semibold text-cine-fg">{children}</h3>;

function Open({ zin, mist, stuk, redenVan, ga, gebleven }: PaneelProps) {
  const { w } = useWiki(), l = [...mist.map(z => ({ z, r: 'Mist een bron' })), ...stuk.map(z => ({ z, r: redenVan(z) }))].filter(x => x.z.van !== zin?.van);
  if (!l.length && !gebleven.length) return null;
  return (
    <section aria-label="Nog te doen" className="flex flex-col gap-2 border-t border-cine-line pt-4"><Kopje>Nog te doen</Kopje>
      {l.length > 0 && <ul className="-mx-2 flex flex-col">{l.slice(0, 12).map(({ z, r }) => <li key={z.van}><button type="button" onClick={() => ga(z)} className="block w-full cursor-pointer rounded-[8px] px-2 py-1.5 text-left hover:bg-cine-surface-3"><span className="line-clamp-2 text-[13.5px] text-cine-fg">{z.tekst}</span><span className="text-[13px] text-cine-warning">{r}</span></button></li>)}</ul>}
      {l.length > 12 && <p className="text-[13px] text-cine-fg-3">En nog {aantal(l.length - 12, 'zin', 'zinnen')}.</p>}
      {gebleven.length > 0 && <Regel toon="let" kop={`${aantal(gebleven.length, 'zin blijft', 'zinnen blijven')} staan`}>Een ander voegde die toe terwijl u schreef. Uw voorstel haalt ze niet weg. {w.voorstellen.length ? <a href={wikiHref('geschiedenis')}>Bekijk de wijzigingen</a> : null}</Regel>}
    </section>
  );
}

const TOETSEN: [string, string][] = [['Bron bij de zin', 'Ctrl+Alt+F'], ['Verwijzing', 'Ctrl+K of [['], ['Blok kiezen', '/ op een lege regel'], ['Kop', '## en spatie'], ['Opsomming', '- en spatie'], ['Blok verplaatsen', 'Alt+↑ of ↓'], ['Voorleggen', 'Ctrl+Enter']];
function Hulp() {
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
  return <details className="border-t border-cine-line pt-3"><summary>Sneltoetsen</summary><dl className={cn('mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]')}>{TOETSEN.map(([n, t]) => <div key={n} className="contents"><dt className="text-cine-fg-3">{n}</dt><dd>{mac ? t.replace('Ctrl+', '⌘').replace('Alt+', '⌥') : t}</dd></div>)}</dl></details>;
}
