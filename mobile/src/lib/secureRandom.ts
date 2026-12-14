/**
 * Cross-platform CSPRNG helper.
 *
 * React Native Hermes does not guarantee `globalThis.crypto.getRandomValues`,
 * so we fall back to `expo-crypto` (native Android SecureRandom / iOS SecRandomCopyBytes).
 */
export function getSecureRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const webCrypto = (
    globalThis as { crypto?: { getRandomValues?: <T extends ArrayBufferView>(arr: T) => T } }
  ).crypto;
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
    return bytes;
  }

  try {
    const expoCrypto = require('expo-crypto') as {
      getRandomValues?: <T extends ArrayBufferView>(arr: T) => T;
      getRandomBytes?: (byteCount: number) => Uint8Array;
    };
    if (typeof expoCrypto.getRandomValues === 'function') {
      expoCrypto.getRandomValues(bytes);
      return bytes;
    }
    if (typeof expoCrypto.getRandomBytes === 'function') {
      return new Uint8Array(expoCrypto.getRandomBytes(length));
    }
  } catch {
    // Re-throw uniform error below.
  }

  throw new Error('Secure random number generator unavailable on this device.');
}
