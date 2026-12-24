import { useEffect, useRef, useState } from 'react';
import { draden, kaal, openMeldingen, type Deel, type Melding, type Voorbeeld, type Voorstel } from '../../shared/wiki.ts';
import { useApi } from '../api.ts';
import { Haal, useMelding, useTitel } from '../delen.tsx';
import { updateQuery, useLocation } from '../router.ts';
import { Btn, cn, invoer, Keuze, Label, Leeg, Vlak } from '../ui.tsx';
import { aantal, Citaat, Controleregels, Keurregel, Kopregels, tabHref, titelVan, useWiki, Vergelijk, wanneer } from './delen.tsx';
import { Gesprek } from './overleg.tsx';
import { nummers, Paginatekst } from './tekst.tsx';

type Punt = { v: Voorstel; m?: undefined } | { m: Melding; v?: undefined };
const idVan = (p: Punt) => (p.v ?? p.m).id;
/** Een voorstel waarvan elk onderdeel vastloopt op een harde controle of op een intussen veranderde tekst. */
const dood = (p: Punt) => !!p.v && p.v.delen.every(d => !d.controle.ok || !!d.bezwaar?.startsWith('De tekst is veranderd'));
const SOORT: Partial<Record<Deel['soort'], string>> = { kop: 'Titel en inleiding', verband: 'Verband', tegenspraak: 'Tegenspraak' };

export function Beoordelen() {
  const { w } = useWiki(), { query } = useLocation(), rij: Punt[] = [...w.voorstellen.map(v => ({ v })), ...openMeldingen(w).map(m => ({ m }))];
  useTitel('Beoordelen · Wiki');
  rij.sort((a, b) => Number(dood(a)) - Number(dood(b)) || (a.v ?? a.m).op.localeCompare((b.v ?? b.m).op));
  const i = Math.max(0, rij.findIndex(p => idVan(p) === query.get('voorstel'))), nu = rij[i], ga = (p?: Punt) => { if (p) updateQuery({ voorstel: idVan(p) }, { replace: true }); };
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('input:not([type=checkbox]),textarea,select,[role=dialog]')) return; const k = e.key.toLowerCase(); if (k === 'j') ga(rij[i + 1]); else if (k === 'k') ga(rij[i - 1]); };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  if (!nu) return <Leeg><p>Er wacht niets op een oordeel.</p></Leeg>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
      <nav aria-label="Wachtrij" className="flex flex-col gap-1.5">{rij.map(p => (
        <button key={idVan(p)} type="button" aria-current={p === nu ? 'true' : undefined} onClick={() => ga(p)} className={cn('cursor-pointer rounded-[9px] border border-transparent px-3 py-2.5 text-left text-[14px] leading-snug text-cine-fg-2 hover:bg-cine-surface-3', p === nu && 'border-cine-line bg-cine-surface font-medium text-cine-fg')}>
          {p.v ? p.v.aanleiding : p.m.over === 'zin' ? 'Vraag over een zin' : 'Overleg'}<span className="mt-0.5 block text-[12.5px] font-normal text-cine-fg-3">{p.v ? p.v.titel : titelVan(w, p.m.pagina ?? '')}, van {(p.v ?? p.m).door}</span>{dood(p) && <span className="mt-0.5 block text-[12.5px] font-normal text-cine-negative">Kan niet meer worden goedgekeurd</span>}
        </button>
      ))}</nav>
      {nu.v ? <Oordeel key={nu.v.id} v={nu.v} /> : <Lezersmelding key={nu.m.id} m={nu.m} />}
    </div>
  );
}
function Lezersmelding({ m }: { m: Melding }) {
  const { w } = useWiki(), d = draden(w).find(x => x.begin.id === m.id);
  return <div className="flex max-w-[780px] flex-col gap-3"><h2 className="font-disp text-[21px] font-semibold">{m.over === 'zin' ? 'Vraag over een zin in' : 'Overleg bij'} {m.pagina && w.paginas.some(p => p.id === m.pagina) ? <a href={tabHref(m.pagina, 'overleg')}>{titelVan(w, m.pagina)}</a> : 'een artikel dat er niet meer is'}</h2>{d && <Gesprek d={d} />}</div>;
}

