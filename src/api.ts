import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ProblemDetails, Sessie } from '../shared/types.ts';
import { reloadOnce } from './reload.ts';
import { basePath } from './router.ts';

let csrf = '';
export const zetCsrf = (t: string) => { csrf = t; };
/** Voor wie is aangemeld: waarheen als die aanmelding onderweg verloopt. De server antwoordt dan als aan een bezoeker. */
let verlopen: (() => string) | undefined;
export const zetVerlopen = (f?: () => string) => { verlopen = f; };
export class ApiFout extends Error {
  status: number;
  constructor(status: number, detail: string) { super(detail); this.status = status; }
}
/** Bij een nieuwe versie is Scholar een paar tellen weg; de gateway antwoordt dan met 502, 503 of 504. Alleen lezen herhalen we zelf: van een
 *  wijziging is niet zeker of zij al was aangekomen. Ook als Scholar zelf met Retry-After zegt dat het zo wel lukt (de graaf wordt dan nog
 *  gevuld), proberen we het opnieuw. */
const PAUZES = [1000, 2000, 3000, 5000, 8000, 8000];
let wachten = 0;
const luister = new Set<() => void>(), zetWachten = (d: number) => { wachten += d; for (const f of luister) f(); };
/** Waar als er nu iets opnieuw wordt geprobeerd. */
export const useWachten = () => useSyncExternalStore(f => { luister.add(f); return () => luister.delete(f); }, () => wachten > 0, () => false);
const vanGateway = (r: Response) => [502, 503, 504].includes(r.status) && !/problem\+json/.test(r.headers.get('content-type') ?? '');
const straksWel = (r: Response) => vanGateway(r) || (r.status === 503 && r.headers.has('retry-after'));
export async function metHerkansing(haal: () => Promise<Response>, signal?: AbortSignal, pauzes: readonly number[] = PAUZES): Promise<Response> {
  let bezig = false;
  try {
    for (let i = 0; ; i++) {
      let r: Response | undefined, fout: unknown;
      try { r = await haal(); } catch (e) { fout = e; if (signal?.aborted) throw e; }
      if (r && !straksWel(r)) return r;
      // Geen verbinding is vaker het eigen netwerk; dan niet een halve minuut wachten.
      if (i >= (r ? pauzes.length : Math.min(2, pauzes.length))) { if (r) return r; throw fout; }
      if (!bezig) { bezig = true; zetWachten(1); }
      await new Promise<void>((k, af) => { const t = setTimeout(k, pauzes[i]); signal?.addEventListener('abort', () => { clearTimeout(t); af(signal.reason); }, { once: true }); });
    }
  } finally { if (bezig) zetWachten(-1); }
}
export async function api<T>(pad: string, init: { body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let r: Response;
  try {
    r = init.body === undefined ? await metHerkansing(() => fetch(`${basePath}/api/v1${pad}`, { signal: init.signal, headers: { accept: 'application/json' } }), init.signal)
      : await fetch(`${basePath}/api/v1${pad}`, { method: 'POST', signal: init.signal, headers: { 'content-type': 'application/json', accept: 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(init.body) });
  } catch (e) {
    if (init.signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) throw e;
    throw new ApiFout(0, 'Er is geen verbinding met Scholar. Controleer uw netwerk en probeer het opnieuw.');
  }
  if (verlopen && r.headers.get('x-scholar-bezoeker')) { location.assign(verlopen()); return new Promise(() => {}); }
  if (r.status === 401 && reloadOnce()) return new Promise(() => {});
  if (vanGateway(r)) throw new ApiFout(r.status, 'Scholar is even niet bereikbaar, waarschijnlijk door een nieuwe versie. Probeer het over een paar tellen opnieuw.');
  if (!r.ok) {
    const p = (await r.json().catch(() => null)) as ProblemDetails | null;
    throw new ApiFout(r.status, `${p?.detail ?? `De server gaf een fout (${r.status}).`}${p?.trace_id ? ` Storingsnummer: ${p.trace_id.slice(0, 8)}.` : ''}`);
  }
  return (await r.json()) as T;
}
export const haalSessie = () => api<Sessie>('/sessie');

export interface Staat<T> { data?: T; fout?: ApiFout; laden: boolean; opnieuw: () => void }
/** Haalt een adres op; bij een nieuw adres blijft het oude antwoord staan tot het nieuwe er is. */
export function useApi<T>(pad: string | null): Staat<T> {
  const [s, zet] = useState<{ pad: string | null; data?: T; fout?: ApiFout; laden: boolean }>({ pad: null, laden: true });
  const [n, tel] = useState(0);
  const vorige = useRef<string | null>(null);
  useEffect(() => {
    if (pad === null) { zet({ pad: null, laden: false }); return; }
    const c = new AbortController();
    const zelfdeRoute = vorige.current?.split('?')[0] === pad.split('?')[0];
    vorige.current = pad;
    zet(o => ({ pad, data: zelfdeRoute ? o.data : undefined, laden: true }));
    api<T>(pad, { signal: c.signal }).then(data => zet({ pad, data, laden: false }), e => { if (!c.signal.aborted) zet({ pad, fout: e instanceof ApiFout ? e : new ApiFout(0, String(e)), laden: false }); });
    return () => c.abort();
  }, [pad, n]);
  const opnieuw = useCallback(() => tel(x => x + 1), []);
  return { data: s.data, fout: s.fout, laden: s.laden || s.pad !== pad, opnieuw };
}
