// Van openbare pagina tot antwoord: de weg die elk gegeven aflegt, met wat Scholar er wel en niet van weet.
import { Route } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LineageGraph, LineageLegend, type LineageGraphHandle, type LineageNode } from '@indentia/ui/ops/cinematic/lineage';
import { Band } from '../band.tsx';
import type { GraafStatus, Herkomst, IngestStatus, Vergelijking, WerkKort } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { datumKort, EXPLAINER, getal, Haal, Uit, useTitel } from '../delen.tsx';
import { href, werkHref } from '../router.ts';
import { useAccount, useSessie, useWaarheen } from '../sessie.ts';
import type { TermCijfers } from '../termen.tsx';
import { cn, Kop, LinkKnop, Vlak } from '../ui.tsx';
import { BELEMMERING } from './werk.tsx';

type Antwoord = Herkomst & { documenten: number; versie: string; image: string; graaf: GraafStatus; /** Alleen als er een berichtenbus is ingesteld. */ ingest?: IngestStatus; uitgelezen: TermCijfers; vergeleken: (WerkKort & { vergelijking: Vergelijking })[] };
export function HerkomstPagina() {
  useTitel('Herkomst');
  return <Haal staat={useApi<Antwoord>('/herkomst')} wat="Herkomst laden">{d => <Inhoud d={d} />}</Haal>;
}

const LAAG = { brons: ['Brons: zoals opgehaald', '#8a5a33'], zilver: ['Zilver: gelezen tekst', '#58697b'], goud: ['Goud: wat u ziet', '#86660f'], graaf: ['Graaf en zoeken', '#1a659f'] } as const;
interface Stap { id: string; laag: keyof typeof LAAG; naam: string; x: number; y: number; titel: string; tekst: ReactNode }
const PIJL: [string, string][] = [['tno', 'publicaties'], ['marin', 'publicaties'], ['nlr', 'publicaties'], ['tno', 'pdf'], ['marin', 'pdf'], ['nlr', 'pdf'], ['pdf', 'tekst'], ['tekst', 'lexicon'], ['tekst', 'uitspraken'], ['publicaties', 'uitspraken'], ['lexicon', 'begrippen'], ['lexicon', 'metadata'], ['publicaties', 'metadata'], ['uitspraken', 'bewijs'], ['publicaties', 'graaf'], ['begrippen', 'graaf'], ['metadata', 'graaf'], ['bewijs', 'graaf'], ['publicaties', 'index'], ['tekst', 'index']];

