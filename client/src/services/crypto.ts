/**
 * Cryptographic helpers using Web Crypto API.
 * Uses PBKDF2 with SHA-256 and 100,000 iterations for secure offline password verification.
 */

export function bufToHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

export function hexToBuf(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
  }
  return bytes
}

export function generateSalt(length = 16): Uint8Array {
  return window.crypto.getRandomValues(new Uint8Array(length))
}

export async function hashPasswordPBKDF2(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder()
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  )

  const derivedBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as any,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    256 // 256 bits = 32 bytes
  )

  return bufToHex(derivedBits)
}

export async function verifyPasswordPBKDF2(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  const salt = hexToBuf(saltHex)
  const computedHash = await hashPasswordPBKDF2(password, salt)
  return computedHash.toLowerCase() === expectedHashHex.toLowerCase()
}
