// Wat "zekerheid" in Scholar betekent, per plek waar het staat. Een percentage komt hier alleen als het gemeten is, met de omvang erbij.
import { Gauge } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Band } from '../band.tsx';
import { GROEPEN } from '../../shared/duiding.ts';
import type { VeldOordeel } from '../../shared/types.ts';
import { aandeel, ANTWOORDEN, GEMETEN, ijk, NIVEAUS, procent, SAMENGEVAT, VOLGORDE, type Meting, type Niveau } from '../../shared/zekerheid.ts';
import { useApi } from '../api.ts';
import { ICOON } from '../bronnen.tsx';
import { datumKort, useTitel } from '../delen.tsx';
import { href } from '../router.ts';
import { cn, Kop, LinkKnop, Vlak } from '../ui.tsx';

/** Onder de dertig gevallen zegt een percentage te weinig; dan staat er alleen het aantal. */
const GENOEG = 30;
function Gemeten({ m, toon, woord = 'klopten' }: { m?: Meting; toon: 'goed' | 'amber'; woord?: string }) {
  const a = m && m.n >= GENOEG ? aandeel(m) : undefined;
  if (!m || !a) return <p className="ijk-geen">{m?.n ? `${m.goed} van de ${m.n} ${woord}. Te weinig voor een percentage.` : 'Te weinig gezien voor een percentage.'}</p>;
  return (
    <div className="ijk">
      <strong>{procent(a.p)}</strong>
      <div><span className="ijk-baan" aria-hidden="true"><i className={toon} style={{ width: `${a.p * 100}%` }} /><b style={{ left: `${a.van * 100}%`, width: `${(a.tot - a.van) * 100}%` }} /></span>
        <small>{m.goed} van de {m.n} {woord}. Het echte percentage ligt waarschijnlijk tussen {procent(a.van)} en {procent(a.tot)}.</small></div>
    </div>
  );
}
const Regel = ({ kop, uitleg, children }: { kop: ReactNode; uitleg?: ReactNode; children: ReactNode }) => <li><div><p className="ijk-kop">{kop}</p>{uitleg && <p>{uitleg}</p>}</div>{children}</li>;
const Merk = ({ k }: { k: Niveau }) => { const I = ICOON[k]; return <span className={cn('zinmerk groot', k)}><I aria-hidden="true" />{NIVEAUS[k].naam}</span>; };

/** Elk label dat Scholar gebruikt, met wat het betekent. Dezelfde tekst als in de kaart bij het label zelf. */
function Labels() {
  return (
    <Vlak id="labels"><Kop onder="Wijs op een pagina een label aan, of tik erop, en u ziet deze uitleg ter plekke.">Wat de labels betekenen</Kop>
      <div className="flex flex-col">{GROEPEN.map(g => <details key={g.id} id={g.id} className="labelgroep" open={g.id === 'uitkomst'}><summary><span><b>{g.naam}</b><small>{g.bij}</small></span></summary>
        <dl>{g.lijst.map(d => <div key={d.naam}><dt>{d.naam}</dt><dd>{d.wat}{d.niet && <span>{d.niet}</span>}</dd></div>)}</dl>{g.hoe && <p className="klein-grijs mt-3">{g.hoe}</p>}</details>)}</div></Vlak>
  );
}

