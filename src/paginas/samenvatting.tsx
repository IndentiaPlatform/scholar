// Een samenvatting van een reeks publicaties: kiezen, accent meegeven, lezen en bewaren.
import { FileText, Sparkles, Target, Trash2 } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Omslag } from '../omslag.tsx';
import { Band } from '../band.tsx';
import { MAX_REEKS, type Bieb, type Samenvatting, type WerkKort } from '../../shared/types.ts';
import { meegenomen } from '../../shared/samenvatting.ts';
import { api, useApi } from '../api.ts';
import { datumKort, Fout, Haal, Laden, useMelding, useTitel } from '../delen.tsx';
import { href, ketenUit, navigate, useLocation, werkHref } from '../router.ts';
import { Samenstellen } from '../samenstellen.tsx';
import { aantalWerken, Bezig, SamenActies, Samengevat, SamenHerkomst, samenHref, SamenLabel, useKeusLijst, useSamenvatting } from '../samenvatting.tsx';
import { Btn, Kop, Leeg, LinkKnop, PaginaKop, Vlak } from '../ui.tsx';
import { T, VertaalGroep } from '../vertaal.tsx';
import { Zij } from './begrippen.tsx';

interface Bewaard { id: string; naam: string; op: string; samenvatting: Samenvatting; werken: Record<string, WerkKort> }
export function SamenvattingPagina() {
  const { query } = useLocation(), bewaard = query.get('id'), ids = useMemo(() => [...new Set((query.get('werken') ?? '').split(',').filter(Boolean))].slice(0, MAX_REEKS), [query]);
  return bewaard ? <Oud key={bewaard} id={bewaard} /> : ids.length ? <Nieuw ids={ids} accent={query.get('let') ?? ''} /> : <Leegpagina />;
}

