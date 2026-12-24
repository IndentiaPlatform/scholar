// Wat weten we van een begrip uit een rapport? Eén regel voor server en scherm.
import type { TermIn, TermKort } from './types.ts';

/** Eerst een zin die het zelf uitlegt, dan de omschrijving van het model, dan een gewone zin. Staat er alleen het woord, dan is er niets te citeren. */
export const soortVan = (v: TermIn): TermKort['soort'] => (v.bepaling ? 'letterlijk' : v.omschrijving ? 'model' : v.citaat.split(/\s+/).length < 6 ? 'genoemd' : 'zin');
