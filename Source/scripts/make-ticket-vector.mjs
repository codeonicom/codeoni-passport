// Writes shared/ticket-vector.json: one known-good ticket that every game's copy of ticket-verify.ts must accept.
// It signs with Node's WebCrypto on its own, not with worker/ticket-sign.ts, so the two implementations check each other.
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const key = JSON.parse(
  readFileSync(new URL('../tests/dev-ticket-key.json', import.meta.url), 'utf8'),
);

const claims = {
  iss: 'https://passport.codeoni.com',
  aud: 'bingo',
  sub: 'test-account',
  kind: 'full',
  name: 'Test Player',
  handle: 'test_player',
  iat: 1800000000,
  exp: 1800000600,
  merged_from: 'test-guest',
};
const signingInput = `${b64url(Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })))}.${b64url(Buffer.from(JSON.stringify(claims)))}`;
const privateKey = await webcrypto.subtle.importKey(
  'jwk',
  key.privateKey,
  { name: 'Ed25519' },
  false,
  ['sign'],
);
const signature = await webcrypto.subtle.sign(
  { name: 'Ed25519' },
  privateKey,
  Buffer.from(signingInput),
);

const vector = {
  publicKey: key.publicKey,
  now: 1800000300000,
  ticket: `${signingInput}.${b64url(new Uint8Array(signature))}`,
  claims,
};
writeFileSync(
  new URL('../shared/ticket-vector.json', import.meta.url),
  JSON.stringify(vector, null, 2) + '\n',
);
