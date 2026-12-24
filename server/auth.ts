// Wie is dit? Patroon van indentia/ils server/auth.ts, zonder rollen: iedereen in de tenant mag lezen en oordelen.
//  gateway: Kong heeft de gebruiker al aangemeld (Zitadel) en zet X-Auth-Request-* en X-Tenant-Handle. Kong verwijdert
//           die headers uit het verzoek van de client, en een NetworkPolicy laat alleen de gateway bij de pod.
//           Met `openbaar` laat Kong ook verzoeken zonder aanmelding door, met X-Indentia-Gate-Anonymous: 1. Die kop haalt
//           Kong ook uit het verzoek van de client. Zo iemand is een bezoeker (server/bezoeker.ts).
//  local:   één vaste gebruiker, alleen op loopback.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Sessie } from '../shared/types.ts';
import { BEWAARDAGEN, Bezoekers, type Bezoek } from './bezoeker.ts';
import { HttpError } from './http.ts';

export interface Gebruiker { sub: string; naam: string; email?: string; csrf: string; /** Niet aangemeld. */ gast?: Bezoek }
export interface AuthOpties { mode: string; geheimBestand: string; origins: string[]; bind: string; tenant: string; /** Ook zonder aanmelding. */ openbaar?: boolean; /** Adres van de omgeving waar u zich aanmeldt en afmeldt, bijvoorbeeld https://demo.using.indentia.ai. */ platform?: string; basis?: string; /** Waar afmelden naartoe gaat, als dat niet /logout van de omgeving is. */ afmelden?: string; /** Uitgever van de accounts, voor de uitleg op het scherm. */ uitgever?: string; /** Het taalmodel is van de organisatie zelf. */ eigenModel?: boolean }

const kop = (req: IncomingMessage, n: string): string | undefined => {
  const v = req.headers[n], t = Array.isArray(v) ? v[0] : v;
  return t?.trim() ? t.trim().slice(0, 320) : undefined;
};

export class Auth {
  readonly mode: 'gateway' | 'local';
  readonly #sleutel: Buffer;
  readonly #origins: Set<string>;
  readonly #tenant: string;
  readonly #bezoekers?: Bezoekers;
  readonly #links: { aanmelden: string; afmelden: string };
  readonly #uitleg: Pick<Sessie, 'accountBij' | 'eigenModel'>;
  constructor(o: AuthOpties) {
    if (o.mode !== 'gateway' && o.mode !== 'local') throw new Error(`Onbekende AUTH_MODE: ${o.mode} (local | gateway)`);
    if (o.mode === 'local' && !['127.0.0.1', 'localhost', '::1'].includes(o.bind)) throw new Error('AUTH_MODE=local mag alleen op loopback luisteren.');
    if (o.mode === 'gateway' && !o.origins.length) throw new Error('AUTH_MODE=gateway vraagt ALLOWED_ORIGINS.');
    this.mode = o.mode; this.#origins = new Set(o.origins); this.#tenant = o.tenant;
    const g = geheim(o.geheimBestand), p = (o.platform ?? '').replace(/\/$/, '');
    this.#sleutel = createHmac('sha256', g).update('scholar-csrf').digest();
    if (o.openbaar && o.mode === 'gateway') this.#bezoekers = new Bezoekers(g);
    this.#links = { aanmelden: `${p}${o.basis ?? ''}/aanmelden`, afmelden: o.afmelden || `${p}/logout` };
    this.#uitleg = { ...(o.uitgever ? { accountBij: new URL(o.uitgever).host } : {}), ...(o.eigenModel ? { eigenModel: true } : {}) };
  }
  lees(req: IncomingMessage): Gebruiker {
    if (this.mode === 'local') return this.#maak('lokaal', 'Lokale gebruiker');
    const sub = kop(req, 'x-auth-request-subject');
    if (!sub && this.#bezoekers && kop(req, 'x-indentia-gate-anonymous') === '1') {
      const b = this.#bezoekers.lees(req.headers.cookie, kop(req, 'x-real-ip'));
      return { ...this.#maak(b.sub, 'Bezoeker'), gast: b };
    }
    if (!sub) throw new HttpError(401, 'aanmelden', 'Er is geen geldige sessie. Laad de pagina opnieuw.');
    const tenant = kop(req, 'x-tenant-handle');
    if (tenant && tenant !== this.#tenant) throw new HttpError(403, 'geweigerd', 'Deze sessie hoort bij een andere omgeving.');
    const email = kop(req, 'x-auth-request-email');
    return this.#maak(sub, kop(req, 'x-auth-request-preferred-username') ?? kop(req, 'x-auth-request-user') ?? email ?? sub, email);
  }
  #maak(sub: string, naam: string, email?: string): Gebruiker {
    return { sub, naam, ...(email ? { email } : {}), csrf: createHmac('sha256', this.#sleutel).update(sub).digest('base64url') };
  }
  /** Op elke wijziging: het verzoek komt van onze eigen pagina en draagt het token van deze gebruiker. */
  controleer(req: IncomingMessage, g: Gebruiker): void {
    const o = req.headers.origin;
    if (this.mode === 'gateway' ? typeof o !== 'string' || !this.#origins.has(o) : typeof o === 'string' && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) {
      throw new HttpError(403, 'geweigerd', 'Deze aanvraag komt niet van de applicatie.');
    }
    if (g.gast?.nieuw) throw new HttpError(403, 'geweigerd', 'Uw browser stuurt het cookie van Scholar niet mee. Sta cookies toe voor deze site, of ververs de pagina.');
    const t = Buffer.from(kop(req, 'x-csrf-token') ?? ''), e = Buffer.from(g.csrf);
    if (t.length !== e.length || !timingSafeEqual(t, e)) throw new HttpError(403, 'geweigerd', 'De beveiligingscode ontbreekt of is verlopen. Ververs de pagina.');
  }
  /** `name` en `email` bovenin zijn voor het gebruikersmenu van de platformschil. */
  sessie(g: Gebruiker): Sessie & { name: string; email?: string } { return { mode: this.mode, ...this.#uitleg, ...(this.mode === 'gateway' ? this.#links : {}), ...(g.gast ? { gast: true, bewaardagen: BEWAARDAGEN } : {}), name: g.naam, ...(g.email ? { email: g.email } : {}), user: { id: g.sub, name: g.naam, ...(g.email ? { email: g.email } : {}) }, csrf: g.csrf }; }
}

function geheim(bestand: string): Buffer {
  if (existsSync(bestand)) { const v = readFileSync(bestand); if (v.length >= 32) return v; }
  const v = randomBytes(48);
  mkdirSync(dirname(bestand), { recursive: true });
  writeFileSync(bestand, v, { mode: 0o600 });
  return v;
}
