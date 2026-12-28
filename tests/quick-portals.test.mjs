import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('QuickPortalsStrip renders all six agent portals as a Liquid Glass mobile widget grid', () => {
  const portals = readText('src/data/portals.ts');
  for (const id of ['gateway_hcms', 'surelc', 'integrity', 'diligence', 'diligence_submit', 'americo_demo']) {
    assert.ok(portals.includes(`id: '${id}'`), `Missing portal ${id}`);
  }

  const strip = readText('src/components/QuickPortalsStrip.tsx');
  assert.match(strip, /grid-cols-2/, 'Mobile layout must use a 2-column widget grid');
  assert.match(strip, /backdrop-blur-xl/, 'Widget buttons must use Liquid Glass blur');
  assert.match(strip, /bg-\[var\(--glass-bg\)\]/, 'Widget buttons must adapt to all 3 themes via --glass-bg');
  assert.match(strip, /border-\[var\(--glass-border-outer\)\]/, 'Widget buttons must adapt to all 3 themes via --glass-border-outer');
  assert.match(strip, /diligence_submit/, 'diligence_submit must have a dedicated icon');
  assert.match(strip, /min-h-\[108px\]/, 'Widget buttons must provide generous mobile tap targets');
});
