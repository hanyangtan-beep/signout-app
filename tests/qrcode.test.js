import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr, qrSvg } from '../src/qrcode.js';

function assertFinder(modules, top, left) {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const expected = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) ? 1 : 0;
      assert.equal(modules[top + r][left + c], expected, `finder (${top},${left}) mismatch at ${r},${c}`);
    }
  }
}

test('encodeQr produces valid ISO/IEC 18004 structure across versions 1 to 10', () => {
  const samples = [
    { text: 'HI', minV: 1 },
    { text: 'https://mac.tail-example.ts.net/#case/42', minV: 3 },
    { text: 'https://mac.tail-example.ts.net/#browse?q=Sessile%20serrated%20lesion&system=Gastrointestinal', minV: 6 },
    { text: 'https://mac.tail-example.ts.net/#browse?q=' + 'a'.repeat(140), minV: 9 }
  ];
  for (const { text, minV } of samples) {
    const qr = encodeQr(text);
    assert.ok(qr.version >= minV && qr.version <= 10, `unexpected version ${qr.version}`);
    assert.equal(qr.size, 17 + qr.version * 4);
    assert.ok(qr.mask >= 0 && qr.mask <= 7);
    assertFinder(qr.modules, 0, 0);
    assertFinder(qr.modules, 0, qr.size - 7);
    assertFinder(qr.modules, qr.size - 7, 0);
    // Mandatory dark module at (size - 8, 8)
    assert.equal(qr.modules[qr.size - 8][8], 1);
    // Alternating timing pattern
    for (let i = 8; i < qr.size - 8; i += 1) {
      assert.equal(qr.modules[6][i], i % 2 === 0 ? 1 : 0);
      assert.equal(qr.modules[i][6], i % 2 === 0 ? 1 : 0);
    }
  }
});

test('qrSvg emits self-contained crisp SVG and rejects overlong payloads', () => {
  const svg = qrSvg('https://mac.tail-example.ts.net/#case/105', { pixelSize: 200, label: 'Case 105' });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('viewBox="0 0 '));
  assert.ok(svg.includes('<path fill="#111827" d="M'));
  assert.ok(svg.includes('aria-label="Case 105"'));
  assert.throws(() => encodeQr('x'.repeat(220)), /too long/i);
});
