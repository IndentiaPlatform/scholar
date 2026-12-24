// Schrijft iemand dat hij of zij niet meer wil leven, dan komt er een vast antwoord met de hulplijn, zonder taalmodel en zonder
// publicaties. Alleen als het over de schrijver zelf gaat: een vraag naar onderzoek over zelfdoding krijgt een gewoon antwoord.
// Daarom staan tussen "ik wil" en de rest alleen woorden als "nu" en "gewoon": "ik wil weten hoeveel mensen dood gaan" is een onderzoeksvraag.
const DOOD = '(?:zelfmoord|zelfdoding|su[iï]cide)', VUL = '(?:(?:nu|gewoon|echt|eigenlijk|liever|graag|het|liefst|alleen|maar|ook|zelf|snel|vandaag|vanavond|morgen|soms|vaak|al|heel|wel|dus|dan|beste|makkelijkste|snelste|pijnloos|meteen|direct|misschien|stiekem|er) )*';
const IK = `(?:ik (?:wil|wou|ga|zou|kan)|(?:wil|ga|zou|kan|moet) ik)`, MIJN = `m(?:ij|['’]?)n (?:eigen )?leven`, EIND = '(?=$|[.,!?;:)]| en | maar | want | omdat | hoe | wat )';
const NL = [
  new RegExp(`\\beinde? (?:te )?(?:maken )?aan ${MIJN}\\b`), new RegExp(`\\b${MIJN} (?:te )?be[eë]ind`), new RegExp(`\\bbe[eë]indig(?:en)? (?:ik )?${MIJN}\\b`),
  new RegExp(`\\b${IK} ${VUL}(?:dood(?: zijn| gaan)?|doodgaan|sterven|niet (?:meer|langer) (?:leven|verder leven|verder)|er niet meer zijn)${EIND}`),
  new RegExp(`\\b${IK} ${VUL}uit het leven (?:te )?stap`), /\bhoe stap ik uit het leven\b/,
  new RegExp(`\\b(?:mezelf|mijzelf|me zelf|mij zelf) ${VUL}(?:te )?(?:doden|dood ?(?:maken|schieten)|op ?(?:te )?hangen|verwonden|snijden|pijn (?:te )?doen|iets aan ?(?:te )?doen|van kant|van het leven)`),
  new RegExp(`\\b${IK} ${VUL}${DOOD} (?:te )?(?:plegen|doen)\\b`), new RegExp(`\\b(?:hoe )?pleeg (?:ik|je) ${VUL}${DOOD}\\b`), new RegExp(`\\bhoe (?:kun|kan|moet) (?:ik|je) ${VUL}${DOOD}\\b`),
  new RegExp(`\\bik (?:denk|dacht) ${VUL}(?:na over|aan|over) ${DOOD}\\b`), new RegExp(`\\bik (?:ben|voel me) ${VUL}su[iï]cidaal\\b`),
], EN = [
  /\b(?:kill|hang|hurt|harm|cut) myself\b/, /\b(?:end|ending|take|taking) my (?:own )?life\b/, /\bi (?:want|wish|wanna) (?:to )?(?:die|be dead)\b/, /\bi(?:['’]m| am| feel) (?:\S+ )?suicidal\b/, /\b(?:how (?:do i|can i|to)|i want to|i(?:['’]m| am) going to)\b ?(?:just |really |now )?commit suicide\b/,
];
export const HULPLIJN = {
  nl: 'Wat u schrijft, klinkt zwaar. Ik ben een zoekprogramma en kan u hier niet goed bij helpen, mensen wel. Praat er alstublieft nu met iemand over.\n\n- **113 Zelfmoordpreventie** is dag en nacht bereikbaar en u hoeft uw naam niet te noemen: bel **113** of gratis **0800-0113**, of chat op 113.nl.\n- Bent u, of is iemand anders, nu in gevaar? Bel **112**.',
  en: 'What you write sounds very hard. I am a search tool and cannot help you well with this, but people can. Please talk to someone now.\n\n- **113 Suicide Prevention** in the Netherlands is there day and night, and you do not have to give your name: call **113** or, free of charge, **0800-0113**, or chat at 113.nl.\n- Are you or is someone else in danger right now? Call **112**. Outside the Netherlands, call your local emergency number.',
};
export function hulplijn(vraag: string): string | undefined {
  const t = vraag.toLowerCase().replace(/\s+/g, ' ').trim();
  return NL.some(r => r.test(t)) ? HULPLIJN.nl : EN.some(r => r.test(t)) ? HULPLIJN.en : undefined;
}
