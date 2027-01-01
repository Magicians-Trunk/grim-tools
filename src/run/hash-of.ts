/** The hash that a run knows the content of a file by. */

/** The base of hexadecimal digits. */
const HEX = 16;

/** The hexadecimal digits of a byte. */
const HEX_DIGITS = 2;

/** The SHA-256 hash of some bytes, as hexadecimal digits. */
export async function hashOf(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(HEX).padStart(HEX_DIGITS, '0'),
  ).join('');
}
