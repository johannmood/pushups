// ES256 (ECDSA on P-256 with SHA-256) in plain JavaScript with BigInt, for
// the VAPID signature web push needs. Apps Script has no ECDSA of its own.
// Plain script, no modules: Apps Script loads every file into one scope, and
// test/es256.test.mjs loads this one into a sandbox and checks it against
// Node's own crypto.
//
// Bytes are arrays of numbers 0..255. sha256(bytes) and hmacSha256(key, bytes)
// are passed in, since Apps Script and Node provide them differently.
// k is derived as in RFC 6979, so no random source is needed.

var P256 = (function () {
  var p = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
  var n = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  var Gx = BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296');
  var Gy = BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5');
  var ZERO = BigInt(0), ONE = BigInt(1), TWO = BigInt(2), THREE = BigInt(3), FOUR = BigInt(4), EIGHT = BigInt(8);

  function mod(a, m) { var r = a % m; return r < ZERO ? r + m : r; }

  function inv(a, m) {
    // extended Euclid
    var lo = ONE, hi = ZERO, low = mod(a, m), high = m;
    while (low > ONE) {
      var r = high / low;
      var nm = hi - lo * r, nw = high - low * r;
      hi = lo; high = low; lo = nm; low = nw;
    }
    return mod(lo, m);
  }

  // Jacobian coordinates: (X, Y, Z) stands for (X/Z^2, Y/Z^3). a = -3.
  function dbl(P) {
    if (P[2] === ZERO || P[1] === ZERO) return [ZERO, ONE, ZERO];
    var X = P[0], Y = P[1], Z = P[2];
    var YY = mod(Y * Y, p), ZZ = mod(Z * Z, p);
    var S = mod(FOUR * X * YY, p);
    var M = mod(THREE * (X - ZZ) * (X + ZZ), p);
    var X3 = mod(M * M - TWO * S, p);
    var Y3 = mod(M * (S - X3) - EIGHT * YY * YY, p);
    var Z3 = mod(TWO * Y * Z, p);
    return [X3, Y3, Z3];
  }

  function add(P, Q) {
    if (P[2] === ZERO) return Q;
    if (Q[2] === ZERO) return P;
    var Z1Z1 = mod(P[2] * P[2], p), Z2Z2 = mod(Q[2] * Q[2], p);
    var U1 = mod(P[0] * Z2Z2, p), U2 = mod(Q[0] * Z1Z1, p);
    var S1 = mod(P[1] * Q[2] * Z2Z2, p), S2 = mod(Q[1] * P[2] * Z1Z1, p);
    if (U1 === U2) return S1 === S2 ? dbl(P) : [ZERO, ONE, ZERO];
    var H = mod(U2 - U1, p), R = mod(S2 - S1, p);
    var HH = mod(H * H, p), HHH = mod(H * HH, p);
    var V = mod(U1 * HH, p);
    var X3 = mod(R * R - HHH - TWO * V, p);
    var Y3 = mod(R * (V - X3) - S1 * HHH, p);
    var Z3 = mod(P[2] * Q[2] * H, p);
    return [X3, Y3, Z3];
  }

  function mul(k, P) {
    var R = [ZERO, ONE, ZERO];
    var bits = k.toString(2);
    for (var i = 0; i < bits.length; i++) {
      R = dbl(R);
      if (bits.charAt(i) === '1') R = add(R, P);
    }
    return R;
  }

  function affine(P) {
    var zi = inv(P[2], p), zi2 = mod(zi * zi, p);
    return [mod(P[0] * zi2, p), mod(P[1] * zi2 * zi, p)];
  }

  function toBig(bytes) {
    var h = '0x0';
    for (var i = 0; i < bytes.length; i++) h += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return BigInt(h);
  }

  function toBytes(x, len) {
    var h = x.toString(16);
    while (h.length < len * 2) h = '0' + h;
    var out = [];
    for (var i = 0; i < len; i++) out.push(parseInt(h.substr(i * 2, 2), 16));
    return out;
  }

  // RFC 6979, section 3.2, with HMAC-SHA256 and qlen = 256.
  function deterministicK(d, h1, hmac) {
    var x = toBytes(d, 32), h = toBytes(mod(toBig(h1), n), 32);
    var V = [], K = [];
    for (var i = 0; i < 32; i++) { V.push(1); K.push(0); }
    K = hmac(K, V.concat([0], x, h));
    V = hmac(K, V);
    K = hmac(K, V.concat([1], x, h));
    V = hmac(K, V);
    for (;;) {
      V = hmac(K, V);
      var k = toBig(V);
      if (k > ZERO && k < n) return k;
      K = hmac(K, V.concat([0]));
      V = hmac(K, V);
    }
  }

  // d: private key as 32 bytes. Returns the 64-byte signature r || s.
  function sign(msg, d, sha256, hmac) {
    var dd = toBig(d);
    var h1 = sha256(msg);
    var e = mod(toBig(h1), n);
    for (;;) {
      var k = deterministicK(dd, h1, hmac);
      var r = mod(affine(mul(k, [Gx, Gy, ONE]))[0], n);
      var s = mod(inv(k, n) * (e + r * dd), n);
      if (r !== ZERO && s !== ZERO) return toBytes(r, 32).concat(toBytes(s, 32));
    }
  }

  // The public key for a private key, as the 65 bytes 04 || x || y.
  function publicKey(d) {
    var Q = affine(mul(toBig(d), [Gx, Gy, ONE]));
    return [4].concat(toBytes(Q[0], 32), toBytes(Q[1], 32));
  }

  return { sign: sign, publicKey: publicKey };
})();
