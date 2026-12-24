// De paginabewerker. U schrijft een heel artikel; de motor kijkt tijdens het typen elke zin na. Niets hiervan verandert de wiki:
// wat u voorlegt, wordt een voorstel voor een beoordelaar.
import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import './kamer.css';
import { ArrowDown, ArrowLeft, ArrowUp, Bold, Heading2, Heading3, Italic, Link2, List, ListOrdered, LoaderCircle, Pilcrow, Quote, Redo2, Table, Undo2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Node } from 'prosemirror-model';
import { type Command, EditorState, TextSelection } from 'prosemirror-state';
import { toggleMark } from 'prosemirror-commands';
import { redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, isInTable, toggleHeaderRow } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { paginaVerschil, slak, zinnenVan, type Artikel, type Basis, type Blad, type BladUitslag, type Regeluitslag, type VanToen, type Voorbeeld, type WikiAntwoord } from '../../../shared/wiki.ts';
import { api, useApi } from '../../api.ts';
import { Dialoog, Haal, useMelding, useTitel } from '../../delen.tsx';
import { navigate, useLocation } from '../../router.ts';
import { Btn, cn, invoer, Leeg, LinkKnop } from '../../ui.tsx';
import { aantal, tabHref, telt, tijdstip, useBreed, useWiki, vak, vindArtikel, wikiHref, zoekZin } from '../delen.tsx';
import { Verschillijst } from '../versies.tsx';
import { bewaar, gooiWeg, leesConcept, sleutel, type Concept, type Velden } from './concept.ts';
import { Doelkiezer, doelen, Menu, type MenuPunt } from './kiezers.tsx';
import { Paneel } from './paneel.tsx';
import { alsArtikel, type Bewering, type Bron, heeftBron, naarDoc, naarSecties, schema, tekstNodes } from './schema.ts';
import { blok, BronKnop, haalWeg, heeftMerk, isBlok, losseZin, NAKIJK, plugins, schuif, sleutelVan, SUGGESTIE, tabel, verwijzingBij, zetBron, zinBij, zinnenIn } from './stukken.ts';

const { nodes: N, marks: M } = schema;
const LEEG_ARTIKEL: Artikel = { id: '', hash: '', type: 'Begrip', titel: '', beschrijving: '', categorieen: [], andere_namen: [], op: '', secties: [] };
const basisVan = (a?: Artikel): Basis => ({ ...(a ? { kop: a.hash } : {}), zinnen: Object.fromEntries(a ? zinnenVan(a).map(z => [z.id, z.hash]) : []) });
const veldenVan = (a: Artikel): Velden => ({ titel: a.titel, beschrijving: a.beschrijving, type: a.type || 'Begrip', categorieen: a.categorieen, andere_namen: a.andere_namen });

/** Zoekt uit waar het schrijven mee begint: het artikel van nu, een oude versie, een voorstel dat nog wacht, of niets. */
export function Schrijfkamer({ artikel }: { artikel?: Artikel }) {
  const { query } = useLocation(), versie = query.get('versie'), voorstel = query.get('voorstel'), titel = query.get('titel') ?? '', { w } = useWiki();
  const toen = useApi<VanToen>(versie && artikel ? `/wiki/geschiedenis/${artikel.id}/${versie}` : null), wacht = useApi<Voorbeeld>(voorstel ? `/wiki/voorstellen/${voorstel}/pagina` : null);
  if (versie && artikel) return <Haal staat={toen} wat="Versie laden">{t => <Kamer artikel={artikel} begin={t.pagina} wat={`${artikel.id}:versie-${versie}`} kop={`Versie ${versie} van “${artikel.titel}” terugzetten`} reden={`Terug naar versie ${versie}`} />}</Haal>;
  if (voorstel) return <Haal staat={wacht} wat="Voorstel laden">{b => {
    const p = b.paginas[0], v = w.voorstellen.find(x => x.id === voorstel);
    return !p || p.weggehaald ? <Leeg><p>Dit voorstel heeft geen tekst om aan verder te werken.</p></Leeg> : <Kamer artikel={w.paginas.find(x => x.id === p.id)} begin={p.pagina} wat={`${p.id}:voorstel-${voorstel}`} kop={v?.zelf ? 'Verder aan uw voorstel' : `Verder op het voorstel van ${v?.door ?? 'een ander'}`} reden={v?.reden ?? ''} vervangt={v?.zelf ? voorstel : undefined} />;
  }}</Haal>;
  return <Kamer artikel={artikel} begin={artikel ?? { ...LEEG_ARTIKEL, titel }} wat={artikel?.id ?? `nieuw:${titel.toLowerCase().slice(0, 60)}`} kop={artikel ? 'Artikel bewerken' : 'Nieuw artikel'} reden="" />;
}

