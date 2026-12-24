// Een zin verbeteren of toevoegen, met de controle van de server terwijl u typt.
import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Uitspraak, UitspraakTreffer } from '../../shared/types.ts';
import { zinnenVan, type Artikel, type Controle, type Sectie, type WikiClaim, type Zin } from '../../shared/wiki.ts';
import { api, useApi } from '../api.ts';
import { Haal, Laden, useMelding } from '../delen.tsx';
import { Btn, invoer } from '../ui.tsx';
import { aantal, Controleregels, plaats, useWiki, vak, Vergelijk } from './delen.tsx';

interface Aanhaling { werk: string; pagina: number; citaat: string }
interface Extra { c: WikiClaim; naam: string }

/** `zin` leeg: een nieuwe zin onder `sectie`. `begin` is een uitspraak uit een rapport waarmee de nieuwe zin start. */
export function Bewerker({ artikel, zin, sectie, begin, sluit }: { artikel: Artikel; zin?: Zin; sectie?: Sectie; begin?: string; sluit: () => void }) {
  const { w, doe, bezig } = useWiki(), meld = useMelding();
  const [tekst, zetTekst] = useState(zin?.ruw ?? ''), [gekozen, zetGekozen] = useState<string[]>(zin?.claims ?? []), [extra, zetExtra] = useState<Extra[]>([]), [reden, zetReden] = useState(''), [c, zetC] = useState<Controle | null>(null), [zoekt, zetZoekt] = useState(false), [plek, zetPlek] = useState(sectie?.orde ?? artikel.secties.at(-1)?.orde ?? '');
  const kop = useRef<HTMLHeadingElement>(null), redenVeld = useRef<HTMLInputElement>(null);
  useEffect(() => { kop.current?.focus({ preventScroll: true }); }, []);
  const citaten = useMemo<Aanhaling[]>(() => extra.filter(x => gekozen.includes(x.c.id)).map(x => ({ werk: x.c.werk, pagina: x.c.pagina, citaat: x.c.citaat })), [extra, gekozen]);
  const zelfde = !!zin && tekst.trim() === zin.ruw && gekozen.join() === zin.claims.join(), leeg = !tekst.trim();
  useEffect(() => {
    zetC(null);
    if (zelfde || leeg) return;
    const stop = new AbortController(), t = setTimeout(() => { api<Controle>('/wiki/controleer', { body: { tekst: tekst.trim(), claims: gekozen, citaten }, signal: stop.signal }).then(zetC, e => { if (!stop.signal.aborted) zetC({ ok: false, bron: true, cijfers: [], reden: (e as Error).message }); }); }, 250);
    return () => { clearTimeout(t); stop.abort(); };
  }, [tekst, gekozen, citaten, zelfde, leeg]);
  const gebruik = async (a: Aanhaling, naam: string) => {
    try { const k = await api<WikiClaim>('/wiki/citaten', { body: a }); if (!w.claims[k.id]) zetExtra(l => [...l.filter(x => x.c.id !== k.id), { c: k, naam }]); zetGekozen(l => (l.includes(k.id) ? l : [...l, k.id])); }
    catch (e) { meld((e as Error).message); }
  };
  useEffect(() => { if (begin) api<Uitspraak>(`/uitspraken/${encodeURIComponent(begin)}`).then(u => gebruik({ werk: u.werk, pagina: u.pagina, citaat: u.citaat }, ''), e => meld((e as Error).message)); }, [begin]); // eslint-disable-line react-hooks/exhaustive-deps

  const dicht = [...new Set([...(zin?.claims ?? []), ...zinnenVan(artikel).flatMap(z => z.claims)])], rest = Object.keys(w.claims).filter(id => !dicht.includes(id));
  const keuze = (k: WikiClaim, naam?: string) => {
    const v = w.werken[k.werk];
    return (
      <label key={k.id} className="flex cursor-pointer gap-2.5 rounded-[8px] border border-cine-line p-2.5 text-[13.5px] leading-normal has-checked:border-cine-accent">
        <input type="checkbox" className="mt-1" checked={gekozen.includes(k.id)} onChange={e => zetGekozen(l => (e.target.checked ? [...l, k.id] : l.filter(x => x !== k.id)))} />
        <span className="min-w-0"><span lang={k.taal || undefined} className="text-cine-fg">{k.citaat}</span> <span className="text-cine-fg-3">{v ? `${v.instituut} ${v.jaar}` : naam}, {plaats(k)}</span></span>
      </label>
    );
  };
  const steun = gekozen.map(claim => ({ claim, kant: 'voor' }));
  const stelVoor = () => {
    const sec = artikel.secties.find(s => s.orde === plek), vorige = Number(sec?.zinnen.at(-1)?.orde ?? 0);
    const wijziging = zin ? { soort: 'zin', plek: zin.id, velden: { tekst: tekst.trim() }, steun, basis: zin.hash }
      : { soort: 'zin', pagina: artikel.id, velden: { tekst: tekst.trim(), sectie: sec?.kop ?? 'Overzicht', sectieorde: sec?.orde ?? '1', orde: String(vorige + 1) }, steun };
    meld('De keurder leest de zin naast het citaat.');
    void doe('/voorstellen', { aanleiding: zin ? 'Verbetering van een zin' : 'Nieuwe zin', reden: reden.trim(), wijzigingen: [wijziging], citaten }, () => { meld('Voorgesteld. De pagina verandert na goedkeuring.'); sluit(); });
  };
  const haalWeg = () => {
    if (!reden.trim()) { redenVeld.current?.focus(); meld('Schrijf eerst waarom de zin weg moet.'); return; }
    void doe('/voorstellen', { aanleiding: 'Zin weghalen', reden: reden.trim(), wijzigingen: [{ soort: 'zin', plek: zin!.id, velden: { ingetrokken: reden.trim() }, steun: [], basis: zin!.hash }] }, () => { meld('Voorgesteld. De zin blijft staan tot een beoordelaar dit goedkeurt.'); sluit(); });
  };
  const waarom = zelfde ? 'Verander eerst de tekst of de citaten.' : leeg ? 'Schrijf eerst de zin.' : !c ? 'De server controleert de zin.' : c.ok ? 'De pagina verandert pas als een beoordelaar dit goedkeurt.' : 'Herstel eerst wat hierboven rood staat.';
  return (
    <div className="flex flex-col gap-4">
      <h3 ref={kop} tabIndex={-1} className="text-[15px] font-semibold outline-none">{zin ? 'Verbeter deze zin' : 'Voeg een zin toe'}</h3>
      {!zin && artikel.secties.length > 1 && <label className="veld">Onder welk kopje?<select className={invoer} value={plek} onChange={e => zetPlek(e.target.value)}>{artikel.secties.map(s => <option key={s.orde} value={s.orde}>{s.kop}</option>)}</select></label>}
      <label className="veld">{zin ? 'Nieuwe tekst' : 'De zin'}<textarea className={vak} rows={4} maxLength={1200} value={tekst} onChange={e => zetTekst(e.target.value)} /></label>
      <div aria-live="polite" className="flex flex-col gap-2.5 empty:hidden">{c && !zelfde && <>{zin && <Vergelijk oud={zin.ruw} nieuw={tekst} klein />}<Controleregels c={c} n={gekozen.length} /></>}</div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-medium text-cine-fg-2">Citaten bij deze zin</legend>
        {extra.map(x => keuze(x.c, x.naam))}{dicht.slice(0, zin ? zin.claims.length : 0).map(id => keuze(w.claims[id]))}
        {dicht.length > (zin?.claims.length ?? 0) && <details><summary>Andere citaten uit dit artikel ({dicht.length - (zin?.claims.length ?? 0)})</summary><div className="mt-2 flex flex-col gap-2">{dicht.slice(zin?.claims.length ?? 0).map(id => keuze(w.claims[id]))}</div></details>}
        {rest.length > 0 && <details><summary>Citaten uit andere artikelen ({rest.length})</summary><div className="mt-2 flex flex-col gap-2">{rest.map(id => keuze(w.claims[id]))}</div></details>}
        {zoekt ? <Zoeker begin={tekst} heeft={id => extra.some(x => x.c.iri.endsWith(`/${id}`)) || Object.values(w.claims).some(k => k.iri.endsWith(`/${id}`) && gekozen.includes(k.id))} gebruik={gebruik} /> : <Btn className="self-start" onClick={() => zetZoekt(true)}><Search aria-hidden="true" />Zoek ander bewijs in de publicaties</Btn>}
      </fieldset>
      <label className="veld">{zin ? 'Waarom deze wijziging?' : 'Waarom hoort deze zin hier? (mag leeg)'}<input ref={redenVeld} className={invoer} value={reden} maxLength={300} autoComplete="off" onChange={e => zetReden(e.target.value)} /></label>
      <div className="flex flex-wrap items-center gap-2"><Btn soort="hoofd" disabled={!c?.ok || zelfde || bezig} aria-describedby="wiki-waarom" onClick={stelVoor}>{bezig ? 'Bezig' : 'Stel voor'}</Btn><Btn onClick={sluit}>Annuleer</Btn>{zin && <button type="button" className="tekstknop ml-1" disabled={bezig} onClick={haalWeg}>Stel voor deze zin weg te halen</button>}</div>
      <p id="wiki-waarom" className="text-[13px] text-cine-fg-3">{waarom}</p>
    </div>
  );
}
/** Zoekt letterlijke zinnen in de rapporten. De motor zoekt het gekozen citaat daarna zelf nog een keer op. */
export function Zoeker({ begin, heeft, gebruik }: { begin: string; heeft: (uitspraak: string) => boolean; gebruik: (a: Aanhaling, naam: string) => Promise<void> }) {
  const [q, zet] = useState(begin.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')), [vraag, zetVraag] = useState(q);
  useEffect(() => { const t = setTimeout(() => zetVraag(q), 300); return () => clearTimeout(t); }, [q]);
  const staat = useApi<{ totaal: number; treffers: UitspraakTreffer[] }>(vraag.trim() ? `/uitspraken?${new URLSearchParams({ q: vraag.slice(0, 400), max: '8' })}` : null);
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-cine-line bg-cine-bg p-3">
      <label className="veld">Zoek in de uitspraken van TNO, MARIN en NLR<input type="search" className={invoer} value={q} onChange={e => zet(e.target.value)} autoComplete="off" /></label>
      {vraag.trim() && (staat.data || staat.fout ? <Haal staat={staat}>{d => (d.treffers.length ? <ul className="flex flex-col">{d.treffers.map(t => <li key={t.uitspraak.id} className="border-t border-cine-line py-2.5 text-[13.5px] leading-normal first:border-t-0"><p lang={t.uitspraak.taal}>{t.tekst.map((s, i) => (s.m ? <mark key={i}>{s.t}</mark> : <span key={i}>{s.t}</span>))}</p>
        <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-cine-fg-3"><span>{t.werk.instituut} {t.werk.jaar}, {t.werk.titel}, {plaats(t.uitspraak)}</span>{heeft(t.uitspraak.id) ? <span>Gekozen</span> : <button type="button" className="tekstknop" onClick={() => void gebruik({ werk: t.uitspraak.werk, pagina: t.uitspraak.pagina, citaat: t.uitspraak.citaat }, `${t.werk.instituut} ${t.werk.jaar}`)}><Plus size={14} aria-hidden="true" />Gebruik dit citaat</button>}</p></li>)}</ul> : <p className="text-[13px] text-cine-fg-3">Niets gevonden. Probeer minder of andere woorden.</p>)}</Haal> : <Laden wat="Zoeken" />)}
      {staat.data && staat.data.totaal > 8 && <p className="text-[13px] text-cine-fg-3">En nog {aantal(staat.data.totaal - 8, 'uitspraak', 'uitspraken')}. Maak de zoekvraag preciezer.</p>}
    </div>
  );
}
