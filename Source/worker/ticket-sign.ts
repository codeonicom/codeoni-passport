// Signs the short-lived tickets games use to learn who a player is. The check games run is shared/ticket-verify.ts.
import {
  DEV_TICKET_KEY_X,
  TICKET_ISSUER,
  base64UrlEncode,
  type TicketClaims,
} from '../shared/ticket-verify';

export const TICKET_SECONDS = 600;

/** Claims in the pinned order; the signature covers the exact text, so the order must not drift. */
export function ticketClaims(
  account: { id: string; kind: 'guest' | 'full'; display_name: string; handle: string | null },
  audience: string,
  now: number,
  mergedFrom: string | null,
): TicketClaims {
  const iat = Math.floor(now / 1000);
  const claims: TicketClaims = {
    iss: TICKET_ISSUER,
    aud: audience,
    sub: account.id,
    kind: account.kind,
    name: account.display_name,
    handle: account.handle,
    iat,
    exp: iat + TICKET_SECONDS,
  };
  if (mergedFrom !== null) claims.merged_from = mergedFrom;
  return claims;
}

// The key text must only ever come from configuration, never from a request.
// Imported keys are kept so each ticket does not re-parse the private JWK.
const keyCache = new Map<string, Promise<CryptoKey>>();
function importPrivateKey(jwkText: string): Promise<CryptoKey> {
  let key = keyCache.get(jwkText);
  if (!key) {
    key = crypto.subtle.importKey('jwk', JSON.parse(jwkText), { name: 'Ed25519' }, false, ['sign']);
    keyCache.set(jwkText, key);
    key.catch(() => keyCache.delete(jwkText));
  }
  return key;
}

// Throws when the key cannot sign, so the caller can find out before it makes anything: it is missing, not a JWK,
// or the committed dev key (whose private half is public) outside development mode.
export async function checkSigningKey(jwkText: string, dev: boolean): Promise<void> {
  const jwk = JSON.parse(jwkText) as { x?: unknown };
  if (!dev && jwk.x === DEV_TICKET_KEY_X)
    throw new Error('the development signing key is not allowed here');
  await importPrivateKey(jwkText);
}

// Claim order (and so the signed bytes) is guaranteed only when the claims come from ticketClaims.
export async function signTicket(claims: TicketClaims, privateKeyJwk: string): Promise<string> {
  const encode = (value: unknown) =>
    base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
  const signingInput = `${encode({ alg: 'EdDSA', typ: 'JWT' })}.${encode(claims)}`;
  const key = await importPrivateKey(privateKeyJwk);
  const signature = await crypto.subtle.sign(
    { name: 'Ed25519' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}
