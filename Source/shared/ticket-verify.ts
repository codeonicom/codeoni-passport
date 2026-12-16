// Copied verbatim into every CodeOni game. Change it here first, then copy; `ticket-vector.json` must still pass in both places.
// It imports nothing, so it runs unchanged in Workers and Node 22.

export const TICKET_ISSUER = 'https://passport.codeoni.com';

// The public half (`x`) of the dev signing key committed in the codeoni-passport repo (Source/tests/dev-ticket-key.json).
// Its private half is public, so anyone can forge tickets with it: the service refuses to sign with it outside
// development mode, and a game should refuse to trust a public key whose `x` equals this.
export const DEV_TICKET_KEY_X = 'xFnJzPduavLnTik0tz0dENtX0hOh7aZEJzWDmxrZaeY';

export interface TicketClaims {
  iss: string;
  aud: string;
  sub: string;
  kind: 'guest' | 'full';
  name: string;
  handle: string | null;
  iat: number;
  exp: number;
  merged_from?: string;
}

const MAX_TICKET_LENGTH = 4096;
const CLOCK_SKEW_MS = 60_000;
const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(text: string): Uint8Array {
  if (!BASE64URL.test(text) || text.length % 4 === 1) throw new Error('not base64url');
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // atob ignores unused trailing bits, so several spellings decode alike; only the one canonical spelling is accepted.
  if (base64UrlEncode(bytes) !== text) throw new Error('not canonical base64url');
  return bytes;
}

// The key text must only ever come from configuration, never from a request.
// Imported keys are kept so a busy game does not parse the same JWK on every request.
const keyCache = new Map<string, Promise<CryptoKey>>();
function importPublicKey(jwkText: string): Promise<CryptoKey> {
  let key = keyCache.get(jwkText);
  if (!key) {
    key = crypto.subtle.importKey('jwk', JSON.parse(jwkText), { name: 'Ed25519' }, false, ['verify']);
    keyCache.set(jwkText, key);
    // A key that failed to import must not stay cached as a failure forever.
    key.catch(() => keyCache.delete(jwkText));
  }
  return key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The ticket's claims if it is genuine, meant for `audience` and current at `now` (milliseconds); otherwise null. Never throws. */
export async function verifyTicket(ticket: unknown, publicKeyJwk: string | undefined, audience: string, now: number): Promise<TicketClaims | null> {
  try {
    if (typeof ticket !== 'string' || ticket.length > MAX_TICKET_LENGTH) return null;
    if (typeof publicKeyJwk !== 'string' || publicKeyJwk === '') return null;
    const parts = ticket.split('.');
    if (parts.length !== 3) return null;
    const [headerText, payloadText, signatureText] = parts;

    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerText)));
    if (!isRecord(header) || header.alg !== 'EdDSA' || header.typ !== 'JWT') return null;

    const signature = base64UrlDecode(signatureText);
    if (signature.length !== 64) return null;
    const key = await importPublicKey(publicKeyJwk);
    const signedBytes = new TextEncoder().encode(`${headerText}.${payloadText}`);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, signedBytes))) return null;

    // Only after the signature holds do we trust the payload enough to read it.
    const c = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadText)));
    if (!isRecord(c)) return null;
    if (c.iss !== TICKET_ISSUER || c.aud !== audience) return null;
    if (typeof c.sub !== 'string' || c.sub === '' || typeof c.name !== 'string') return null;
    if (c.kind !== 'guest' && c.kind !== 'full') return null;
    if (c.handle !== null && typeof c.handle !== 'string') return null;
    if (typeof c.iat !== 'number' || typeof c.exp !== 'number' || !Number.isFinite(c.iat) || !Number.isFinite(c.exp)) return null;
    if (c.merged_from !== undefined && typeof c.merged_from !== 'string') return null;
    if (!(c.exp * 1000 > now) || !(c.iat * 1000 <= now + CLOCK_SKEW_MS)) return null;

    const claims: TicketClaims = { iss: c.iss, aud: c.aud, sub: c.sub, kind: c.kind, name: c.name, handle: c.handle, iat: c.iat, exp: c.exp };
    if (c.merged_from !== undefined) claims.merged_from = c.merged_from;
    return claims;
  } catch {
    return null;
  }
}
