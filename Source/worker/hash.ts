// Hex text and SHA-256 fingerprints. Secrets, limit keys and sign-in links are stored only as hashes.

export function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Limit keys hash emails and IPs so no raw address is stored. Sessions and sign-in links use it for their token fingerprints.
export async function sha256Hex(text: string): Promise<string> {
  return toHex(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
  );
}
