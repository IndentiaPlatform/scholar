// OVERGENOMEN uit indentia/ils src/router.ts, zonder de ILS-routes.
// Kleine router op de History API: geen dependency, URL is de bron van waarheid voor pagina en filters.
import { useMemo, useSyncExternalStore } from 'react';
import { ketenVraag } from '../shared/types.ts';
import { basisVan } from './basis.ts';

const gebouwd = import.meta.env.BASE_URL.replace(/\/$/, '');
export const basePath = typeof window === 'undefined' ? gebouwd : basisVan(window.location.pathname, gebouwd);

const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

const snapshot = () => window.location.pathname + window.location.search;
const serverSnapshot = () => `${basePath}/`;

export type QueryValue = string | number | boolean | null | undefined;

/** App-pad (zonder base) plus query → href mét base. Lege waarden en `false` vallen weg. */
export function href(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  return `${basePath}${path}${search ? `?${search}` : ''}`;
}

export const werkHref = (id: string) => href('/werk', { id });
export const stellingHref = (id: string) => href('/stelling', { id });
export const begripHref = (id: string) => href('/begrip', { id });
export const termHref = (id: string) => href('/begrip', { term: id });
/** Een keten van de redactie, of de keten uit één of meer publicaties. */
export const ketenHref = (id: string) => href('/effecten', ketenVraag(id));
export const ketenUit = (ids: readonly string[], let_?: string) => href('/effecten', { werken: ids.join(','), let: let_ });
export type DocumentVorm = 'document' | 'samenvatting' | 'assistent' | 'metadata' | 'samenhang';
/** De DocLang Viewer van doclang-project met dit document, zo mogelijk bij een bladzijde. */
export const doclangHref = (id: string, p?: number) => href('/doclang', { id, p: p && p > 1 ? p : undefined });
/** De pagina over het document: de assistent, de samenvatting en de hoofdstukken, zo mogelijk bij een bladzijde of citaat. */
export const documentHref = (id: string, { p, c, vorm, als }: { p?: number; c?: string; vorm?: DocumentVorm; /** Uit de Markdown in plaats van uit de DocLang. */ als?: 'md' } = {}) => href('/document', { id, als, p: p && p > 1 ? p : undefined, vorm: vorm === 'document' ? undefined : vorm, c: c?.replace(/\s+/g, ' ').trim().slice(0, 120) });
/** Waar een bladzijde te lezen is: hier als Scholar de tekst heeft, anders in de PDF bij het instituut. */
export const plekHref = (w: { id: string; vrij?: true; pdf?: string; document?: true }, p: number, c?: string): string => (w.vrij || (!w.pdf && w.document) ? documentHref(w.id, { p, c }) : w.pdf ? `${w.pdf}#page=${p}` : werkHref(w.id));
/** Een link naar een andere site opent naast Scholar. */
export const buiten = (href?: string) => (href && /^https?:/.test(href) ? { target: '_blank', rel: 'noreferrer' } : {});
export const auteurHref = (naam: string) => href('/auteur', { naam });

/** Navigeer client-side. `replace` voor filterwijzigingen tijdens typen (geen extra history-stap). */
export function navigate(to: string, options: { replace?: boolean } = {}) {
  const target = new URL(to, window.location.href);
  const next = target.pathname + target.search + target.hash;
  if (next === window.location.pathname + window.location.search + window.location.hash) return;
  const pathChanged = target.pathname !== window.location.pathname;
  window.history[options.replace ? 'replaceState' : 'pushState'](null, '', next);
  notify();
  if (pathChanged && !options.replace) window.scrollTo({ top: 0 });
}

export interface AppLocation { path: string; query: URLSearchParams }

export function useLocation(): AppLocation {
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return useMemo(() => {
    // Alleen om te parsen (pad + query); er wordt niets opgehaald.
    const url = new URL(current, typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
    let path = basePath && url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) : url.pathname;
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return { path: path || '/', query: url.searchParams };
  }, [current]);
}

/** Werk één of meer query-parameters bij op de huidige route. */
export function updateQuery(changes: Record<string, QueryValue>, options: { replace?: boolean } = {}) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || value === null || value === '' || value === false) url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  }
  navigate(url.pathname + url.search, options);
}

/**
 * Onderschept klikken op interne links (ook die van de @indentia/ui-header), zodat navigatie client-side
 * blijft. Downloads, `/api/`-links, nieuwe tabbladen en in-page ankers (skip-link) gaan langs.
 */
export function interceptLinks(): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.('a');
    if (!anchor || !anchor.href || anchor.hasAttribute('download')) return;
    if (anchor.target && anchor.target !== '_self') return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin) return;
    if (basePath && !url.pathname.startsWith(basePath)) return;
    const appPath = url.pathname.slice(basePath.length);
    if (appPath.startsWith('/api/') || appPath === '/healthz' || appPath === '/readyz' || appPath === '/aanmelden') return;
    if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}