function stappen(d: Antwoord): Stap[] {
  const b = (id: string) => d.brons.find(x => x.bron === id)!, u = d.uitgelezen, z = d.zilver;
  const bron = (id: string, naam: string, y: number): Stap => ({ id, laag: 'brons', naam, x: 0, y, titel: b(id).naam, tekst: <><p>{getal(b(id).regels)} records, opgehaald via {b(id).wijze}. Ze zijn bewaard zoals ze binnenkwamen, zodat elke bewerking over te doen is.</p><dl className="feiten"><dt>Adres</dt><dd><Uit naar={b(id).adres}>{b(id).adres.replace('https://', '')}</Uit></dd><dt>Controlegetal</dt><dd><code title={b(id).sha256}>{b(id).sha256.slice(0, 24)}…</code></dd></dl></> });
  return [
    bron('tno', 'TNO', 0), bron('marin', 'MARIN', 52), bron('nlr', 'NLR', 104),
    { id: 'pdf', laag: 'brons', naam: `${z.pdfs} rapporten als PDF`, x: 118, y: 176, titel: 'De rapporten zelf', tekst: <p>Van {z.pdfs} rapporten is de hele PDF gelezen. Scholar geeft de PDF zelf niet: een link brengt u naar de goede pagina bij het instituut.{d.documenten ? <> De tekst die Docling ervan maakte, leest u wel hier, ook in de DocLang Viewer.</> : null}</p> },
    { id: 'tekst', laag: 'zilver', naam: 'Tekst per pagina', x: 316, y: 176, titel: 'Tekst per pagina', tekst: <><p>Samen {getal(z.paginas)} pagina’s. {getal(z.verschovenPaginas)} daarvan waren onleesbaar: het lettertype ontbreekt in de PDF, en dan staat er “5DSSRUW” in plaats van “Rapport”. Die zijn hersteld met een vervangend lettertype.</p><p>{z.zonderTekstlaag.length === 1 ? 'Eén rapport heeft' : `${z.zonderTekstlaag.length} rapporten hebben`} geen leesbare tekst: {z.zonderTekstlaag.map(id => <a key={id} href={werkHref(id)}>{d.vergeleken.find(w => w.id === id)?.nummer ?? id}</a>)}.</p></> },
    { id: 'publicaties', laag: 'goud', naam: `${getal(d.goud.werken)} publicaties`, x: 316, y: 40, titel: 'Publicaties', tekst: <p>{getal(d.goud.werken)} publicaties met dezelfde velden, waarvan {getal(d.goud.samenvattingen)} met samenvatting. Dezelfde titel bij twee instituten staat als andere versie bij elkaar.</p> },
    { id: 'lexicon', laag: 'zilver', naam: 'Indentia Lexicon', x: 496, y: 224, titel: 'Indentia Lexicon', tekst: <><p>Lexicon leest de rapporten met een taalmodel en geeft begrippen, omschrijvingen en velden terug. Scholar zoekt elk citaat op in de pagina. Wat daar niet staat, vervalt.</p><p><a href="#lexicon">Zo leest Lexicon</a></p></> },
    { id: 'uitspraken', laag: 'goud', naam: `${getal(d.goud.uitspraken)} uitspraken`, x: 496, y: 112, titel: 'Uitspraken', tekst: <p>Zinnen die iets beweren, letterlijk overgenomen met hun pagina. De computer koos ze op signaalwoorden, zonder taalmodel. Niemand heeft ze beoordeeld.</p> },
    { id: 'begrippen', laag: 'goud', naam: `${getal(u.termen)} begrippen`, x: 668, y: 200, titel: 'Begrippen en definities', tekst: <p>{getal(u.termen)} begrippen uit {u.rapporten} rapporten. Bij {u.letterlijk} geeft een rapport zelf de definitie; de andere omschrijvingen zijn van het taalmodel. <a href={href('/begrippen')}>Bekijk de begrippen</a></p> },
    { id: 'metadata', laag: 'goud', naam: `${getal(u.velden)} velden`, x: 668, y: 252, titel: 'Metadata', tekst: <p>{getal(u.velden)} velden van het titelblad, vergeleken met de site van het instituut. <a href={href('/metadata')}>Bekijk de metadata</a></p> },
    { id: 'bewijs', laag: 'goud', naam: `${d.goud.stellingen} stellingen`, x: 668, y: 112, titel: 'Stellingen met bewijs', tekst: <p>{d.goud.bewijs} bewijsstukken bij {d.goud.stellingen} stellingen, gekozen door de redactie met hulp van AI. {d.goud.citatenGecontroleerd} redactionele citaten zijn letterlijk vergeleken met de genoemde pagina. Klopt er één niet, dan gaat de nieuwe versie van Scholar niet door.</p> },
    { id: 'graaf', laag: 'graaf', naam: 'IndentiaGraph', x: 850, y: 140, titel: 'De graaf', tekst: <p>{d.graaf.staat === 'gereed' && `${getal(d.graaf.triples)} feiten in een eigen IndentiaGraph. `}{d.graaf.melding} {d.graaf.staat === 'gereed' && <a href={href('/ontologie')}>Stel er zelf een vraag aan</a>}</p> },
    { id: 'index', laag: 'graaf', naam: 'Woordindex', x: 850, y: 40, titel: 'De woordindex', tekst: <p>Hiermee zoekt Scholar. Titel, samenvatting en de volledige tekst van de gelezen rapporten tellen mee, in het Nederlands en het Engels door elkaar.</p> },
  ];
}