const SAMEN = { naar: samenHref, knop: 'Vat samen', opnieuw: 'Vat opnieuw samen', vraag: 'Waar moet de samenvatting op letten?', voorbeeld: 'Bijvoorbeeld: kosten, of gevolgen voor de visserij' };
function Nieuw({ ids, accent }: { ids: string[]; accent: string }) {
  const w = useApi<Record<string, WerkKort>>(`/werken?id=${encodeURIComponent(ids.join(','))}`), g = useSamenvatting(ids, accent), werken = w.data ?? {}, s = g.samenvatting, reeks = ids.length > 1;
  const { ids: gekozen, wis } = useKeusLijst(), titel = reeks ? accent ? `${accent.charAt(0).toUpperCase()}${accent.slice(1)}` : `Samenvatting van ${ids.length} publicaties` : werken[ids[0]!]?.titel ?? 'Samenvatting';
  useTitel(titel);
  // De keuze is gebruikt zodra de samenvatting er staat; de lijst blijft hier rechts staan.
  useEffect(() => { if (s && gekozen.length && gekozen.every(i => ids.includes(i))) wis(); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (w.fout) return <Fout fout={w.fout} opnieuw={w.opnieuw} />;
  return (
    <VertaalGroep><div className="flex flex-col gap-5">
      <PaginaKop boven={<><SamenLabel />{reeks && <span>{aantalWerken(ids.length)}</span>}{!reeks && accent && <span>Let op: {accent}</span>}</>} titel={<span className="block max-w-[46ch]">{reeks || !werken[ids[0]!] ? titel : <T t={titel} taal={werken[ids[0]!]!.taal} />}</span>} rechts={<LinkKnop href={ketenUit(ids, accent)}><Target aria-hidden="true" />Effectketen</LinkKnop>} />
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4">
          <Vlak>{g.fout ? <Fout fout={g.fout} opnieuw={g.opnieuw} /> : !s || !w.data ? <Bezig stap={g.stap} aantal={ids.length} /> : <div className="flex flex-col gap-4"><SamenActies s={s} werken={werken} opnieuw={g.opnieuw} /><Samengevat s={s} werken={werken} /><SamenHerkomst s={s} /></div>}</Vlak>
          {s && w.data && <NietMee s={s} werken={werken} />}
        </div>
        <aside className="flex min-w-0 flex-col gap-4"><Zij titel={reeks ? 'Deze reeks' : 'Aanpassen'}>{w.data ? <Samenstellen key={`${ids.join()}|${accent}`} begin={s && reeks ? s.werken : ids} werken={werken} accent={accent} {...SAMEN} nummers={s && reeks ? meegenomen(s) : undefined} /> : <Laden />}</Zij></aside>
      </div>
    </div></VertaalGroep>
  );
}
const NietMee = ({ s, werken }: { s: Samenvatting; werken: Record<string, WerkKort> }) => (s.basis.niets.length ? <Vlak toon="leeg"><Kop onder="Het instituut geeft alleen de titel vrij. Daar is niets uit samen te vatten.">{s.basis.niets.length === 1 ? 'Eén publicatie deed niet mee' : `${s.basis.niets.length} publicaties deden niet mee`}</Kop><ul className="compact">{s.basis.niets.map(id => <li key={id}><a href={werkHref(id)}>{werken[id]?.titel ?? id}</a><small>{werken[id]?.instituut} {werken[id]?.jaar}</small></li>)}</ul></Vlak> : null);

function Oud({ id }: { id: string }) {
  const d = useApi<Bewaard>(`/samenvattingen/${encodeURIComponent(id)}`), meld = useMelding();
  useTitel(d.data?.naam ?? 'Samenvatting');
  return <Haal staat={d} wat="Samenvatting laden">{b => (
    <VertaalGroep><div className="flex flex-col gap-5">
      <PaginaKop boven={<><SamenLabel /><span>{aantalWerken(b.samenvatting.werken.length)}</span><span>bewaard op {datumKort(b.op)}</span></>} titel={<span className="block max-w-[46ch]">{b.naam}</span>} />
      <div className="twee-kolom">
        <div className="flex min-w-0 flex-col gap-4"><Vlak><div className="flex flex-col gap-4"><SamenActies s={b.samenvatting} werken={b.werken} bewaard /><Samengevat s={b.samenvatting} werken={b.werken} /><SamenHerkomst s={b.samenvatting} /></div></Vlak><NietMee s={b.samenvatting} werken={b.werken} /></div>
        <aside className="flex min-w-0 flex-col gap-4"><Zij titel="Gemaakt uit"><ol className="samen-keus">{meegenomen(b.samenvatting).map(w => <li key={w}>{b.werken[w] && <Omslag w={b.werken[w]} stil className="w-[32px]" />}<div className="min-w-0"><a href={werkHref(w)}>{b.werken[w]?.titel ?? w}</a><small>{b.werken[w]?.instituut} {b.werken[w]?.jaar}</small></div></li>)}</ol><div className="mt-3 flex flex-wrap gap-2"><LinkKnop href={samenHref(b.samenvatting.werken, b.samenvatting.let)}><Sparkles aria-hidden="true" />Aanpassen</LinkKnop><Btn soort="kaal" onClick={() => { api('/bibliotheek', { body: { actie: 'verwijder-samenvatting', id } }).then(() => { meld('Samenvatting verwijderd.'); navigate(href('/samenvatting')); }, e => meld((e as Error).message)); }}><Trash2 aria-hidden="true" />Verwijder</Btn></div></Zij></aside>
      </div>
    </div></VertaalGroep>
  )}</Haal>;
}

type Regel = { id: string; naam: string; op: string; aantal: number };
function Leegpagina() {
  useTitel('Samenvattingen');
  const b = useApi<Omit<Bieb, 'samenvattingen'> & { samenvattingen: Regel[] }>('/bibliotheek'), { ids } = useKeusLijst(), k = useApi<Record<string, WerkKort>>(ids.length ? `/werken?id=${encodeURIComponent(ids.join(','))}` : null);
  return (
    <div className="flex flex-col gap-5">
      <Band icoon={Sparkles} patroon="digitaal" titel="Samenvattingen">Laat een taalmodel één publicatie samenvatten, of een reeks naast elkaar leggen: waar gaan ze over, waar zijn ze het eens en waar niet. Bij elke zin ziet u het citaat waar hij op steunt.</Band>
      <div className="twee-kolom">
        <Vlak><Kop onder={`Kies er tot ${MAX_REEKS}. U kunt ze ook aanvinken in de zoekresultaten.`}>Nieuwe samenvatting</Kop>{ids.length && !k.data ? <Laden /> : <Samenstellen begin={ids} werken={k.data ?? {}} accent="" {...SAMEN} nieuw />}</Vlak>
        <Zij titel="Bewaard"><Haal staat={b} wat="Laden">{d => d.samenvattingen.length ? <ul className="compact">{d.samenvattingen.map(s => <li key={s.id}><a href={href('/samenvatting', { id: s.id })}>{s.naam}</a><small>{aantalWerken(s.aantal)}, {datumKort(s.op)}</small></li>)}</ul> : <Leeg className="border-0 p-0"><FileText className="size-5 text-cine-fg-3" aria-hidden="true" /><p>U heeft nog geen samenvatting bewaard.</p></Leeg>}</Haal></Zij>
      </div>
    </div>
  );
}
