// The pure pieces of Google sign-in: the address to send the player to, and turning the code they come back
// with into a profile. No libraries; the routes live in google-route.ts.
import { base64UrlDecode, base64UrlEncode } from '../shared/ticket-verify';

export const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';

export interface GoogleProfile {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return base64UrlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export function googleAuthUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.href;
}

interface Input {
  clientId: string;
  clientSecret: string;
  code: string;
  verifier: string;
  redirectUri: string;
}

// Google's reply is untrusted input to this parser, so every step may fail and every failure is null.
// The id token's signature is not checked: it came straight from Google over TLS in answer to our own
// request (OpenID Connect Core 3.1.3.7), so only the claims that tie it to us are.
export async function exchangeGoogleCode(input: Input, fetchImpl: typeof fetch, now: number): Promise<GoogleProfile | null> {
  try {
    const reply = await fetchImpl(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        code_verifier: input.verifier,
        redirect_uri: input.redirectUri,
      }),
    });
    if (reply.status !== 200) return null;
    const idToken = ((await reply.json()) as { id_token?: unknown } | null)?.id_token;
    if (typeof idToken !== 'string') return null;
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1]))) as Record<string, unknown> | null;
    if (!claims || typeof claims !== 'object') return null;
    if (claims.aud !== input.clientId) return null;
    if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return null;
    if (typeof claims.sub !== 'string' || claims.sub === '') return null;
    if (typeof claims.email !== 'string' || claims.email === '') return null;
    return {
      subject: claims.sub,
      email: claims.email,
      // Strictly true: anything else (missing, "false", 1) counts as unverified.
      emailVerified: claims.email_verified === true || claims.email_verified === 'true',
      name: typeof claims.name === 'string' ? claims.name : null,
    };
  } catch {
    return null;
  }
}
