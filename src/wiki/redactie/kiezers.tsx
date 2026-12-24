// Een artikel kiezen om naar te verwijzen, en het lijstje dat bij [[ en / onder de cursor hangt.
import { Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { slak, type WikiAntwoord } from '../../../shared/wiki.ts';
import { Btn, cn, invoer } from '../../ui.tsx';
import { useWiki, vindArtikel } from '../delen.tsx';

export interface Doel { id: string; titel: string; uitleg: string }
/** Artikelen die bij de vraag passen, dan gewenste artikelen, dan de mogelijkheid om naar een nog ongeschreven artikel te wijzen. */
export function doelen(w: WikiAntwoord, vraag: string, zonder?: string): Doel[] {
  const q = vraag.trim().toLowerCase(), raak = (l: string[]) => l.some(n => n.toLowerCase().includes(q)), voor = (n: string) => Number(!n.toLowerCase().startsWith(q));
  const l: Doel[] = [
    ...w.paginas.filter(p => p.id !== zonder && raak([p.titel, ...p.andere_namen])).sort((a, b) => voor(a.titel) - voor(b.titel) || a.titel.localeCompare(b.titel, 'nl')).map(p => ({ id: p.id, titel: p.titel, uitleg: p.type || 'Artikel' })),
    ...w.gewenst.filter(g => raak([g.titel]) && !w.paginas.some(p => p.id === g.id)).map(g => ({ id: g.id, titel: g.titel, uitleg: 'Nog niet geschreven' })),
  ].slice(0, 7);
  const id = slak(vraag);
  return id && !vindArtikel(w, vraag) && !l.some(d => d.id === id) ? [...l, { id, titel: vraag.trim(), uitleg: 'Nieuw: het artikel mag later komen' }] : l;
}

export interface MenuPunt { id: string; naam: string; uitleg: string; kies: () => void }
/** Hangt onder de cursor; de toetsen lopen via de bewerker, zodat het typen doorgaat. */
export function Menu({ punten, keus, plek, naam }: { punten: MenuPunt[]; keus: number; plek: { left: number; top: number; bottom: number }; naam: string }) {
  const ref = useRef<HTMLUListElement>(null), [p, zet] = useState({ left: plek.left, top: plek.bottom + 6 });
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); zet({ left: Math.max(8, Math.min(plek.left, innerWidth - r.width - 8)), top: plek.bottom + 6 + r.height > innerHeight ? Math.max(8, plek.top - r.height - 6) : plek.bottom + 6 }); }, [plek.left, plek.top, plek.bottom, punten.length]);
  return (
    <ul ref={ref} role="listbox" aria-label={naam} id="wiki-menu" className="kamer-menu" style={p}>{punten.map((x, i) => <li key={x.id} role="option" id={`wiki-menu-${i}`} aria-selected={i === keus} onMouseDown={e => { e.preventDefault(); x.kies(); }}><span>{x.naam}</span><small>{x.uitleg}</small></li>)}</ul>
  );
}

export function Doelkiezer({ begin, eigen, huidig, kies, haalWeg }: { begin: string; eigen?: string; huidig?: string; kies: (d: Doel) => void; haalWeg: () => void }) {
  const { w } = useWiki(), [q, zet] = useState(begin.trim().slice(0, 80)), [n, zetN] = useState(0), l = doelen(w, q, eigen), nu = Math.min(n, l.length - 1);
  useEffect(() => zetN(0), [q]);
  return (
    <div className="flex flex-col gap-3">
      <label className="relative block"><span className="sr-only">Zoek een artikel</span><Search size={15} aria-hidden="true" className="absolute top-2.5 left-2.5 text-cine-fg-3" />
        <input type="search" role="combobox" aria-expanded={l.length > 0} aria-controls="wiki-doelen" aria-activedescendant={l.length ? `wiki-doel-${nu}` : undefined} autoFocus autoComplete="off" className={cn(invoer, 'pl-8')} placeholder="Zoek een artikel" value={q} onChange={e => zet(e.target.value)}
          onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (l.length) zetN((nu + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length); } else if (e.key === 'Enter' && l[nu]) { e.preventDefault(); kies(l[nu]); } }} /></label>
      {l.length ? <ul id="wiki-doelen" role="listbox" aria-label="Artikelen" className="kamer-doelen">{l.map((d, i) => <li key={d.id} id={`wiki-doel-${i}`} role="option" aria-selected={i === nu} onMouseEnter={() => zetN(i)} onClick={() => kies(d)}><span>{d.titel}</span><small>{d.id === huidig ? 'Hier wijst de tekst nu heen' : d.uitleg}</small></li>)}</ul> : <p className="text-[14px] text-cine-fg-3">Geen artikel gevonden.</p>}
      {huidig && <Btn className="self-start" onClick={haalWeg}>Haal de verwijzing weg</Btn>}
      <p className="text-[13px] text-cine-fg-3">Typt u in de tekst [[, dan krijgt u dezelfde lijst zonder dit venster.</p>
    </div>
  );
}
