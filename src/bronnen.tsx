// Bronnen en zekerheid bij een antwoord: de kaart bij het aanwijzen van een verwijzing, het merkteken achter een zin, de keuze wat u
// ziet, en de lijst waarin u een publicatie laat vervallen.
import { Ban, BookOpen, Check, CircleHelp, Quote, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@indentia/ui/primitives/popover';
import { Switch } from '@indentia/ui/primitives/switch';
import type { AntwoordZin, Verwijzing } from '../shared/gesprek.ts';
import { GEMETEN, NIVEAUS, telNiveaus, TWIJFEL, VOLGORDE, type Niveau } from '../shared/zekerheid.ts';
import { Kaart } from './duid.tsx';
import { begripHref, buiten, href, plekHref, stellingHref, termHref, werkHref, ketenHref } from './router.ts';
import { Btn, cn, Keuze } from './ui.tsx';
import { T, VertaalGroep, VertaalKnop } from './vertaal.tsx';

export const zekerheidHref = (deel?: string) => `${href('/zekerheid')}${deel ? `#${deel}` : ''}`;
/** Waar een verwijzing heen gaat. Met een citaat opent het rapport op die zin. */
export function bronHref(soort: string, id: string, v?: Pick<Verwijzing, 'werk' | 'document' | 'vrij' | 'pagina' | 'pdf'>, citaat?: string): string | undefined {
  if (soort === 'werk') return werkHref(id);
  if (soort === 'bladzijde') { const i = id.lastIndexOf('/'), p = Number(id.slice(i + 1)), werk = id.slice(0, i); return v && plekHref({ ...v, id: werk }, p, citaat); }
  if (soort === 'uitspraak') return v?.werk ? (v.pagina && (v.document || v.pdf) ? plekHref({ ...v, id: v.werk }, v.pagina, citaat) : `${werkHref(v.werk)}#u-${id}`) : undefined;
  if (soort === 'stelling') return stellingHref(id);
  if (soort === 'begrip') return begripHref(id);
  if (soort === 'term') return termHref(id);
  if (soort === 'keten') return ketenHref(id);
  return undefined;
}

// ---- Wat de lezer wil zien. Een voorkeur van deze browser, voor alle gesprekken.
export type Tonen = 'tekst' | 'nummers' | 'uit';
export type Merken = 'twijfel' | 'alles' | 'uit';
interface Voorkeur { tonen: Tonen; merken: Merken }
const BEWAAR = 'scholar-bronnen', luister = new Set<() => void>();
let voorkeur: Voorkeur = { tonen: 'tekst', merken: 'twijfel' };
try { const v = JSON.parse(localStorage.getItem(BEWAAR) ?? '{}') as Partial<Voorkeur>; voorkeur = { tonen: v.tonen === 'nummers' || v.tonen === 'uit' ? v.tonen : 'tekst', merken: v.merken === 'alles' || v.merken === 'uit' ? v.merken : 'twijfel' }; } catch { /* alleen gemak */ }
const zetVoorkeur = (v: Partial<Voorkeur>) => { voorkeur = { ...voorkeur, ...v }; try { localStorage.setItem(BEWAAR, JSON.stringify(voorkeur)); } catch { /* alleen gemak */ } for (const f of luister) f(); };
const useVoorkeur = () => useSyncExternalStore(f => { luister.add(f); return () => { luister.delete(f); }; }, () => voorkeur);

// ---- Wat bij dit antwoord hoort
interface Bij { zinnen?: readonly AntwoordZin[]; nummer: ReadonlyMap<string, number>; uit: ReadonlySet<string>; wissel?: (werk: string) => void; /** Het document waar het gesprek over gaat; dat telt altijd mee. */ vast?: string }
const BijAntwoord = createContext<Bij>({ nummer: new Map(), uit: new Set() });
/** Publicaties krijgen één nummer, hoe vaak er ook naar wordt verwezen. */
const groepVan = (v: Verwijzing) => v.werk ?? `${v.soort}:${v.id}`;
export function AntwoordBronnen({ zinnen, verwijzingen, uit, wissel, vast, children }: { zinnen?: AntwoordZin[]; verwijzingen: Verwijzing[]; uit: ReadonlySet<string>; wissel?: (werk: string) => void; vast?: string; children: ReactNode }) {
  const nummer = useMemo(() => new Map([...new Set(verwijzingen.map(groepVan))].map((k, i) => [k, i + 1])), [verwijzingen]);
  return <BijAntwoord.Provider value={useMemo(() => ({ zinnen, nummer, uit, wissel, vast }), [zinnen, nummer, uit, wissel, vast])}>{children}</BijAntwoord.Provider>;
}
const werkVan = (sleutel: string) => (sleutel.startsWith('bladzijde:') ? sleutel.slice(10, sleutel.lastIndexOf('/')) : sleutel.startsWith('werk:') ? sleutel.slice(5) : undefined);
/** Rust deze zin alleen op publicaties die de lezer heeft uitgezet? */
const vervalt = (z: AntwoordZin, uit: ReadonlySet<string>, per: (s: string) => string | undefined) => uit.size > 0 && z.bronnen.length > 0 && z.bronnen.every(b => { const w = per(b); return !!w && uit.has(w); });

// ---- De kaart
const SOORTNAAM: Record<Verwijzing['soort'], string> = { bladzijde: 'Rapport', uitspraak: 'Uitspraak', werk: 'Publicatie', stelling: 'Stelling', begrip: 'Begrip', term: 'Begrip uit een rapport', keten: 'Effectketen' };
export const ICOON: Record<Niveau, typeof Check> = { hoog: Check, redelijk: Check, deels: TriangleAlert, niet: X, 'geen-bron': CircleHelp };
/** Het oordeel over een zin, met wat dat in de steekproef waard bleek. */
function Oordeel({ z }: { z: AntwoordZin }) {
  if (!z.niveau) return <p className="kaart-oordeel"><CircleHelp aria-hidden="true" /><span>{z.open ? <><strong>Niet nagekeken.</strong> De tweede ronde gaf over deze zin geen oordeel.</> : <><strong>Geen bewering.</strong> Deze zin zegt niets over de inhoud van onderzoek, of juist dat iets ontbreekt.</>}</span></p>;
  const n = NIVEAUS[z.niveau], m = GEMETEN.per[z.niveau], I = ICOON[z.niveau];
  return (
    <p className={cn('kaart-oordeel', z.niveau)}><I aria-hidden="true" /><span><strong>{n.naam}.</strong> {z.mist ? `${z.mist}.` : n.uitleg}{' '}
      <a href={zekerheidHref('zinnen')}>{m ? z.niveau === 'hoog' ? `In een steekproef klopte ${m.goed} van de ${m.n} van zulke zinnen helemaal` : `In een steekproef klopte ${m.goed} van de ${m.n} van zulke zinnen toch helemaal` : 'Wat betekent dit?'}</a></span></p>
  );
}
/** De inhoud van een kaart: het citaat, waar het vandaan komt, en hoe zeker het is dat deze zin daar staat. */
function BronInhoud({ v, citaat, zin }: { v: Verwijzing; citaat?: string; zin?: AntwoordZin }) {
  const { uit, wissel, vast } = useContext(BijAntwoord), sleutel = `${v.soort}:${v.id}`, tekst = citaat ?? (v.soort === 'uitspraak' ? v.titel : undefined), naar = bronHref(v.soort, v.id, v, tekst), weg = !!v.werk && uit.has(v.werk);
  const plek = [v.instituut && v.uitgever && v.uitgever !== v.instituut ? v.uitgever : v.instituut, v.jaar, v.pagina ? `p. ${v.pagina}` : v.soort === 'uitspraak' ? 'samenvatting' : undefined].filter(Boolean).join(', ') || (v.soort === 'stelling' ? undefined : v.onder);
  return (
    <VertaalGroep><div className="flex flex-col gap-2.5" data-bron={sleutel}>
      <p className="flex items-baseline justify-between gap-3 text-[12.5px] text-cine-fg-3"><span>{SOORTNAAM[v.soort]}{v.aard && v.soort === 'uitspraak' ? `: ${v.aard}` : ''}</span><VertaalKnop klein wat="Citaat" /></p>
      <p className="text-[14px] leading-snug font-semibold text-cine-fg"><T t={v.soort === 'uitspraak' ? v.publicatie ?? v.onder ?? '' : v.titel} />{plek && <span className="mt-0.5 block text-[12.5px] font-normal text-cine-fg-3">{plek}</span>}</p>
      {v.soort === 'stelling' && <p className="text-[13px] text-cine-fg-2">Status volgens de weging: <strong className="font-semibold text-cine-fg">{v.onder}</strong>{v.aard ? ` (${v.aard})` : ''}</p>}
      {tekst ? <blockquote><T t={tekst} taal={v.taal} /></blockquote> : v.werk && zin && <p className="text-[13px] text-cine-fg-3">Voor deze zin is geen letterlijk citaat uit deze bron aangewezen.</p>}
      {zin && <Oordeel z={zin} />}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {naar && <a className="kaart-link" href={naar} {...buiten(naar)}><BookOpen aria-hidden="true" />{v.werk && v.pagina ? `Lees p. ${v.pagina}${buiten(naar).target ? ' bij de bron' : ''}` : v.werk ? 'Naar de publicatie' : 'Bekijk'}</a>}
        {v.werk && v.pagina ? <a className="kaart-link" href={werkHref(v.werk)}>Over dit rapport</a> : null}
        {v.werk && wissel && v.werk !== vast && <button type="button" className="kaart-link" onClick={() => wissel(v.werk!)}><Ban aria-hidden="true" />{weg ? 'Weer gebruiken' : 'Niet gebruiken'}</button>}
      </p>
    </div></VertaalGroep>
  );
}

// ---- In de tekst
export function Bronlink({ sleutel, zin: n, tekst: ruw, v }: { sleutel: string; zin?: number; tekst: string; v?: Verwijzing }) {
  const tekst = ruw.replace(/^p\. (?=\d+$)/, 'p.\u00a0');
  const { tonen } = useVoorkeur(), { zinnen, nummer, uit } = useContext(BijAntwoord), i = sleutel.indexOf(':'), zin = n === undefined ? undefined : zinnen?.[n];
  if (!v) return <span className="bronlink wacht">{tekst}</span>;
  if (tonen === 'uit') return <>{tekst}</>;
  const citaat = zin?.citaten.find(c => c.bron === sleutel)?.citaat, naar = bronHref(sleutel.slice(0, i), sleutel.slice(i + 1), v, citaat), weg = !!v.werk && uit.has(v.werk), nr = nummer.get(groepVan(v));
  const kaart = <BronInhoud v={v} citaat={citaat} zin={zin} />;
  if (tonen === 'nummers' && nr) return <>{tekst}{'\u2060'}<Kaart trigger={<a href={naar} {...buiten(naar)} className={cn('bronnr', weg && 'weg')} aria-label={`Bron ${nr}: ${v.kort}`}>{nr}</a>}>{kaart}</Kaart></>;
  return <Kaart trigger={<a href={naar} {...buiten(naar)} className={cn('bronlink', weg && 'weg')}>{tekst}</a>}>{kaart}</Kaart>;
}
/** Het teken achter een zin. Standaard alleen waar de lezer zelf moet kijken. */
export function Zinmerk({ nr }: { nr: number }) {
  const { merken } = useVoorkeur(), { zinnen, uit } = useContext(BijAntwoord), z = zinnen?.[nr];
  if (!z) return null;
  if (vervalt(z, uit, werkVan)) return <>{' '}<span className="zinmerk weg" title="Deze zin rust alleen op een publicatie die u heeft uitgezet.">bron uitgezet</span></>;
  if (merken === 'uit' || !z.niveau || (merken === 'twijfel' && !TWIJFEL.has(z.niveau))) return null;
  const n = NIVEAUS[z.niveau], I = ICOON[z.niveau], stil = z.niveau === 'hoog';
  return <>{' '}<Kaart knop trigger={<button type="button" className={cn('zinmerk', z.niveau)} aria-label={`Zekerheid van deze zin: ${n.naam.toLowerCase()}`}><I aria-hidden="true" />{!stil && n.kort}</button>}><Oordeel z={z} />{z.citaten.map((c, i) => <blockquote key={i}><T t={c.citaat} /></blockquote>)}</Kaart></>;
}

// ---- Keuze en overzicht
export function BronnenMenu() {
  const v = useVoorkeur();
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" className="tekstknop"><SlidersHorizontal size={14} aria-hidden="true" />Bronnen en zekerheid</button></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="bronkaart keuzes">
        <div><p>Verwijzingen in de tekst</p><Keuze label="Verwijzingen in de tekst" waarde={v.tonen} kies={tonen => zetVoorkeur({ tonen })} opties={[['tekst', 'Onderstreept'], ['nummers', 'Nummers'], ['uit', 'Uit']]} /></div>
        <div><p>Zekerheid achter een zin</p><Keuze label="Zekerheid achter een zin" waarde={v.merken} kies={merken => zetVoorkeur({ merken })} opties={[['twijfel', 'Bij twijfel'], ['alles', 'Elke zin'], ['uit', 'Uit']]} /></div>
        <p className="text-[12.5px] leading-normal text-cine-fg-3">Wijs een verwijzing aan voor het citaat. Welke publicaties meetellen, kiest u in de lijst onder het antwoord. <a className="text-(--link) hover:underline" href={zekerheidHref()}>Wat betekent zekerheid?</a></p>
      </PopoverContent>
    </Popover>
  );
}
/** Hoeveel beweringen in de bron staan, als zin en als balk. */
export function Zekerbalk({ zinnen }: { zinnen: readonly AntwoordZin[] }) {
  const t = telNiveaus(zinnen);
  return <span className="zekerbalk" aria-hidden="true">{VOLGORDE.filter(k => t[k]).map(k => <i key={k} className={k} style={{ flexGrow: t[k] }} />)}</span>;
}
export function zekerZin(zinnen: readonly AntwoordZin[] | undefined): string {
  if (!zinnen) return 'Niet nagekeken';
  const t = telNiveaus(zinnen), n = VOLGORDE.reduce((a, k) => a + t[k], 0);
  if (!n) return 'Geen beweringen om na te kijken';
  return t.hoog === n ? (n === 1 ? 'De bewering staat in de bron' : `Alle ${n} beweringen staan in de bron`) : n === 1 ? 'De bewering staat niet helemaal in de bron' : t.hoog === 0 ? `Geen van de ${n} beweringen staat helemaal in de bron` : `${t.hoog} van de ${n} beweringen ${t.hoog === 1 ? 'staat' : 'staan'} helemaal in de bron`;
}
export function ZekerUitleg({ zinnen }: { zinnen?: readonly AntwoordZin[] }) {
  if (!zinnen) return <p>Bij dit antwoord is niet per zin gekeken of het in de bron staat. Dat gebeurt sinds 23 december 2026, en soms lukt het niet. Stel de vraag opnieuw als u dat wilt weten.</p>;
  const t = telNiveaus(zinnen), zonder = zinnen.filter(z => !z.niveau).length;
  return (
    <>
      <ul className="zekerlijst">{VOLGORDE.filter(k => t[k]).map(k => <li key={k} className={k}><strong>{t[k]}</strong><span>{NIVEAUS[k].naam}</span></li>)}{zonder > 0 && <li><strong>{zonder}</strong><span>Zin zonder bewering</span></li>}</ul>
      <p>Dit gaat over de vraag of de zin in de bron staat, niet over de kans dat de bron gelijk heeft. <a className="text-(--link) hover:underline" href={zekerheidHref()}>Wat betekent zekerheid?</a></p>
    </>
  );
}
/** Alle bronnen onder een antwoord, per publicatie, met een schakelaar om er een te laten vervallen. */
export function BronnenLijst({ verwijzingen, opnieuw }: { verwijzingen: Verwijzing[]; opnieuw?: () => void }) {
  const { zinnen, nummer, uit, wissel, vast } = useContext(BijAntwoord), groepen = [...nummer.keys()].map(k => ({ k, l: verwijzingen.filter(v => groepVan(v) === k) })).filter(g => g.l.length), uitgezet = groepen.filter(g => uit.has(g.k)).length;
  return (
    <>
      <ul className="bronlijst">{groepen.map(({ k, l }) => {
        const v = l[0]!, naam = v.publicatie ?? (v.soort === 'uitspraak' ? v.onder ?? '' : v.titel), weg = uit.has(k), plekken = l.filter(x => x.soort === 'bladzijde' || x.soort === 'uitspraak');
        return (
          <li key={k} className={weg ? 'weg' : undefined}><span className="nr">{nummer.get(k)}</span>
            <div className="min-w-0 flex-1"><p className="text-[14px] leading-snug text-cine-fg"><a className="hover:text-cine-accent" href={v.werk ? werkHref(v.werk) : bronHref(v.soort, v.id, v)}><T t={naam} /></a></p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-cine-fg-3"><span>{v.werk ? [v.uitgever ?? v.instituut, v.jaar].filter(Boolean).join(', ') || v.onder : `${SOORTNAAM[v.soort]}${v.onder ? `: ${v.onder}` : ''}`}</span>
                {plekken.map(x => { const s = `${x.soort}:${x.id}`, z = zinnen?.find(y => y.citaten.some(c => c.bron === s)); return <Kaart key={s} trigger={<a className="bronmerk" href={bronHref(x.soort, x.id, x, z?.citaten.find(c => c.bron === s)?.citaat)}>{x.pagina ? `p. ${x.pagina}` : <><Quote aria-hidden="true" />citaat</>}</a>}><BronInhoud v={x} citaat={z?.citaten.find(c => c.bron === s)?.citaat} /></Kaart>; })}</p></div>
            {v.werk && wissel && v.werk !== vast && <label className="bronschakel"><span>{weg ? 'telt niet mee' : 'telt mee'}</span><Switch checked={!weg} onCheckedChange={() => wissel(k)} aria-label={`${naam}: laat meetellen`} /></label>}
          </li>
        );
      })}</ul>
      {uitgezet > 0 && opnieuw && <p className="flex flex-wrap items-center gap-x-4 gap-y-2"><Btn soort="hoofd" onClick={opnieuw}>Beantwoord opnieuw zonder {uitgezet === 1 ? 'deze bron' : `deze ${uitgezet} bronnen`}</Btn><span className="klein-grijs">Ook uw volgende vragen in dit gesprek gebruiken {uitgezet === 1 ? 'die publicatie' : 'die publicaties'} dan niet.</span></p>}
    </>
  );
}
