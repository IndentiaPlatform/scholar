// Een concept blijft op dit apparaat staan tot het is voorgelegd of weggegooid.
import type { Artikel, Basis, WikiAntwoord } from '../../../shared/wiki.ts';

export interface Velden { titel: string; beschrijving: string; type: string; categorieen: string[]; andere_namen: string[] }
export interface Concept { op: string; adres: string; velden: Velden; doc: unknown; basis: Basis; /** Het artikel zoals het was toen het schrijven begon. */ oud: Artikel }
const voorvoegsel = (w: WikiAntwoord) => `scholar-wiki:${w.kb}:${w.ik.id}:`;
export const sleutel = (w: WikiAntwoord, wat: string) => voorvoegsel(w) + wat;
export function leesConcept(k: string): Concept | null {
  try { const c = JSON.parse(localStorage.getItem(k) ?? 'null') as Concept | null; return c && typeof c.op === 'string' && c.velden && c.basis?.zinnen && c.oud?.secties && c.doc ? c : null; } catch { return null; }
}
/** Geeft terug of het lukte: is de opslag van de browser vol of dicht, dan moet de schrijver dat weten. */
export function bewaar(k: string, c: Concept): boolean { try { localStorage.setItem(k, JSON.stringify(c)); return true; } catch { return false; } }
export const gooiWeg = (k: string) => { try { localStorage.removeItem(k); } catch { /* er stond niets */ } };
export function concepten(w: WikiAntwoord): { sleutel: string; c: Concept }[] {
  try { return Object.keys(localStorage).filter(k => k.startsWith(voorvoegsel(w))).flatMap(k => { const c = leesConcept(k); return c ? [{ sleutel: k, c }] : []; }).sort((a, b) => b.c.op.localeCompare(a.c.op)); } catch { return []; }
}