function Kamer({ artikel, begin, wat, kop, reden: eersteReden, vervangt }: { artikel?: Artikel; begin: Artikel; wat: string; kop: string; reden: string; vervangt?: string }) {
  const { w, ververs } = useWiki(), { query } = useLocation(), meld = useMelding(), plek = sleutel(w, wat), [buiten, breed] = useBreed<HTMLDivElement>(900);
  const wRef = useRef(w); wRef.current = w;
  const [start, zetStart] = useState<Concept | null>(() => leesConcept(plek)), [ronde, zetRonde] = useState(0);
  const [velden, zetVelden] = useState<Velden>(() => start?.velden ?? veldenVan(begin)), [basis, zetBasis] = useState<Basis>(() => start?.basis ?? basisVan(artikel)), oud = useRef<Artikel>(start?.oud ?? artikel ?? LEEG_ARTIKEL);
  const kader = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), [staat, zetStaat] = useState<EditorState | null>(null);
  const [uitslag, zetUitslag] = useState<BladUitslag | null>(null), [kijkt, zetKijkt] = useState(false), [fout, zetFout] = useState(''), [bewaard, zetBewaard] = useState<string | null>(start?.op ?? null), [venster, zetVenster] = useState<'voorleggen' | 'verwijzing' | 'bron' | 'weg' | null>(null), [zoekt, zetZoekt] = useState(false);
  useTitel(`${velden.titel || 'Nieuw artikel'}, bewerken · Wiki`);
  // Wat de plug-ins aanroepen, wijst altijd naar de laatste weergave.
  const roep = useRef({ toets: (_: KeyboardEvent) => false as boolean, verwijs: () => {}, bron: () => {}, klaar: () => {}, open: () => {} });

  useEffect(() => {
    let doc: Node;
    try { doc = start ? Node.fromJSON(schema, start.doc) : naarDoc(begin.secties); doc.check(); } catch { doc = naarDoc(begin.secties); }
    if (doc.lastChild?.type === N.table) doc = doc.copy(doc.content.addToEnd(N.alinea.create()));
    const naam: BronKnop['naam'] = b => {
      const nu = wRef.current, c = b.claims.map(id => nu.claims[id]).find(Boolean), n = b.claims.length + b.citaten.length, v = c && nu.werken[c.werk];
      if (b.reeks) return { tekst: 'telling', klas: 'eigen', uitleg: 'Geteld in de graaf' };
      if (!n) return b.eigen ? { tekst: 'eigen tekst', klas: 'eigen', uitleg: 'Eigen tekst van de redactie, zonder bron' } : { tekst: 'geen bron', klas: 'deels', uitleg: 'Deze zin mist een bron' };
      const eerste = c ? `${v ? `${v.instituut} ${v.jaar}` : c.werk}${c.pagina ? `, p. ${c.pagina}` : ''}` : `${b.citaten[0].naam}${b.citaten[0].pagina ? `, p. ${b.citaten[0].pagina}` : ''}`;
      return { tekst: n > 1 ? `${eerste} +${n - 1}` : eerste, klas: '', uitleg: c?.citaat ?? b.citaten[0]?.citaat ?? '' };
    };
    const v = new EditorView(kader.current!, {
      state: EditorState.create({ doc, plugins: plugins({ toets: e => roep.current.toets(e), doel: n => vindArtikel(wRef.current, n)?.id ?? slak(n), verwijs: () => roep.current.verwijs(), bron: () => roep.current.bron(), klaar: () => roep.current.klaar() }) }),
      attributes: { 'aria-label': 'Tekst van het artikel', 'aria-multiline': 'true', role: 'textbox', spellcheck: 'true', lang: 'nl' },
      nodeViews: { bron: (n, vw, pos) => new BronKnop(n, vw, pos, naam, () => roep.current.open()) },
      handleDOMEvents: { keydown: (_, e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') e.stopPropagation(); return false; } },
      dispatchTransaction(tr) { const s = v.state.apply(tr); v.updateState(s); zetStaat(s); },
    });
    view.current = v; zetStaat(v.state);
    // Een link kan naar één kop of zin wijzen; daar begint de cursor.
    const bij = query.get('bij'), sectie = query.get('sectie');
    let p: number | null = null;
    if (bij) p = zinnenIn(doc).find(z => z.bron?.attrs.plek === bij)?.van ?? null;
    if (sectie && p === null) doc.forEach((n, o) => { if (p === null && n.type === N.kop && n.attrs.orde === sectie) p = o + 1; });
    if (p !== null) { v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p)))); requestAnimationFrame(() => { v.focus(); (v.domAtPos(p!).node as HTMLElement).parentElement?.scrollIntoView({ block: 'center' }); }); }
    return () => { view.current = null; v.destroy(); };
  }, [ronde]); // eslint-disable-line react-hooks/exhaustive-deps

  const doc = staat?.doc, zinnen = useMemo(() => (doc ? zinnenIn(doc) : []), [doc]), secties = useMemo(() => (doc ? naarSecties(doc) : []), [doc]);
  const nu = useMemo(() => (doc ? alsArtikel(doc, { id: oud.current.id, ...velden }) : oud.current), [doc, velden]), verschil = useMemo(() => paginaVerschil(oud.current, nu), [nu]), anders = verschil.velden.length + verschil.zinnen.length > 0;
  const mist = zinnen.filter(z => !heeftBron(z)), hier = staat ? zinBij(staat) : undefined;
  const blad = useCallback((extra: Partial<Blad> = {}): Blad => ({ ...(artikel ? { id: artikel.id } : {}), ...velden, basis, secties, ...extra }), [artikel, velden, basis, secties]);

  // Concept bewaren en laten nakijken, kort nadat het typen stopt. Wie eerder weggaat, houdt ook zijn laatste letters.
  const nogTeBewaren = useRef<(() => void) | null>(null), weggooien = () => { nogTeBewaren.current = null; gooiWeg(plek); };
  useEffect(() => {
    if (!doc || (!anders && !start)) { nogTeBewaren.current = null; return; }
    const f = nogTeBewaren.current = () => { nogTeBewaren.current = null; const op = new Date().toISOString(); zetBewaard(bewaar(plek, { op, adres: location.pathname + location.search, velden, doc: doc.toJSON(), basis, oud: oud.current }) ? op : ''); };
    const t = setTimeout(f, 500);
    return () => clearTimeout(t);
  }, [doc, velden, basis, anders]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => nogTeBewaren.current?.(); addEventListener('pagehide', f); return () => { removeEventListener('pagehide', f); f(); }; }, []);
  useEffect(() => {
    if (!anders) { zetUitslag(null); zetFout(''); return; }
    const stop = new AbortController(), t = setTimeout(() => {
      zetKijkt(true);
      api<BladUitslag>('/wiki/pagina', { body: blad({ proef: true }), signal: stop.signal }).then(u => {
        zetUitslag(u); zetFout('');
        const m = new Map<string, Regeluitslag>(); zinnen.forEach((z, i) => { if (u.regels[i]) m.set(sleutelVan(z), u.regels[i]); });
        view.current?.dispatch(view.current.state.tr.setMeta(NAKIJK, m).setMeta('addToHistory', false));
      }, e => { if (!stop.signal.aborted) zetFout((e as Error).message); }).finally(() => { if (!stop.signal.aborted) zetKijkt(false); });
    }, 700);
    return () => { clearTimeout(t); stop.abort(); };
  }, [blad, anders]); // eslint-disable-line react-hooks/exhaustive-deps

  const doe = (c: Command) => { const v = view.current; if (v) { c(v.state, v.dispatch, v); v.focus(); } };
  const ga = (z: Bewering) => { const v = view.current; if (!v) return; v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(Math.min(z.van + 1, z.tot)))).scrollIntoView()); v.focus(); (v.domAtPos(z.van).node.parentElement ?? v.dom).scrollIntoView({ block: 'center' }); };
  /** Met `verder` gaat de cursor terug naar de tekst, zodat doortypen meteen kan. Anders krijgt de tekst de cursor even, zodat die weer op de goede plek staat, en gaat hij terug naar de knop. */
  const wijzig = (z: Bewering, b: Partial<Bron>, verder = false) => { const v = view.current; if (!v) return; v.dispatch(zetBron(v.state, z, b)); const hier = document.activeElement as HTMLElement | null; v.focus(); if (!verder || !breed) hier?.focus({ preventScroll: true }); };
  const u = staat && NAKIJK.getState(staat), stuk = zinnen.filter(z => heeftBron(z) && u?.get(sleutelVan(z))?.ok === false), eerste = mist[0] ?? stuk[0];
  const legVoor = () => {
    if (!velden.titel.trim()) { document.getElementById('wiki-titel')?.focus(); return meld('Geef het artikel eerst een titel.'); }
    if (!anders) return meld('Er is nog niets veranderd.');
    if (!zinnen.length) { view.current?.focus(); return meld(artikel ? 'Zonder tekst blijft er geen artikel over. Onder de tekst kunt u voorstellen het weg te halen.' : 'Schrijf eerst een zin.'); }
    if (eerste) { ga(eerste); return meld(mist.length ? `${aantal(mist.length, 'zin mist', 'zinnen missen')} een bron.` : u!.get(sleutelVan(eerste))!.reden); }
    if (uitslag?.kop) return meld(uitslag.kop);
    zetVenster('voorleggen');
  };
  const opnieuw = () => { weggooien(); zetStaat(null); zetStart(null); zetBewaard(null); zetVelden(veldenVan(begin)); zetBasis(basisVan(artikel)); oud.current = artikel ?? LEEG_ARTIKEL; zetUitslag(null); zetRonde(r => r + 1); };

  /** Een ander veranderde dezelfde zin. De schrijver kiest welke tekst blijft; daarna klopt de basis weer. */
  const botsing = async (z: Bewering, houd: boolean) => {
    const id = z.bron?.attrs.plek; if (!id) return;
    try {
      const vers = await api<WikiAntwoord>('/wiki'), v = view.current, daar = zoekZin(vers, id), n = v && zinnenIn(v.state.doc).find(x => x.bron?.attrs.plek === id); if (!v || !n) return;
      zetBasis(b => { const zs = { ...b.zinnen }; if (daar) zs[id] = daar.z.hash; else delete zs[id]; return { ...b, zinnen: zs }; });
      if (houd) { if (!daar) v.dispatch(zetBron(v.state, n, { plek: null })); }
      else if (!daar) v.dispatch(haalWeg(v.state, n));
      else v.dispatch(v.state.tr.replaceWith(n.van, n.tot, [...tekstNodes(daar.z.ruw), N.bron.create({ plek: id, claims: daar.z.claims, citaten: [], eigen: daar.z.eigen, reeks: daar.z.reeks })]));
      void ververs();
    } catch (e) { meld((e as Error).message); }
  };
  const kopHouden = async () => { try { const vers = await api<WikiAntwoord>('/wiki'), a = vers.paginas.find(p => p.id === artikel?.id); if (a) zetBasis(b => ({ ...b, kop: a.hash })); void ververs(); } catch (e) { meld((e as Error).message); } };

  // ---- Voorstellen bij [[ en /
  const sug = staat ? SUGGESTIE.getState(staat)?.nu : null, [keus, zetKeus] = useState(0), sugSleutel = sug ? `${sug.soort}${sug.vraag}` : '';
  useEffect(() => zetKeus(0), [sugSleutel]);
  const weg = (c: Command): Command => (s, d, v) => { if (d && sug) d(s.tr.delete(sug.van, sug.tot)); return v ? c(v.state, v.dispatch, v) : false; };
  const punten: MenuPunt[] = !sug ? [] : sug.soort === 'doel'
    ? doelen(w, sug.vraag, artikel?.id).map(d => ({ id: d.id, naam: d.titel, uitleg: d.uitleg, kies: () => doe((s, disp) => { disp?.(s.tr.replaceWith(sug.van, sug.tot, schema.text(d.titel, [M.doel.create({ doel: d.id })])).removeStoredMark(M.doel)); return true; }) }))
    : ([['Kop', 'Een nieuw onderdeel', blok(N.kop, { niveau: 2 })], ['Tussenkop', 'Binnen een onderdeel', blok(N.kop, { niveau: 3 })], ['Opsomming', 'Punten onder elkaar', blok(N.punt)], ['Nummers', 'Stappen op volgorde', blok(N.nummer)], ['Tabel', 'Rijen en kolommen', tabel]] as [string, string, Command][]).filter(([n]) => n.toLowerCase().startsWith(sug.vraag.toLowerCase())).map(([naam, uitleg, c]) => ({ id: naam, naam, uitleg, kies: () => doe(weg(c)) }));
  const gekozen = punten.length ? `wiki-menu-${Math.min(keus, punten.length - 1)}` : null;
  useEffect(() => { const d = view.current?.dom; if (!d) return; if (gekozen) { d.setAttribute('aria-controls', 'wiki-menu'); d.setAttribute('aria-activedescendant', gekozen); } else { d.removeAttribute('aria-controls'); d.removeAttribute('aria-activedescendant'); } }, [gekozen]);
  roep.current = {
    toets: e => {
      if (e.key === 'Escape') { const v = view.current!; v.dispatch(v.state.tr.setMeta(SUGGESTIE, 'dicht')); return true; }
      if (!punten.length) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { zetKeus(k => (k + (e.key === 'ArrowDown' ? 1 : punten.length - 1)) % punten.length); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { punten[Math.min(keus, punten.length - 1)].kies(); return true; }
      return false;
    },
    verwijs: () => zetVenster('verwijzing'), bron: () => vraagBron(), klaar: legVoor, open: () => { if (!breed) zetVenster('bron'); },
  };
  function vraagBron() {
    if (!hier) return meld('Schrijf eerst de zin. Zet daarna de cursor erin.');
    if (hier.bron?.attrs.reeks) return meld('Dit getal telt de graaf zelf. Er hoort geen citaat bij.');
    zetZoekt(true); if (!breed) zetVenster('bron');
  }
  useEffect(() => zetZoekt(false), [hier?.bron?.pos === undefined ? hier?.van : hier.bron.attrs.plek ?? hier.van]); // eslint-disable-line react-hooks/exhaustive-deps

  const wacht = anders && !fout && (kijkt || !uitslag);
  const plaatsSug = sug && view.current ? view.current.coordsAtPos(sug.van) : null, status = !anders ? 'Nog niets veranderd' : fout ? fout : wacht || !uitslag ? 'Nakijken' : mist.length ? `${aantal(mist.length, 'zin mist', 'zinnen missen')} een bron` : stuk.length ? `${aantal(stuk.length, 'zin klopt', 'zinnen kloppen')} nog niet` : uitslag.kop || `Nagekeken: ${telt(uitslag.telling)}`;
  const paneel = staat && <Paneel key={wat} zin={hier} zoekTekst={hier && losseZin(staat.doc, hier, staat.selection.from).tekst} uitslag={hier && u?.get(sleutelVan(hier))} artikel={nu} zoekt={zoekt} zetZoekt={zetZoekt} wijzig={wijzig} haalWeg={z => { const v = view.current; if (v) v.dispatch(haalWeg(v.state, z)); }} botsing={botsing} mist={mist} stuk={stuk} redenVan={z => u?.get(sleutelVan(z))?.reden ?? ''} ga={ga} gebleven={uitslag?.gebleven ?? []} />;
  return (
    <div ref={buiten} className="flex flex-col gap-4">
      <div className="kamer-kop">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="mr-auto text-[15px] font-semibold">{kop}</h2>
          <p role="status" className={cn('flex items-center gap-1.5 text-[13px] text-cine-fg-3', anders && !wacht && (mist.length || stuk.length || uitslag?.kop) && 'text-cine-warning', fout && 'text-cine-negative')}>{wacht && <LoaderCircle size={14} className="draai" aria-hidden="true" />}{status}{eerste && !wacht && anders && <button type="button" className="tekstknop" onClick={() => ga(eerste)}>Ga erheen</button>}</p>
          <LinkKnop soort="kaal" href={artikel ? tabHref(artikel.id) : wikiHref()}><ArrowLeft aria-hidden="true" />Terug</LinkKnop><Btn soort="hoofd" onClick={legVoor}>Leg voor</Btn>
        </div>
        {staat && <Balk s={staat} doe={doe} verwijs={() => zetVenster('verwijzing')} bron={vraagBron} />}
      </div>
      {start && <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] border border-cine-line bg-cine-surface px-4 py-2.5 text-[14px]">U gaat verder met uw concept van {tijdstip(start.op)}. <button type="button" className="tekstknop" onClick={opnieuw}>{artikel ? 'Gooi het weg en begin met de tekst van nu' : 'Gooi het weg en begin opnieuw'}</button></p>}
      <div className={cn('grid items-start gap-6', breed && 'grid-cols-[minmax(0,1fr)_minmax(300px,350px)]')}>
        <div className="min-w-0"><Kopvelden velden={velden} zet={zetVelden} fout={uitslag?.kop && !uitslag.kop.startsWith('Geef') ? uitslag.kop : ''} houd={uitslag?.kop.startsWith('Iemand anders') ? kopHouden : undefined} focus={!artikel && !velden.titel} />
          <div ref={kader} className="kamer-blad" />
          <p className="mt-3 text-[13px] text-cine-fg-3">{bewaard === '' ? 'Uw concept past niet in de opslag van deze browser. Leg het voor, of kopieer de tekst.' : bewaard ? <>Uw concept staat op dit apparaat, bewaard op {tijdstip(bewaard)}.</> : 'Wat u typt, blijft als concept op dit apparaat staan.'}{artikel && <> <button type="button" className="tekstknop" onClick={() => zetVenster('weg')}>Stel voor dit artikel weg te halen</button></>}</p></div>
        {breed && <aside className="sticky top-[168px] max-h-[calc(100dvh-184px)] overflow-y-auto [scrollbar-width:thin]">{paneel}</aside>}
      </div>
      {!breed && !venster && <div className="border-t border-cine-line pt-4">{paneel}</div>}
      {sug && plaatsSug && punten.length > 0 && createPortal(<Menu punten={punten} keus={Math.min(keus, punten.length - 1)} plek={plaatsSug} naam={sug.soort === 'doel' ? 'Verwijs naar een artikel' : 'Voeg in'} />, kader.current?.closest<HTMLElement>('.wiki') ?? document.body)}
      {venster === 'bron' && !breed && <Dialoog titel="Bron bij deze zin" sluit={() => zetVenster(null)}>{paneel}</Dialoog>}
      {venster === 'verwijzing' && staat && <Dialoog titel="Verwijs naar een artikel" sluit={() => { zetVenster(null); view.current?.focus(); }}><Doelkiezer eigen={artikel?.id} begin={staat.selection.empty ? '' : staat.doc.textBetween(staat.selection.from, staat.selection.to, ' ')} huidig={verwijzingBij(staat)?.doel} haalWeg={() => { const x = verwijzingBij(staat); zetVenster(null); if (x) doe((s, d) => { d?.(s.tr.removeMark(x.van, x.tot, M.doel)); return true; }); }}
        kies={d => { zetVenster(null); doe((s, disp) => { const x = verwijzingBij(s), { from, to, empty } = s.selection, m = M.doel.create({ doel: d.id }); disp?.(x ? s.tr.addMark(x.van, x.tot, m) : empty ? s.tr.replaceSelectionWith(schema.text(d.titel, [m]), false).removeStoredMark(M.doel) : s.tr.addMark(from, to, m)); return true; }); }} /></Dialoog>}
      {venster === 'voorleggen' && <Voorleggen nieuw={!artikel} van={oud.current} naar={nu} reden={eersteReden} telling={uitslag ? telt(uitslag.telling) : ''} klaar={uitslag?.ok === true && !kijkt} sluit={() => zetVenster(null)}
        stuur={async reden => { const r = await api<BladUitslag>('/wiki/pagina', { body: blad({ reden, ...(vervangt ? { vervangt } : {}) }) }); weggooien(); await ververs().catch(() => {}); meld(r.let_op ?? 'Voorgelegd. Een beoordelaar beslist wat op de pagina komt.'); navigate(wikiHref('beoordelen', { voorstel: r.id ?? undefined, beeld: 'pagina' })); }} />}
      {venster === 'weg' && artikel && <Weghalen titel={artikel.titel} sluit={() => zetVenster(null)} stuur={async reden => { const r = await api<BladUitslag>('/wiki/pagina', { body: { ...blad(), secties: [], basis: basisVan(w.paginas.find(p => p.id === artikel.id)), weg: true, reden } }); weggooien(); await ververs().catch(() => {}); meld('Voorgelegd. Het artikel blijft staan tot een beoordelaar dit goedkeurt.'); navigate(wikiHref('beoordelen', { voorstel: r.id ?? undefined })); }} />}
    </div>
  );
}