function Weg({ d }: { d: Antwoord }) {
  const l = useMemo(() => stappen(d), [d]), [kies, zet] = useState<string>('lexicon'), nu = l.find(s => s.id === kies) ?? l[0], doos = useRef<HTMLDivElement>(null), greep = useRef<LineageGraphHandle>(null);
  useEffect(() => {
    const e = doos.current!, pas = () => greep.current?.fit(), ro = new ResizeObserver(pas);
    // De tekening zoomt op het scrolwiel. Hier moet de pagina gewoon doorscrollen; zoomen kan met + en −.
    const stop = (x: WheelEvent) => x.stopPropagation();
    ro.observe(e); e.addEventListener('wheel', stop, { capture: true }); pas();
    return () => { ro.disconnect(); e.removeEventListener('wheel', stop, { capture: true }); };
  }, []);
  const nodes: LineageNode[] = l.map(s => ({ id: s.id, label: s.naam, tone: LAAG[s.laag][1], x: s.x, y: s.y }));
  return (
    <>
      <div className="hidden overflow-hidden rounded-[12px] border border-cine-line bg-cine-surface min-[1180px]:block">
        <div ref={doos} className="relative h-[360px] border-b border-cine-line bg-cine-bg"><LineageGraph className="size-full" nodes={nodes} edges={PIJL.map(([from, to]) => ({ from, to }))} selectedId={kies} onSelect={id => id && zet(id)} animateEdges controlRef={greep} fitInsets={{ top: 26, right: 26, bottom: 26, left: 26 }} maxFitScale={1.45} label="De weg van bron tot antwoord. Kies een stap voor uitleg." /></div>
        <div className="grid gap-x-8 gap-y-4 p-5 lg:grid-cols-[minmax(0,1fr)_290px]"><div aria-live="polite" className="flex max-w-[76ch] flex-col gap-2 text-[14.5px] leading-relaxed text-cine-fg-2"><h3 className="text-[16px] font-semibold text-cine-fg">{nu.titel}</h3>{nu.tekst}</div>
          <LineageLegend columns={1} items={(Object.keys(LAAG) as (keyof typeof LAAG)[]).map(k => ({ id: k, label: LAAG[k][0], tone: LAAG[k][1] }))} className="self-start text-[13px]" /></div>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2 min-[1180px]:hidden">{l.map(s => <li key={s.id}><Vlak className="flex flex-col gap-1.5 text-[14px]"><p className="flex items-center gap-2 text-[12.5px] text-cine-fg-3"><span className="size-2.5 rounded-[3px]" style={{ background: LAAG[s.laag][1] }} />{LAAG[s.laag][0]}</p><h3>{s.titel}</h3>{s.tekst}</Vlak></li>)}</ol>
    </>
  );
}

