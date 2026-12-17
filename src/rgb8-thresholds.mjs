export const RGB8_THRESHOLDS = /* @__PURE__ */ (() => {
  const u = new Uint32Array(256), f = new Float32Array(u.buffer), w = new Uint32Array(1), v = new Float32Array(w.buffer);
  const root = (A, n) => { let r = 1; for (let i = 0; i < 99; i++) { const q = r * r; r = ((n - 1) * r + A / (n == 3 ? q : q * q)) / n; } return r; };
  const level = bits => {
    w[0] = bits;
    const x = v[0], y = x * x, t = Math.fround(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.sqrt(Math.sqrt(root(y * y * x, 3))) - 0.055) * 255 + 0.5;
    return t >= 255.5 ? 255 : t >= 1 ? t | 0 : 0;
  };
  for (let k = 1, prev = 0; k < 256; k++) {
    const a = (k - 0.5) / 255, c = (a + 0.055) / 1.055, d = c * c * c * c;
    v[0] = a <= 0.04045 ? a / 12.92 : root(d * d * d, 5);
    let low = Math.max(prev, w[0] - 4);
    while (low > prev && level(low - 1) >= k) low--;
    while (level(low) < k) low++;
    u[k] = prev = low;
  }
  return f;
})();
