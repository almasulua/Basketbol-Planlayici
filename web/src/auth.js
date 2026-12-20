// Şifre ve oturum yardımcıları (yalnızca Web Crypto; Cloudflare Workers ve Node 20+ ile çalışır)
const enc = new TextEncoder();

export const b64e = (u8) => btoa(String.fromCharCode(...u8));
export const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (u8) => b64e(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const newSalt = () => b64e(crypto.getRandomValues(new Uint8Array(16)));
export const newToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const newId = () => b64url(crypto.getRandomValues(new Uint8Array(9)));

export async function pbkdf2(password, saltB64, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64d(saltB64), iterations },
    key,
    256
  );
  return b64e(new Uint8Array(bits));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function verifyPassword(password, saltB64, iterations, expected) {
  return safeEqual(await pbkdf2(password, saltB64, iterations), expected);
}

export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Karıştırılan harfler (0/O, 1/l/I) olmayan, telefonda yazması kolay şifre
export function randomPassword(len = 10) {
  const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const limit = 256 - (256 % A.length);
  let out = '';
  while (out.length < len) {
    for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) {
      if (b < limit && out.length < len) out += A[b % A.length];
    }
  }
  return out;
}
