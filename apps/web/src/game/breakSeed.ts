/** Fonte independente de embaralhamento, texturas e áudio; nunca cai para Math.random. */
export function secureBreakSeed(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
