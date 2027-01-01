/** Deterministic pseudo-random generator (mulberry32), so seeds are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HEX = '0123456789abcdef'

/** A deterministic UUID v4 built from a PRNG, so seeds are reproducible. */
export function uuidFromRandom(rand: () => number): string {
  const chars: string[] = []
  for (let i = 0; i < 32; i++) chars.push(HEX[Math.floor(rand() * 16)])
  chars[12] = '4'
  chars[16] = '89ab'[Math.floor(rand() * 4)]
  const s = chars.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A short ticket code, e.g. `T0001A7K2`. */
export function ticketCode(index: number, rand: () => number): string {
  let suffix = ''
  for (let i = 0; i < 4; i++) suffix += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)]
  return `T${index.toString(36).toUpperCase().padStart(5, '0')}${suffix}`
}

/** Picks an index from a cumulative weight list using a PRNG. */
export function pickWeighted(cumulative: number[], rand: () => number): number {
  const total = cumulative[cumulative.length - 1]
  const r = rand() * total
  let low = 0
  let high = cumulative.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (cumulative[mid] < r) low = mid + 1
    else high = mid
  }
  return low
}