export function ZekerheidPagina() {
  useTitel('Wat betekent zekerheid?');
  const velden = useApi<{ werken: { velden: { zekerheid?: number; oordeel?: VeldOordeel }[] }[] }>('/metadata').data, banden = velden && ijk(velden.werken.flatMap(w => w.velden));
  useEffect(() => {
    const naar = () => { const e = location.hash && document.getElementById(location.hash.slice(1)); if (!e) return; if (e instanceof HTMLDetailsElement) e.open = true; e.scrollIntoView(); };
    naar(); addEventListener('hashchange', naar); return () => removeEventListener('hashchange', naar);
  }, []);
  const { nu, eerst, vragen } = ANTWOORDEN;
  return (
    <div className="flex flex-col gap-6">
      <Band icoon={Gauge} patroon="defensie" titel="Wat betekent zekerheid?" rechts={<LinkKnop href={href('/assistent')}>Naar de assistent</LinkKnop>}>Zekerheid gaat in Scholar over de vraag of iets in de bron staat. Het is nooit de kans dat het rapport zelf gelijk heeft.</Band>
      <Vlak id="zinnen"><Kop onder={`Een tweede ronde legt elke zin van een antwoord naast de bron. Het percentage zegt hoeveel van zulke zinnen helemaal klopten met hun bron, gemeten op ${datumKort(GEMETEN.op)}.`}>Bij een zin van de assistent</Kop>
        <ul className="ijklijst">{VOLGORDE.map(k => <Regel key={k} kop={<Merk k={k} />} uitleg={NIVEAUS[k].uitleg}><Gemeten m={GEMETEN.per[k]} toon={k === 'hoog' ? 'goed' : 'amber'} /></Regel>)}</ul>
        <p className="mt-4 max-w-[78ch] text-[14px] leading-relaxed text-cine-fg-2">“Deels” is dus een waarschuwing en geen afkeuring: ruim de helft van die zinnen klopte toch. Andersom glipt er ook iets door: van honderd zinnen met “staat in de bron” gingen er drie op een punt verder dan de bron. Lees bij iets belangrijks het citaat; dat staat in de kaart die u ziet als u een verwijzing aanwijst.</p></Vlak>
      <div className="grid gap-4 lg:grid-cols-2">
        <Vlak id="metadata"><Kop onder="Het cijfer bij een titel, opdrachtgever of datum geeft het taalmodel zichzelf. Hieronder staat hoe vaak zo’n veld overeenkwam met de site van het instituut.">Bij metadata uit een rapport</Kop>
          {banden && <ul className="ijklijst smal">{banden.map(b => <Regel key={b.naam} kop={`Het model gaf ${b.naam}`}><Gemeten m={b.meting} toon="goed" woord="kwamen overeen" /></Regel>)}</ul>}
          <p className="mt-4 text-[13.5px] leading-relaxed text-cine-fg-3">Alleen velden die de site ook noemt, tellen mee. Een verschil is niet altijd een fout van het model: soms klopt de site niet. <a className="text-(--link) hover:underline" href={href('/metadata')}>Alle velden bekijken</a></p></Vlak>
        <div className="flex flex-col gap-4">
          <Vlak id="samenvattingen"><Kop onder="Een tweede ronde gooit zinnen weg die niet uit de citaten volgen, en waarschuwt bij twijfel.">Bij een zin in een samenvatting</Kop><Gemeten m={SAMENGEVAT} toon="goed" /></Vlak>
          <Vlak id="stellingen"><Kop>Bij een stelling</Kop><p className="text-[14px] leading-relaxed text-cine-fg-2">Hier staat bewust geen percentage. De balk telt bewijs: zwak telt voor één, matig voor twee, sterk voor drie. Rapporten uit dezelfde reeks of over hetzelfde model tellen als één bron. Een lange balk betekent veel bewijs in deze verzameling, niet dat iets voor zoveel procent waar is.</p><p className="mt-3"><a className="text-[13.5px] text-(--link) hover:underline" href={href('/stellingen')}>Naar de stellingen</a></p></Vlak>
        </div>
      </div>
      <Labels />
      <Vlak id="gemeten"><Kop>Hoe dit is gemeten</Kop><ul className="lijst">
        <li>De zinnen komen uit antwoorden op {GEMETEN.vragen} testvragen. Van “staat in de bron” zijn {GEMETEN.per.hoog!.n} zinnen willekeurig gekozen, van “deels” alle {GEMETEN.per.deels!.n}. Een zin klopte alleen als elk onderdeel in de bron stond.</li>
        <li>Een AI-agent heeft de zinnen naast de bron gelezen. Een mens heeft dat nog niet overgedaan. Zie de percentages daarom als een eerste schatting.</li>
        <li>Ook een zin die klopt met zijn bron kan een onvolledig antwoord zijn: er kan een rapport bestaan dat iets anders zegt.</li>
        <li>Op {vragen} testvragen die niet voor het afstellen zijn gebruikt, gaf de assistent in {nu.metingen} metingen {nu.minst} tot {nu.meest} goede antwoorden, dus dezelfde vraag kan de ene keer beter gaan dan de andere. De vorige versie haalde {eerst.goed} goede en {eerst.fout} foute, en gaf {eerst.niet} keer geen antwoord. Een ander taalmodel beoordeelde de antwoorden en kan zich daarin vergissen. De meeste vragen zijn uit de rapporten zelf gemaakt, dus vragen uit de praktijk kunnen lastiger zijn.</li>
      </ul></Vlak>
    </div>
  );
}
