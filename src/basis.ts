/** Op demo.using.indentia.ai staat Scholar onder /scholar, op scholar.indentia.ai bovenaan. De bestanden zelf staan altijd onder het gebouwde pad. */
export const basisVan = (pad: string, bouw: string) => (pad === bouw || pad.startsWith(`${bouw}/`) ? bouw : '');