function Oordeel({ v }: { v: Voorstel }) {
  const { keurt, lezer, doe, bezig } = useWiki(), { query } = useLocation(), beeld = query.get('beeld') === 'pagina' && v.paginas.length ? 'pagina' : 'delen', meld = useMelding(), [uit, zetUit] = useState<ReadonlySet<string>>(new Set()), [gelezen, zetGelezen] = useState<ReadonlySet<string>>(new Set()), [afwijs, zetAfwijs] = useState(false), [reden, zetReden] = useState('');
  const kop = useRef<HTMLHeadingElement>(null), veel = v.delen.length > 1, gekozen = v.delen.filter(d => !uit.has(d.hash)), mist = gekozen.filter(d => d.leesnodig && !gelezen.has(d.hash)).length;
  useEffect(() => { kop.current?.focus({ preventScroll: true }); }, []);
  // Waarom de knop dicht is. De motor controleert hetzelfde nog een keer.
  const dicht = !keurt ? 'Alleen een beoordelaar keurt goed.' : v.zelf ? 'U hebt dit zelf voorgesteld. Een andere beoordelaar kijkt ernaar.' : !gekozen.length ? 'Kies minstens één onderdeel.' : gekozen.find(d => d.bezwaar)?.bezwaar
    ?? (mist ? (veel ? `Lees eerst ${aantal(mist, 'onderdeel', 'onderdelen')} en kruis dat aan, of haal het vinkje ervoor weg.` : 'Kruis eerst aan dat u dit hebt gelezen.') : '');
  const goed = () => { if (dicht) return meld(dicht); void doe(`/voorstellen/${v.id}/goedkeuren`, { keuze: gekozen.map(d => d.hash), gelezen: gekozen.some(d => d.leesnodig && gelezen.has(d.hash)) }, () => meld('Goedgekeurd. Dit staat nu op de pagina.')); };
  const af = () => { if (!reden.trim()) return meld('Geef eerst een reden.'); if (!gekozen.length) return meld('Kies minstens één onderdeel.'); void doe(`/voorstellen/${v.id}/afwijzen`, { keuze: gekozen.map(d => d.hash), reden: reden.trim() }, () => meld('Afgewezen. De reden staat in de geschiedenis.')); };
  useEffect(() => {
    if (!keurt) return;
    const f = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('input:not([type=checkbox]),textarea,select,[role=dialog]')) return; const k = e.key.toLowerCase(); if (k === 'g') goed(); else if (k === 'a') { e.preventDefault(); zetAfwijs(true); } };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const zet = (s: ReadonlySet<string>, id: string, aan: boolean) => { const n = new Set(s); if (aan) n.add(id); else n.delete(id); return n; };
  const lees = (d: Deel) => keurt && !v.zelf && d.leesnodig && !d.bezwaar && <label className="flex cursor-pointer items-center gap-2 text-[14px]"><input type="checkbox" checked={gelezen.has(d.hash)} onChange={e => zetGelezen(s => zet(s, d.hash, e.target.checked))} />{d.eigen ? 'Ik heb deze eigen tekst gelezen. Er staat niets in dat een bron nodig heeft' : <>Ik heb het citaat gelezen en het dekt deze {d.soort === 'zin' ? 'zin' : 'tekst'}</>}</label>;
  let sectie = '';
  return (
    <Vlak className="flex max-w-[860px] flex-col gap-4">
      <header><h2 ref={kop} tabIndex={-1} className="font-disp text-[21px] leading-tight font-semibold outline-none">{v.aanleiding}: {v.titel}</h2><p className="mt-1 text-[14px] text-cine-fg-2">{v.reden} <span className="text-[13px] text-cine-fg-3">{v.zelf ? 'Door u voorgesteld' : v.door}, {wanneer(v.op)}</span></p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">{v.paginas.length > 0 && <Keuze label="Hoe wilt u dit zien" waarde={beeld} kies={x => updateQuery({ beeld: x === 'pagina' ? x : null, voorstel: v.id }, { replace: true })} opties={[['delen', 'Per onderdeel'], ['pagina', 'Op de pagina']]} />}
          {!lezer && v.paginas.length === 1 && !v.delen.some(d => d.soort === 'kop' && d.ingetrokken) && <a className="tekstknop" href={tabHref(v.paginas[0], 'bewerken', { voorstel: v.id })}>{v.zelf ? 'Werk verder aan dit voorstel' : 'Neem over in de bewerker'}</a>}
          {v.zelf && <button type="button" className="tekstknop" disabled={bezig} onClick={() => { if (confirm('Dit voorstel intrekken? Uw tekst staat er daarna niet meer.')) void doe(`/voorstellen/${v.id}/intrekken`, { reden: '' }, () => meld('Ingetrokken.')); }}>Trek in</button>}</div></header>
      {beeld === 'pagina' ? <Voorbeeldpagina id={v.id} /> : !veel ? <Enkel d={v.delen[0]} lees={lees(v.delen[0])} /> : (
        <ol className="flex flex-col">{v.delen.map(d => {
          const kopje = d.soort === 'zin' && d.sectie && d.sectie !== sectie ? (sectie = d.sectie) : null, naam = kaal(d.tekst || d.oud);
          return (
            <li key={d.hash} className="border-t border-cine-line py-3.5 first:border-t-0">{kopje && <h3 className="font-disp mb-2.5 text-[16px] font-semibold">{kopje}</h3>}
              <div className="flex gap-3"><input type="checkbox" className="mt-1" checked={!uit.has(d.hash)} disabled={!keurt} aria-label={`Neem mee: ${naam.slice(0, 90)}`} onChange={e => zetUit(s => zet(s, d.hash, !e.target.checked))} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">{SOORT[d.soort] && <p className="text-[13px] text-cine-fg-3">{SOORT[d.soort]}</p>}{d.kop.length > 0 ? <Kopregels l={d.kop} /> : d.hoe === 'verplaatst' ? <p className="text-[15px] leading-relaxed">{naam}</p> : d.oud !== null ? <Vergelijk oud={d.oud} nieuw={d.tekst} klein /> : <p className="text-[15px] leading-relaxed">{naam}</p>}<Merk d={d} toonBezwaar={keurt && !v.zelf} />
                  {d.claims.length > 0 && <details open={d.leesnodig}><summary>{aantal(d.claims.length + d.tegen.length, 'citaat', 'citaten')}</summary><div className="mt-2.5 flex flex-col gap-3"><Citaten d={d} /></div></details>}{lees(d)}</div></div></li>
          );
        })}</ol>
      )}
      <footer className={cn('flex flex-col gap-2.5 border-t border-cine-line pt-4', veel && 'sticky bottom-0 -mx-4 -mb-4 rounded-b-[12px] bg-cine-surface px-4 pb-4 md:-mx-5 md:-mb-5 md:px-5 md:pb-5')}>
        {keurt && <div className="flex flex-wrap items-center gap-2"><Btn soort="hoofd" disabled={!!dicht || bezig} aria-describedby="wiki-mag" onClick={goed}>{veel ? `Keur ${gekozen.length} van ${v.delen.length} goed` : 'Keur goed'}</Btn><Btn aria-expanded={afwijs} disabled={bezig} onClick={() => zetAfwijs(o => !o)}>Wijs af</Btn><span className="ml-1 text-[13px] text-cine-fg-3 max-md:hidden"><kbd>J</kbd> en <kbd>K</kbd> volgende en vorige, <kbd>G</kbd> goedkeuren, <kbd>A</kbd> afwijzen</span></div>}
        <p id="wiki-mag" className="text-[13px] text-cine-fg-3">{dicht || 'Na goedkeuring staat dit direct op de pagina.'}</p>
        {afwijs && <form className="flex flex-col gap-2.5" onSubmit={e => { e.preventDefault(); af(); }}><label className="veld">Waarom wijst u {veel ? 'de gekozen onderdelen' : 'dit'} af?<input autoFocus className={invoer} value={reden} maxLength={300} autoComplete="off" onChange={e => zetReden(e.target.value)} /></label><p className="text-[13px] text-cine-fg-3">De reden blijft bij het voorstel staan.</p><div><Btn type="submit" soort="hoofd" disabled={bezig}>Wijs af met deze reden</Btn></div></form>}
      </footer>
    </Vlak>
  );
}
const Citaten = ({ d }: { d: Deel }) => (d.soort === 'tegenspraak' ? <><p className="text-[13px] text-cine-fg-3">Voor</p>{d.claims.map(c => <Citaat key={c} id={c} kort />)}<p className="text-[13px] text-cine-fg-3">Tegen</p>{d.tegen.map(c => <Citaat key={c} id={c} kort />)}</> : <>{d.claims.map(c => <Citaat key={c} id={c} />)}</>);
const Enkel = ({ d, lees }: { d: Deel; lees: React.ReactNode }) => (
  <>
    {d.ingetrokken && <p className="text-[14px] text-cine-fg-2">Deze zin gaat van de pagina. {d.ingetrokken}</p>}
    {d.kop.length > 0 ? <Kopregels l={d.kop} /> : d.hoe === 'verplaatst' ? <p className="text-[15px]">{kaal(d.tekst)} <Label>Alleen verplaatst</Label></p> : d.oud !== null ? <Vergelijk oud={d.oud} nieuw={d.tekst} /> : <p className="wiki-diff text-[15px]"><ins><span className="sr-only">nieuw: </span>{kaal(d.tekst)}</ins></p>}
    {!d.ingetrokken && !d.geteld && d.soort !== 'kop' && <div className="flex flex-col gap-2.5"><Controleregels c={d.controle} n={d.claims.length + d.tegen.length} />{d.controle.ok && !d.eigen && <Keurregel d={d} />}</div>}
    {!d.ingetrokken && <div className="flex flex-col gap-3"><Citaten d={d} /></div>}{lees}
  </>
);
function Merk({ d, toonBezwaar }: { d: Deel; toonBezwaar: boolean }) {
  const [kleur, t] = d.bezwaar && toonBezwaar ? ['text-cine-negative', d.bezwaar] : !d.controle.ok ? ['text-cine-negative', d.controle.reden] : d.ingetrokken ? ['text-cine-warning', `Gaat van de pagina. ${d.ingetrokken}`] : d.hoe === 'verplaatst' ? ['text-cine-fg-3', 'Alleen verplaatst of anders opgemaakt'] : d.geteld ? ['text-cine-positive', 'Geteld in de graaf'] : d.eigen ? ['text-cine-warning', 'Eigen tekst, zonder bron'] : d.soort === 'kop' ? ['', '']
    : d.oordeel === 'steunt' ? ['text-cine-positive', 'Het citaat dekt dit'] : d.oordeel === 'deels' ? ['text-cine-warning', `Deels gedekt. ${d.toelichting}`] : d.oordeel === 'niet' ? ['text-cine-negative', `Niet gedekt. ${d.toelichting}`] : ['text-cine-warning', 'Nog niet gekeurd. Lees het citaat.'];
  return t ? <p className={cn('text-[13px] leading-normal', kleur)}>{t}</p> : null;
}
/** Het artikel zoals het wordt als alles hieruit wordt goedgekeurd, met de verschillen in kleur. */
function Voorbeeldpagina({ id }: { id: string }) {
  const { w } = useWiki(), staat = useApi<Voorbeeld>(`/wiki/voorstellen/${id}/pagina?v=${w.log.length}`);
  return <Haal staat={staat} wat="Pagina opbouwen">{b => <div className="flex flex-col gap-6">{b.paginas.map(p => (p.weggehaald ? <p key={p.id} className="text-[15px]">“{p.titel}” verdwijnt uit de wiki.</p> : (
    <article key={p.id} className="max-w-[76ch]">
      <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-cine-fg-3">{p.nieuw ? 'Dit artikel is nieuw.' : <><span className="wiki-diff"><ins>nieuw</ins></span><span className="wiki-diff"><span className="doet-gewijzigd px-1">gewijzigd</span></span><span className="wiki-zin doet-verplaatst">verplaatst</span><span className="wiki-diff"><del>weg</del></span><a href={tabHref(p.id)}>Bekijk het artikel van nu</a></>}</p>
      <h3 className="font-disp mb-2 text-[26px] font-semibold">{p.pagina.titel}</h3><p className="mb-5 text-[17px] leading-relaxed text-cine-fg-2">{p.pagina.beschrijving}</p>
      {!p.nieuw && p.kop.length > 0 && <div className="mb-5 rounded-[10px] border border-cine-line bg-cine-bg p-4"><Kopregels l={p.kop} /></div>}
      <div className={p.nieuw ? 'alles-nieuw' : undefined}><Paginatekst a={p.pagina} l={{ nummer: nummers(p.pagina) }} weg={p.weg} /></div>
    </article>
  )))}</div>}</Haal>;
}