function Balk({ s, doe, verwijs, bron }: { s: EditorState; doe: (c: Command) => void; verwijs: () => void; bron: () => void }) {
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent), t = (x: string) => (mac ? x.replace('Ctrl+', '⌘').replace('Alt+', '⌥') : x);
  const K = ({ naam, toets, aan, uit, op, children, tekst }: { naam: string; toets?: string; aan?: boolean; uit?: boolean; op: () => void; children: ReactNode; tekst?: string }) => <button type="button" aria-label={tekst ? undefined : naam} title={`${naam}${toets ? ` (${t(toets)})` : ''}`} aria-pressed={aan} disabled={uit} onMouseDown={e => e.preventDefault()} onClick={op} className={cn('balkknop', tekst && 'met-tekst')}>{children}{tekst}</button>;
  const streep = <span className="mx-1 h-5 w-px shrink-0 bg-cine-line" aria-hidden="true" />, inTabel = isInTable(s), B = ({ naam, type, niveau, toets, children }: { naam: string; type: (typeof N)[string]; niveau?: number; toets: string; children: ReactNode }) => <K naam={naam} toets={toets} aan={isBlok(s, type, niveau ? { niveau } : undefined)} uit={inTabel} op={() => doe(isBlok(s, type, niveau ? { niveau } : undefined) ? blok(N.alinea) : blok(type, niveau ? { niveau } : undefined))}>{children}</K>;
  return (
    <div role="toolbar" aria-label="Opmaak" className="kamer-balk">
      <K naam="Ongedaan maken" toets="Ctrl+Z" uit={!undoDepth(s)} op={() => doe(undo)}><Undo2 aria-hidden="true" /></K><K naam="Opnieuw" toets="Ctrl+Shift+Z" uit={!redoDepth(s)} op={() => doe(redo)}><Redo2 aria-hidden="true" /></K>{streep}
      <B naam="Gewone tekst" type={N.alinea} toets="Ctrl+Alt+0"><Pilcrow aria-hidden="true" /></B><B naam="Kop" type={N.kop} niveau={2} toets="Ctrl+Alt+2"><Heading2 aria-hidden="true" /></B><B naam="Tussenkop" type={N.kop} niveau={3} toets="Ctrl+Alt+3"><Heading3 aria-hidden="true" /></B><B naam="Opsomming" type={N.punt} toets="Ctrl+Shift+8"><List aria-hidden="true" /></B><B naam="Genummerde lijst" type={N.nummer} toets="Ctrl+Shift+7"><ListOrdered aria-hidden="true" /></B><K naam="Tabel" uit={inTabel} op={() => doe(tabel)}><Table aria-hidden="true" /></K>{streep}
      <K naam="Vet" toets="Ctrl+B" aan={heeftMerk(s, M.vet)} op={() => doe(toggleMark(M.vet))}><Bold aria-hidden="true" /></K><K naam="Cursief" toets="Ctrl+I" aan={heeftMerk(s, M.cursief)} op={() => doe(toggleMark(M.cursief))}><Italic aria-hidden="true" /></K>{streep}
      <K naam="Verwijzing naar een artikel" toets="Ctrl+K" aan={!!verwijzingBij(s)} op={verwijs} tekst="Verwijzing"><Link2 aria-hidden="true" /></K><K naam="Bron bij deze zin" toets="Ctrl+Alt+F" op={bron} tekst="Bron"><Quote aria-hidden="true" /></K>{streep}
      <K naam="Blok omhoog" toets="Alt+↑" op={() => doe(schuif(-1))}><ArrowUp aria-hidden="true" /></K><K naam="Blok omlaag" toets="Alt+↓" op={() => doe(schuif(1))}><ArrowDown aria-hidden="true" /></K>
      {inTabel && <>{streep}{([['Rij erbij', addRowAfter], ['Kolom erbij', addColumnAfter], ['Rij weg', deleteRow], ['Kolom weg', deleteColumn], ['Koprij', toggleHeaderRow], ['Tabel weg', deleteTable]] as [string, Command][]).map(([naam, c]) => <K key={naam} naam={naam} op={() => doe(c)} tekst={naam}>{null}</K>)}</>}
    </div>
  );
}