const REDEN: Record<string, string> = { rechten: 'niet voor iedereen te lezen', vorm: 'geen bruikbaar bericht', titel: 'zonder titel', vol: 'er is geen plaats meer', tekst_elders: 'de tekst staat in een opslag die niet is ingesteld', tekst_weg: 'de tekst stond niet meer in de opslag', tekst_verwijzing: 'de verwijzing naar de tekst klopt niet' };
/** Wat er via de berichtenbus binnenkwam. De tellers beginnen bij elke start van de server opnieuw. */
function Binnen({ i }: { i: IngestStatus }) {
  const redenen = Object.entries(i.redenen), n = (k: string) => i.tellers[k] ?? 0;
  return (
    <Vlak id="binnengekomen"><Kop onder={i.verbonden ? 'Er is verbinding met de berichtenbus. Een nieuw document staat binnen een halve minuut in Scholar.' : 'Er is nu geen verbinding met de berichtenbus. Wat er al is, blijft staan; nieuwe documenten volgen zodra de verbinding terug is.'}>Binnengekomen uit {i.naam}</Kop>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
        <div><p className="mb-2 text-[14.5px] text-cine-fg-2"><strong className="font-semibold text-cine-fg">{getal(i.aantal)}</strong> van hooguit {getal(i.max)} documenten{i.laatst ? `. Laatste bericht op ${new Date(i.laatst).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short' })}` : ''}.</p>
          <ul className="lijst"><li>{i.alles ? 'Alle documenten komen erin, ongeacht wie ze bij de bron mag lezen.' : 'Alleen documenten die bij de bron voor iedereen te lezen zijn, komen erin. Vervalt dat, of verdwijnt een document bij de bron, dan verdwijnt het hier ook.'} Krijgt een document daar een andere titel of andere gegevens, dan neemt Scholar die over.</li>
            <li>Sinds de start van de server: {getal(n('nieuw'))} nieuw, {getal(n('bijgewerkt'))} bijgewerkt, {getal(n('ingetrokken'))} ingetrokken en {getal(n('geweigerd'))} geweigerd.</li>
            {i.onder > 0 && <li>{i.onder === 1 ? 'Eén document is' : `${getal(i.onder)} documenten zijn`} de tekst van een publicatie die al in de vaste verzameling zat. De tekst staat bij die publicatie.</li>}
            {redenen.length > 0 && <li>Geweigerd omdat: {redenen.map(([k, a]) => `${REDEN[k] ?? k} (${getal(a)})`).join(', ')}.</li>}
            {i.wacht > 0 && <li>{i.wacht === 1 ? 'Eén document ging' : `${getal(i.wacht)} documenten gingen`} bij de bron open voor iedereen, maar de tekst is hier nog niet. Die komt met het volgende volledige bericht.</li>}
            {i.dicht > 0 && <li>{i.dicht === 1 ? 'Eén besloten document ligt' : `${getal(i.dicht)} besloten documenten liggen`} klaar voor als dat verandert. Tot die tijd kan niemand ze hier vinden of lezen.</li>}</ul></div>
        {i.recent.length > 0 && <div><h3 className="mb-1.5 text-[14px] font-semibold text-cine-fg">Laatst binnengekomen</h3><ul className="flex flex-col gap-1.5 text-[14px]">{i.recent.map(r => <li key={r.id}><a href={werkHref(r.id)}>{r.titel}</a></li>)}</ul></div>}
      </div></Vlak>
  );
}

