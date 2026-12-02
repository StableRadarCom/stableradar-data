// unit test for sign() / timingSafeEqual(). Run: node scripts/test-hmac.mjs
import { sign, timingSafeEqual } from './hmac.mjs';

const key = 'test-key-not-used-in-production';
const body = '{"collector":"gha","ok":1,"doc":{"v":1}}';
const a = await sign(key, 29937580, body);
const b = await sign(key, 29937580, body);
const c = await sign(key, 29937581, body);
if (!/^[0-9a-f]{64}$/.test(a)) throw new Error('sig not 32-byte hex');
if (a !== b) throw new Error('sign is not stable');
if (a === c) throw new Error('different minute must change the signature');
if (!timingSafeEqual(a, b)) throw new Error('equal sigs should match');
if (timingSafeEqual(a, c)) throw new Error('different sigs should not match');
if (timingSafeEqual(a, a.slice(0, 63))) throw new Error('length mismatch should fail');
if (timingSafeEqual(a, null) || timingSafeEqual(null, a)) throw new Error('null should fail');
console.log('ok hmac tests');