function Kopvelden({ velden, zet, fout, houd, focus }: { velden: Velden; zet: (f: (v: Velden) => Velden) => void; fout: string; houd?: () => void; focus: boolean }) {
  const { w } = useWiki(), soorten = [...new Set(['Begrip', 'Techniek', 'Project', 'Organisatie', 'Methode', ...w.paginas.map(p => p.type).filter(Boolean)])], cats = [...new Set(w.paginas.flatMap(p => p.categorieen))], groei = (e: HTMLTextAreaElement | null) => { if (e) { e.style.height = 'auto'; e.style.height = `${e.scrollHeight}px`; } };
  return (
    <div className="kamer-velden">
      <label><span className="sr-only">Titel</span><input id="wiki-titel" autoFocus={focus} maxLength={160} placeholder="Titel van het artikel" value={velden.titel} onChange={e => { const titel = e.target.value; zet(v => ({ ...v, titel })); }} className="font-disp" /></label>
      <label><span className="sr-only">Samenvatting</span><textarea ref={groei} rows={1} maxLength={600} placeholder="Waar gaat het over, in een of twee zinnen" value={velden.beschrijving} onChange={e => { groei(e.target); const beschrijving = e.target.value.replace(/\n/g, ' '); zet(v => ({ ...v, beschrijving })); }} /></label>
      {fout && <p role="alert" className="text-[13.5px] text-cine-negative">{fout} {houd && <button type="button" className="tekstknop" onClick={houd}>Houd mijn titel, samenvatting en koppen</button>}</p>}
      <details open={focus || undefined}><summary>Soort, categorieën en andere namen</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="veld">Soort<input className={invoer} list="wiki-soorten" maxLength={60} value={velden.type} onChange={e => { const type = e.target.value; zet(v => ({ ...v, type })); }} /><datalist id="wiki-soorten">{soorten.map(s => <option key={s} value={s} />)}</datalist></label>
          <Namen label="Categorieën" waarde={velden.categorieen} zet={categorieen => zet(v => ({ ...v, categorieen }))} keuzes={cats} /><div className="sm:col-span-2"><Namen label="Andere namen, zoals een afkorting" waarde={velden.andere_namen} zet={andere_namen => zet(v => ({ ...v, andere_namen }))} /></div></div></details>
    </div>
  );
}
/** Een paar losse namen. Enter of een komma voegt toe, Backspace haalt de laatste weg. */
function Namen({ label, waarde, zet, keuzes = [] }: { label: string; waarde: string[]; zet: (l: string[]) => void; keuzes?: string[] }) {
  const [t, zetT] = useState(''), id = `namen-${label.slice(0, 5)}`, erbij = () => { const x = t.replace(/[;,]/g, ' ').replace(/\s+/g, ' ').trim(); zetT(''); if (x && waarde.length < 12 && !waarde.some(y => y.toLowerCase() === x.toLowerCase())) zet([...waarde, x]); };
  return (
    <div className="veld"><label htmlFor={id}>{label}</label>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-[8px] border border-cine-line-strong bg-cine-surface px-2 py-1 focus-within:border-cine-accent focus-within:ring-2 focus-within:ring-cine-accent/30">{waarde.map(x => <span key={x} className="chip flex items-center gap-1 py-0! pr-1!">{x}<button type="button" className="grid size-6 cursor-pointer place-items-center rounded-[4px] text-cine-fg-3 hover:text-cine-fg" aria-label={`Haal ${x} weg`} onClick={() => zet(waarde.filter(y => y !== x))}>×</button></span>)}
        <input id={id} list={keuzes.length ? `${id}-lijst` : undefined} maxLength={80} value={t} className="min-w-[90px] flex-1 border-0 bg-transparent py-1 outline-none!" onChange={e => zetT(e.target.value)} onBlur={erbij} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ',' || e.key === ';') && t.trim()) { e.preventDefault(); erbij(); } else if (e.key === 'Backspace' && !t && waarde.length) zet(waarde.slice(0, -1)); }} />{keuzes.length > 0 && <datalist id={`${id}-lijst`}>{keuzes.filter(k => !waarde.includes(k)).map(k => <option key={k} value={k} />)}</datalist>}</div></div>
  );
}

