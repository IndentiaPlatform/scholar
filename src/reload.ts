// Herstel na een verlopen sessie (2026-12-07). Achter de gate (Kong + Zitadel) krijgt een paginanavigatie zonder
// geldige sessie een doorverwijzing naar het inloggen, maar een script, stylesheet of API-aanroep van een open
// pagina krijgt 401. Een lui geladen stuk app (Vite-chunk) faalt dan en de app liep vast ("Unable to preload CSS").
// Eén keer de pagina herladen brengt de gebruiker via de gate bij het inloggen en daarna terug op dezelfde plek.

const KEY = 'scholar.reloadAt';
/** Binnen dit venster niet opnieuw herladen: voorkomt een lus als het laden blijft falen. */
export const RELOAD_WINDOW_MS = 30_000;

/** Mag er nu herladen worden, gegeven het tijdstip van de vorige keer (of niets)? Zuiver. */
export function mayReload(now: number, last: number | undefined): boolean {
  return last === undefined || !Number.isFinite(last) || now - last > RELOAD_WINDOW_MS || now < last;
}

/** Herlaad de pagina, hooguit eens per venster. Geeft terug of er herladen wordt. */
export function reloadOnce(storage: Pick<Storage, 'getItem' | 'setItem'> = window.sessionStorage, now = Date.now()): boolean {
  let last: number | undefined;
  try { const raw = storage.getItem(KEY); last = raw === null ? undefined : Number(raw); } catch { last = undefined; }
  if (!mayReload(now, last)) return false;
  try { storage.setItem(KEY, String(now)); } catch { /* geen opslag: toch herladen, de browser begrenst zelf */ }
  window.location.reload();
  return true;
}

/** Vite meldt een mislukte chunk (JS of CSS van een lazy route) met het event `vite:preloadError`. */
export function installChunkRecovery(): void {
  window.addEventListener('vite:preloadError', event => {
    if (reloadOnce()) event.preventDefault();
  });
}
