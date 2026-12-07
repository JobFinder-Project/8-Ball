/**
 * ChaCha20 (RFC 8439 §2.3), usado somente como PRF determinística do SBP.
 * A chave é a seed de 256 bits; nonce separa propriedade e par físico.
 * Implementação própria do algoritmo público, sem dependências/node:crypto no navegador.
 */
export function breakRandomBlock(
  key: readonly number[],
  nonce: readonly number[],
  counter = 0,
): Uint32Array {
  const initial = new Uint32Array([
    0x61707865,
    0x3320646e,
    0x79622d32,
    0x6b206574,
    ...key,
    counter,
    ...nonce,
  ]);
  if (key.length !== 8 || nonce.length !== 3) throw new Error('Chave/nonce inválidos');
  const x = initial.slice();
  const rotate = (n: number, bits: number) => (n << bits) | (n >>> (32 - bits));
  function quarter(a: number, b: number, c: number, d: number) {
    x[a] = x[a]! + x[b]!;
    x[d] = rotate(x[d]! ^ x[a]!, 16);
    x[c] = x[c]! + x[d]!;
    x[b] = rotate(x[b]! ^ x[c]!, 12);
    x[a] = x[a]! + x[b]!;
    x[d] = rotate(x[d]! ^ x[a]!, 8);
    x[c] = x[c]! + x[d]!;
    x[b] = rotate(x[b]! ^ x[c]!, 7);
  }
  for (let i = 0; i < 10; i++) {
    quarter(0, 4, 8, 12);
    quarter(1, 5, 9, 13);
    quarter(2, 6, 10, 14);
    quarter(3, 7, 11, 15);
    quarter(0, 5, 10, 15);
    quarter(1, 6, 11, 12);
    quarter(2, 7, 8, 13);
    quarter(3, 4, 9, 14);
  }
  for (let i = 0; i < 16; i++) x[i] = x[i]! + initial[i]!;
  return x;
}

export type BreakProperty =
  | 'restitution'
  | 'friction'
  | 'speed'
  | 'angle'
  | 'stiffness'
  | 'gap'
  | 'gap-x'
  | 'gap-y'
  | 'rack-row'
  | 'rack-angle'
  | 'rack-length'
  | 'rack-order';
const domains: Record<BreakProperty, number> = {
  restitution: 0x53425001,
  friction: 0x53425002,
  speed: 0x53425003,
  angle: 0x53425004,
  stiffness: 0x53425005,
  gap: 0x53425006,
  'gap-x': 0x53425007,
  'gap-y': 0x53425008,
  'rack-row': 0x53425009,
  'rack-angle': 0x5342500a,
  'rack-length': 0x5342500b,
  'rack-order': 0x5342500c,
};

/** Uniform scalar from a separate existing ChaCha PRF domain, no shared stream. */
export function breakUniform(seed: string, property: BreakProperty, a: number, b: number): number {
  if (!/^[\da-f]{64}$/i.test(seed)) throw new Error('SBP exige seed hexadecimal de 256 bits');
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0 && n < 16))
    throw new Error('Slot físico inválido');
  const key = Array.from({ length: 8 }, (_, i) =>
    Number.parseInt(
      seed
        .slice(i * 8, i * 8 + 8)
        .match(/../g)!
        .reverse()
        .join(''),
      16,
    ),
  );
  return (
    (breakRandomBlock(key, [domains[property], Math.min(a, b), Math.max(a, b)])[0]! + 0.5) /
    4294967296
  );
}

/** N(0,1) condicionada a [-3,3], não clamp. Nenhum estado de sorteio compartilhado. */
export function breakNormal(seed: string, property: BreakProperty, a: number, b: number): number {
  if (!/^[\da-f]{64}$/i.test(seed)) throw new Error('SBP exige seed hexadecimal de 256 bits');
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0 && n < 16))
    throw new Error('Slot físico inválido');
  const key = Array.from({ length: 8 }, (_, i) => {
    const bytes = seed.slice(i * 8, i * 8 + 8).match(/../g)!;
    return Number.parseInt(bytes.reverse().join(''), 16);
  });
  for (let counter = 0; ; counter++) {
    const words = breakRandomBlock(
      key,
      [domains[property], Math.min(a, b), Math.max(a, b)],
      counter,
    );
    for (let i = 0; i < 16; i += 2) {
      const u = (words[i]! + 0.5) / 4294967296,
        v = (words[i + 1]! + 0.5) / 4294967296;
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      if (Math.abs(z) <= 3) return z;
    }
  }
}
