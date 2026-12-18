/**
 * Ende-zu-Ende-Verschlüsselung für den Sync.
 *
 * Aus einem zufälligen 256-Bit-Schlüssel (dem Kopplungscode) werden abgeleitet:
 *  - die Tresor-ID, unter der der Server speichert,
 *  - ein Zugangstoken, das der Server nur gehasht kennt,
 *  - der AES-GCM-Schlüssel für die Inhalte.
 * Der Server sieht nie den Code und nie Klartext.
 */

const enc = new TextEncoder()
const dec = new TextDecoder()

export function toBase64Url(bytes: Uint8Array): string {
  let s = ''
  bytes.forEach((b) => (s += String.fromCharCode(b)))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Neuer Kopplungscode (43 Zeichen). */
export function generateCode(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
}

/** Prüft und normalisiert einen eingegebenen Code. */
export function normalizeCode(input: string): string | null {
  const code = input.trim().replace(/\s+/g, '')
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) return null
  return fromBase64Url(code).length === 32 ? code : null
}

export interface VaultKeys {
  id: string
  token: string
  key: CryptoKey
}

async function derive(raw: Uint8Array<ArrayBuffer>, label: string): Promise<ArrayBuffer> {
  const material = new Uint8Array([...enc.encode(`ironymous/${label}/`), ...raw])
  return crypto.subtle.digest('SHA-256', material)
}

export async function deriveVault(code: string): Promise<VaultKeys> {
  const raw = fromBase64Url(code)
  const [id, token, keyBytes] = await Promise.all([derive(raw, 'id'), derive(raw, 'token'), derive(raw, 'key')])
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { id: toHex(id), token: toHex(token), key }
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)))
  const out = new Uint8Array(iv.length + data.byteLength)
  out.set(iv)
  out.set(new Uint8Array(data), iv.length)
  return toBase64Url(out)
}

export async function decryptJson<T>(key: CryptoKey, blob: string): Promise<T> {
  const bytes = fromBase64Url(blob)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))
  return JSON.parse(dec.decode(plain)) as T
}