function Verstuurvorm({ knop, bezigTekst, label, eerste = '', verplicht = false, kan = true, stuur, sluit }: { knop: string; bezigTekst: string; label: string; eerste?: string; verplicht?: boolean; kan?: boolean; stuur: (reden: string) => Promise<void>; sluit: () => void }) {
  const [reden, zet] = useState(eerste), [bezig, zetB] = useState(false), [fout, zetF] = useState('');
  return (
    <form className="flex flex-col gap-3" onSubmit={async e => { e.preventDefault(); if (bezig || !kan) return; if (verplicht && !reden.trim()) return zetF('Schrijf eerst een reden.'); zetB(true); zetF(''); try { await stuur(reden.trim()); } catch (x) { zetF((x as Error).message); zetB(false); } }}>
      <label className="veld">{label}<textarea className={vak} rows={2} maxLength={300} value={reden} autoFocus onChange={e => zet(e.target.value)} /></label>
      {fout && <p role="alert" className="text-[14px] text-cine-negative">{fout}</p>}
      <div className="flex flex-wrap items-center gap-2"><Btn type="submit" soort="hoofd" disabled={bezig || !kan}>{bezig && <LoaderCircle className="draai" aria-hidden="true" />}{bezig ? bezigTekst : knop}</Btn><Btn disabled={bezig} onClick={sluit}>Verder schrijven</Btn></div>
    </form>
  );
}
function Voorleggen({ nieuw, van, naar, telling, reden, klaar, stuur, sluit }: { nieuw: boolean; van: Artikel; naar: Artikel; telling: string; reden: string; klaar: boolean; stuur: (reden: string) => Promise<void>; sluit: () => void }) {
  return (
    <Dialoog titel={nieuw ? 'Leg dit artikel voor' : 'Leg uw wijzigingen voor'} sluit={sluit}>
      <p className="text-[14px] text-cine-fg-2">De keurder leest elke nieuwe zin naast haar citaat. Daarna beslist een beoordelaar. Tot die tijd verandert de pagina niet.</p>
      <Verstuurvorm label={nieuw ? 'Toelichting voor de beoordelaar (mag leeg)' : 'Wat hebt u veranderd, en waarom? (mag leeg)'} eerste={reden} knop="Leg voor" bezigTekst="De keurder leest mee" kan={klaar} stuur={stuur} sluit={sluit} />
      <details open={!nieuw}><summary>Wat er verandert: {telling}</summary><div className="mt-3 max-h-[42dvh] overflow-y-auto pr-1"><Verschillijst van={van} naar={naar} namen={['Nu', 'Straks']} /></div></details>
    </Dialoog>
  );
}
const Weghalen = ({ titel, stuur, sluit }: { titel: string; stuur: (reden: string) => Promise<void>; sluit: () => void }) => <Dialoog titel={`“${titel}” weghalen`} sluit={sluit}><p className="text-[14px] text-cine-fg-2">Het artikel, zijn zinnen en zijn verbanden gaan van de wiki zodra een beoordelaar dit goedkeurt. De geschiedenis blijft bewaard, en terugzetten kan altijd.</p><Verstuurvorm label="Waarom moet dit artikel weg?" verplicht knop="Stel voor het weg te halen" bezigTekst="Vastleggen" stuur={stuur} sluit={sluit} /></Dialoog>;
