// The hand-written ES256 in push/es256.js against Node's crypto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const ctx = { BigInt };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../push/es256.js', import.meta.url), 'utf8') + '\nthis.P256 = P256;', ctx);
const { P256 } = ctx;

const sha256 = bytes => [...crypto.createHash('sha256').update(Buffer.from(bytes)).digest()];
const hmac = (key, bytes) => [...crypto.createHmac('sha256', Buffer.from(key)).update(Buffer.from(bytes)).digest()];

function keyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const d = [...Buffer.from(jwk.d, 'base64url')];
  const raw = [...publicKey.export({ format: 'der', type: 'spki' }).subarray(-65)];
  return { d, raw, publicKey };
}

test('public key from the private key matches', () => {
  for (let i = 0; i < 5; i++) {
    const k = keyPair();
    assert.equal(Buffer.from(P256.publicKey(k.d)).toString("hex"), Buffer.from(k.raw).toString("hex"));
  }
});

test('signatures verify with Node crypto', () => {
  for (let i = 0; i < 10; i++) {
    const k = keyPair();
    const msg = [...Buffer.from(`eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.message-${i}-${Math.random()}`)];
    const sig = P256.sign(msg, k.d, sha256, hmac);
    assert.equal(sig.length, 64);
    const ok = crypto.verify('sha256', Buffer.from(msg), { key: k.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig));
    assert.ok(ok, `signature ${i} did not verify`);
  }
});

test('RFC 6979 test vector (P-256, SHA-256, "sample")', () => {
  const d = [...Buffer.from('C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721', 'hex')];
  const sig = Buffer.from(P256.sign([...Buffer.from('sample')], d, sha256, hmac)).toString('hex').toUpperCase();
  assert.equal(sig,
    'EFD48B2AACB6A8FD1140DD9CD45E81D69D2C877B56AAF991C34D0EA84EAF3716' +
    'F7CB1C942D657C41D436C7A1B6E29F65F3E900DBB9AFF4064DC4AB2F843ACDA8');
});