const Rij = ({ n, van, naam, toon }: { n: number; van: number; naam: string; toon?: string }) => <li><span>{naam}</span><span className="staaf"><i className={toon} style={{ width: `${van ? (n / van) * 100 : 0}%` }} /></span><b>{getal(n)} van {getal(van)}</b></li>;
function Inhoud({ d }: { d: Antwoord }) {
  const { eigenModel: eigen } = useSessie(), account = useAccount(), waarheen = useWaarheen();
  const n = d.vergeleken.length, met = (f: (v: Vergelijking) => boolean) => d.vergeleken.filter(w => f(w.vergelijking)).length, vrij = met(v => v.belemmeringen.length === 0), u = d.uitgelezen;
  const rijen: [string, number][] = [['Citatiegegevens voor zoekmachines', met(v => v.metatags)], ['PDF genoemd in die gegevens', met(v => v.pdfKoppeling)], ['PDF kleiner dan 5 MB', met(v => v.max5mb)], ['PDF met leesbare tekst', met(v => v.doorzoekbaar)], ['Robots.txt laat zoekmachines toe', met(v => v.robots)]];
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);
  return (
    <div className="flex flex-col gap-6">
      <Band icoon={Route} patroon="lucht" naam="herkomst" titel="Waar dit vandaan komt" rechts={<LinkKnop href={`${EXPLAINER}/van-bron-tot-antwoord/`} target="_blank" rel="noreferrer">Uitleg over deze weg</LinkKnop>}>{d.ingest ? `De vaste verzameling is terug te voeren op een openbare pagina of PDF van TNO, MARIN of NLR. Daarnaast komen er documenten binnen uit ${d.ingest.naam}.` : 'Alles in Scholar is terug te voeren op een openbare pagina of PDF van TNO, MARIN of NLR.'} Stand van {datumKort(d.versie)}.</Band>
      <Weg d={d} />
      {d.ingest && <Binnen i={d.ingest} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Vlak id="lexicon"><Kop onder={`Lexicon ${u.lexicon}, taalmodel “${u.model}”.`}>Zo leest Lexicon</Kop>
          <ul className="lijst"><li>Een taalmodel leest het rapport in stukken en wijst begrippen aan, met een omschrijving en een citaat. Het leest ook de velden op het titelblad.</li><li>Scholar zoekt elk citaat op in de tekst van de pagina en toont díe tekst. Staat een begrip nergens in het rapport, dan vervalt het.</li><li>Een zin heet pas een definitie als hij een vaste vorm heeft, zoals “… is een …” of “onder … wordt verstaan”. Zo worden er definities gemist, maar komt er weinig bij wat er geen is.</li><li>De omschrijving van het taalmodel is niet door een mens nagekeken. De zekerheid bij een veld is een cijfer dat het model zichzelf geeft. <a href={`${href('/zekerheid')}#metadata`}>Wat dat waard is</a></li></ul>
          <ul className="maat mt-4"><Rij naam="Begrippen met een definitie uit het rapport" n={u.letterlijk} van={u.termen} /><Rij naam="Begrippen in meer dan één rapport" n={u.meer} van={u.termen} /><Rij naam="Velden letterlijk teruggevonden" n={u.veldenLetterlijk} van={u.velden} /><Rij naam="Velden die de site niet noemt" n={u.alleenDocument} van={u.velden} /></ul></Vlak>
        <Vlak id="assistent"><Kop rechts={<LinkKnop soort="kaal" href={href('/assistent')}>Naar de assistent</LinkKnop>}>Zo werkt de assistent</Kop><ul className="lijst">
          <li>Uw vraag wordt eerst gesplitst in de feiten die nodig zijn, in het Nederlands en in het Engels. Scholar zoekt daarop in alle bladzijden van de gelezen rapporten, op woorden en op betekenis tegelijk, en geeft het taalmodel hele bladzijden te lezen.</li>
          <li>Daarna kiest het taalmodel wat er verder gezocht, geteld en getekend wordt. Het zoeken, tellen, rekenen en wegen doet Scholar zelf, met vaste regels.</li>
          <li>Een verwijzing blijft alleen staan als die bron in het gesprek echt is gelezen. Elk getal in een antwoord wordt teruggezocht in de gelezen gegevens. Wat niet klopt, staat onder het antwoord.</li>
          <li>Een tweede ronde legt elke zin naast zijn bron. Staat er te veel in dat de bron niet zegt, dan verbetert de assistent het antwoord één keer. Wat dan nog twijfelachtig is, krijgt een teken achter de zin. <a href={href('/zekerheid')}>Wat betekent zekerheid?</a></li>
          <li>Zet u een publicatie uit, dan komt die bij uw volgende vragen in dat gesprek niet meer in beeld, ook niet via een eerder antwoord.</li>
          <li>Cijfers in een grafiek komen uit een telling, een vraag aan de graaf of een letterlijk citaat. U kunt ze als tabel bekijken en ophalen.</li>
          <li>Een weergave op maat is code van het taalmodel. Die draait in een afgeschermd kader zonder netwerk en zonder toegang tot uw gegevens.</li>
          <li>Uw gesprekken en alles wat erin gemaakt is, ziet niemand anders. Bent u aangemeld, dan blijven ze bewaard bij {account} tot u ze verwijdert. Bent u niet aangemeld, dan horen ze bij deze browser en verdwijnen ze na 30 dagen zonder wijziging.</li>
          <li>Zonder aanmelden is er een grens aan het aantal vragen, per netwerk en voor alle bezoekers samen. Neemt u als aangemelde gebruiker een stelling over, dan ziet iedereen die bij Stellingen; uw naam ziet alleen wie is aangemeld.</li>
          <li>Uw vraag, eerdere antwoorden in het gesprek en de gelezen citaten gaan {waarheen}.{eigen ? '' : ' Zet er geen vertrouwelijke gegevens in.'}</li>
        </ul></Vlak>
        <Vlak id="samenvatten" className="lg:col-span-2"><Kop>Zo vat Scholar samen</Kop><ul className="lijst">
          <li>Een taalmodel haalde uit elk gelezen rapport kernpunten met een letterlijk citaat. De computer zocht elk citaat op in de pagina; wat er niet staat, vervalt. Citaten uit cijfertabellen tellen niet mee, omdat dan niet blijkt bij welke kolom een getal hoort.</li>
          <li>Voor een samenvatting krijgt het taalmodel alleen die kernpunten, of de samenvatting van de auteurs als de volledige tekst niet is gelezen. Is alleen de titel openbaar, dan doet de publicatie niet mee.</li>
          <li>Daarna leest een tweede ronde elke zin naast zijn citaten. Wat er niet uit volgt, vervalt. Wat er deels uit volgt, krijgt een waarschuwing. Er kunnen fouten overblijven: open bij iets belangrijks het citaat.</li>
          <li>Uw keuze en waar de samenvatting op moet letten gaan {waarheen}. <a href={href('/samenvatting')}>Maak een samenvatting</a></li></ul></Vlak>
        <Vlak id="vertalen" className="lg:col-span-2"><Kop>Zo vertaalt Scholar</Kop><ul className="lijst">
          <li>Een taalmodel vertaalt de tekst die u aanwijst. Vaste begrippen krijgen overal dezelfde vertaling.</li>
          <li>De computer controleert of alle getallen en verwijzingen er nog in staan. Klopt een getal niet, dan staat er “getallen nakijken” bij. Of de zin goed vertaald is, controleert niemand.</li>
          <li>Een vertaling is geen citaat. Zoeken, wegen en citeren gebruiken altijd het origineel, en dat is één klik weg.</li>
          <li>De tekst gaat {waarheen}, ook als hij uit uw eigen document komt. Alleen vertalingen van openbare teksten blijven bewaard.</li>
        </ul></Vlak>
      </div>
      <Vlak><Kop onder={`Nagelopen op ${datumKort(d.vergelijking.datum)}: voldoen de rapporten aan wat Google Scholar zelf van een website vraagt? Of een rapport er echt in staat, is niet geautomatiseerd nagegaan; dat verbiedt Google.`}>Vergeleken met Google Scholar</Kop>
        <p className="mb-3 text-[14.5px] text-cine-fg-2">Bij <strong className="font-semibold text-cine-fg">{vrij} van de {n}</strong> rapporten staat niets in de weg.</p>
        <ul className="maat max-w-[820px]">{rijen.map(([naam, x]) => <Rij key={naam} naam={naam} n={x} van={n} />)}</ul>
        <details className="mt-4"><summary>Alle {n} rapporten</summary><div className="tabel-rol mt-2 max-h-[560px] overflow-y-auto"><table><thead><tr><th>Rapport</th><th>Instituut</th><th>Wat in de weg zit</th><th>Zoek daar</th></tr></thead><tbody>{d.vergeleken.map(w => <tr key={w.id}><td><a href={werkHref(w.id)}>{w.titel}</a><br /><small>{w.nummer} · {w.jaar}</small></td><td>{w.instituut}</td><td className={cn(!w.vergelijking.belemmeringen.length && 'grijs')}>{w.vergelijking.belemmeringen.length ? w.vergelijking.belemmeringen.map(b => BELEMMERING[b] ?? b).join('; ') : 'niets gevonden'}</td><td><Uit naar={w.vergelijking.zoeklink}>zoek</Uit></td></tr>)}</tbody></table></div></details></Vlak>
      <Vlak><Kop>Wat Scholar niet weet</Kop><ul className="lijst">
        <li>Van de meeste publicaties is alleen de metadata bekend. “Geciteerd door” telt daarom alleen verwijzingen vanuit de {d.zilver.pdfs} gelezen PDF’s, en is geen maat voor invloed.</li>
        <li>Van TNO is niet het hele archief opgehaald, maar een keuze per onderwerp. MARIN zet volledige artikelen achter een account.</li>
        <li>Een uitspraak kan door de computer verkeerd zijn ingedeeld. Het citaat en de pagina kloppen wel.</li>
        <li>Zes rapporten bij Rijkswaterstaat zijn niet gelezen, omdat robots.txt daar automatisch ophalen verbiedt.</li>
      </ul></Vlak>
      <p className="klein-grijs">Versie {d.image}</p>
    </div>
  );
}
