// Eén aanroep van een taalmodel (AgentGateway, LiteLLM, vLLM of een ander eindpunt met de API van OpenAI) met een JSON-antwoord, voor vertalen en samenvatten. Zonder nadenken vooraf: dat
// maakt het antwoord veel sneller en deze taken worden daarna door de computer nagerekend.
export interface ModelToegang { url: string; sleutel: string; fetch?: typeof fetch }
/** Zonder instelling vraagt Scholar uw eindpunt om het model `default`. Kies het uwe met SCHOLAR_LLM_MODEL. */
export const MODEL = 'default', RESERVE = 'default';
/** Het eindpunt of de verbinding faalt, niet de tekst. */
export class Stuk extends Error {}

/** Wat Scholar naast de standaardvelden meestuurt: geen nadenken vooraf. Niet elk eindpunt kent dat veld; met SCHOLAR_LLM_EXTRA (JSON) kiest u wat
 *  uw model ervoor nodig heeft, of `{}` voor niets. */
export function aanvulling(tekst: string | undefined = process.env.SCHOLAR_LLM_EXTRA): Record<string, unknown> {
  if (!tekst?.trim()) return { reasoning: { enabled: false } };
  const x: unknown = JSON.parse(tekst);
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('SCHOLAR_LLM_EXTRA is een JSON-object');
  return x as Record<string, unknown>;
}
/** Hoeveel er van een verzoek af moet: 0 niets, 1 de aanvulling, 2 ook wat strenge modellen weigeren. Per eindpunt en model geleerd. */
const geleerd = new Map<string, number>();
export const trapVan = (url: string, model: string): number => geleerd.get(`${url} ${model}`) ?? 0;
export const leer = (url: string, model: string, trap: number): void => void geleerd.set(`${url} ${model}`, trap);
export function pasAan(verzoek: Record<string, unknown>, trap: number): Record<string, unknown> {
  if (trap < 1) return Object.assign(verzoek, aanvulling());
  for (const k of Object.keys(aanvulling())) delete verzoek[k];
  if (trap < 2) return verzoek;
  delete verzoek.response_format; delete verzoek.temperature;
  if (verzoek.max_tokens !== undefined) { verzoek.max_completion_tokens = verzoek.max_tokens; delete verzoek.max_tokens; }
  return verzoek;
}
/** Een chatverzoek aan elk eindpunt dat de API van OpenAI spreekt. Weigert het een veld (400 of 422), dan gaat hetzelfde verzoek met minder velden. */
export async function chat(c: ModelToegang, verzoek: Record<string, unknown> & { model: string }, signal: AbortSignal): Promise<Response> {
  for (let trap = trapVan(c.url, verzoek.model); ; trap++) {
    const r = await (c.fetch ?? fetch)(`${c.url}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${c.sleutel}`, 'content-type': 'application/json' }, body: JSON.stringify(pasAan({ ...verzoek }, trap)), signal });
    if ((r.status !== 400 && r.status !== 422) || trap >= 2) { if (r.ok && trap) leer(c.url, verzoek.model, trap); return r; }
    await r.body?.cancel();
  }
}
/** Het JSON-object uit een antwoord, ook als er een codeblok, een denkstap of een zin omheen staat. */
export function jsonUit(tekst: string): unknown {
  const t = tekst.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s*```(?:json)?|```\s*$/g, '').trim();
  try { return JSON.parse(t); } catch (e) {
    const van = t.indexOf('{'), tot = t.lastIndexOf('}');
    if (van < 0 || tot <= van) throw e;
    return JSON.parse(t.slice(van, tot + 1));
  }
}

export async function vraagJson(c: ModelToegang, model: string, systeem: string, invoer: unknown, maxTokens: number, ms = 50_000, stop?: AbortSignal): Promise<unknown> {
  const verzoek = { model, temperature: 0, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: systeem }, { role: 'user', content: typeof invoer === 'string' ? invoer : JSON.stringify(invoer) }] };
  const r = await chat(c, verzoek, stop ? AbortSignal.any([AbortSignal.timeout(ms), stop]) : AbortSignal.timeout(ms)).catch(e => { throw new Stuk((e as Error).message); });
  if (!r.ok) { await r.body?.cancel(); throw new Stuk(`het taalmodel gaf ${r.status}`); }
  const a = (await r.json()) as { choices?: { finish_reason?: string; message?: { content?: string | null } }[] }, k = a.choices?.[0];
  if (k?.finish_reason === 'length' || !k?.message?.content) throw new Error(`geen volledig antwoord (${k?.finish_reason ?? 'leeg'})`);
  return jsonUit(k.message.content);
}

/** Voor een lichte aanroep die soms hapert: blijft het `na` ms stil of gaat het mis, dan gaat hij nog één keer uit. Het eerste goede antwoord telt; de andere stopt. */
export async function metTweede<T>(f: (stop: AbortSignal) => Promise<T>, na: number, ms: number, stop?: AbortSignal): Promise<T> {
  const klaar = new AbortController(), samen = AbortSignal.any([klaar.signal, AbortSignal.timeout(ms), ...(stop ? [stop] : [])]);
  let door!: () => void;
  const wacht = new Promise<void>(k => { door = k; }), klok = setTimeout(door, na), een = f(samen);
  een.catch(() => door());
  samen.addEventListener('abort', door, { once: true });
  try { return await Promise.any([een, wacht.then(() => { samen.throwIfAborted(); return f(samen); })]); }
  catch (e) { throw e instanceof AggregateError ? e.errors.at(-1) : e; }
  finally { clearTimeout(klok); klaar.abort(); }
}

/** Hoogstens zoveel aanroepen tegelijk; de rest wacht op zijn beurt. */
export class Poort {
  #vrij: number; readonly #wacht: (() => void)[] = [];
  constructor(tegelijk: number) { this.#vrij = tegelijk; }
  async beurt<T>(f: () => Promise<T>): Promise<T> {
    if (this.#vrij > 0) this.#vrij--; else await new Promise<void>(k => this.#wacht.push(k));
    try { return await f(); } finally { const w = this.#wacht.shift(); if (w) w(); else this.#vrij++; }
  }
}
