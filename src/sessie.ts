import { createContext, useContext } from 'react';
import type { Sessie } from '../shared/types.ts';

/** De sessie van deze gebruiker, voor onderdelen die weten moeten wat de server aanbiedt. */
export const SessieContext = createContext<Partial<Sessie>>({});
export const useSessie = () => useContext(SessieContext);
/** Waar tekst naartoe gaat die een taalmodel leest. Dat verschilt per installatie, en wie iets invoert moet het weten. */
export const useWaarheen = () => (useSessie().eigenModel ? 'naar het taalmodel van uw organisatie' : 'via de gateway van Indentia naar een taalmodel in de cloud');
/** Waar de accounts staan, bijvoorbeeld auth.indentia.ai. */
export const useAccount = () => { const { accountBij } = useSessie(); return accountBij ? `uw account op ${accountBij}` : 'uw account'; };
