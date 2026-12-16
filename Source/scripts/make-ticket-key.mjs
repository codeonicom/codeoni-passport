// Makes an Ed25519 key pair for signing tickets and prints it as JSON: { privateKey, publicKey } (both JWK).
// The committed dev key came from this script. The owner runs it again for the live key and keeps the private half secret.
import { webcrypto } from 'node:crypto';

const pair = await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const privateKey = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
const publicKey = await webcrypto.subtle.exportKey('jwk', pair.publicKey);
console.log(JSON.stringify({ privateKey, publicKey }, null, 2));
