import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  THEME_ORDER,
  THEME_OPTIONS,
  cycleTheme,
  getStatusBarStyle,
  getThemeColor,
  getThemeLabel,
  normalizeAppearance,
  resolveAppearance,
  resolveTheme,
} from '../src/utils/theme.ts';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('theme helpers support Standard, Black, White, System, and legacy dark/light migration', () => {
  assert.deepEqual([...THEME_ORDER], ['standard', 'black', 'white']);
  assert.deepEqual(
    THEME_OPTIONS.map((t) => t.name),
    ['Standard', 'Black', 'White']
  );

  assert.equal(normalizeAppearance('standard'), 'standard');
  assert.equal(normalizeAppearance('black'), 'black');
  assert.equal(normalizeAppearance('white'), 'white');
  assert.equal(normalizeAppearance('system'), 'system');
  assert.equal(normalizeAppearance('dark'), 'standard');
  assert.equal(normalizeAppearance('light'), 'white');
  assert.equal(normalizeAppearance('unknown'), 'system');

  assert.equal(resolveTheme('standard', false), 'standard');
  assert.equal(resolveTheme('dark', false), 'standard');
  assert.equal(resolveTheme('black', false), 'black');
  assert.equal(resolveTheme('white', true), 'white');
  assert.equal(resolveTheme('light', true), 'white');
  assert.equal(resolveTheme('system', true), 'standard');
  assert.equal(resolveTheme('system', false), 'white');

  assert.equal(resolveAppearance('standard', false), 'dark');
  assert.equal(resolveAppearance('black', false), 'dark');
  assert.equal(resolveAppearance('white', true), 'light');
  assert.equal(resolveAppearance('system', true), 'dark');
  assert.equal(resolveAppearance('system', false), 'light');

  assert.equal(cycleTheme('standard'), 'black');
  assert.equal(cycleTheme('black'), 'white');
  assert.equal(cycleTheme('white'), 'standard');
  assert.equal(cycleTheme('system', true), 'black');
  assert.equal(cycleTheme('system', false), 'standard');

  assert.equal(getThemeLabel('standard'), 'Standard');
  assert.equal(getThemeLabel('black'), 'Black');
  assert.equal(getThemeLabel('white'), 'White');
  assert.equal(getThemeColor('standard'), '#000000');
  assert.equal(getThemeColor('black'), '#000000');
  assert.equal(getThemeColor('white'), '#ffffff');
  assert.equal(getStatusBarStyle('standard'), 'black-translucent');
  assert.equal(getStatusBarStyle('black'), 'black-translucent');
  assert.equal(getStatusBarStyle('white'), 'default');
});

test('CSS preserves Standard gray Liquid Glass and adds pure Black OLED and pure White themes', () => {
  const css = readText('src/index.css');
  assert.match(css, /@custom-variant\s+dark\s*\(&:where\(\.dark,\s*\.dark \*\)\);/);

  // Standard (preserved gray Liquid Glass dark theme)
  assert.match(css, /html\.dark,\s*html\.dark\.theme-standard/);
  assert.match(css, /--bg-elevated:\s*#1c1c1e;/);
  assert.match(css, /--glass-bg:\s*rgba\(28,\s*28,\s*30,\s*0\.78\);/);
  assert.match(css, /--glass-bg-strong:\s*rgba\(36,\s*36,\s*38,\s*0\.86\);/);
  assert.match(css, /--glass-bg-elevated:\s*rgba\(44,\s*44,\s*46,\s*0\.92\);/);

  // Pure Black OLED theme
  assert.match(css, /html\.dark\.theme-black/);
  assert.match(css, /--glass-bg:\s*rgba\(0,\s*0,\s*0,\s*0\.84\);/);
  assert.match(css, /html\.dark\.theme-black \.ambient-canvas\s*\{\s*background:\s*#000000;/);

  // Pure White theme
  assert.match(css, /:root,\s*html\.theme-white/);
  assert.match(css, /--bg-base:\s*#ffffff;/);
});

test('index.html pre-hydration script handles standard, black, white, system, and legacy values', () => {
  const html = readText('index.html');
  for (const token of ['theme-standard', 'theme-black', 'theme-white', 'system', 'theme-color', 'apple-mobile-web-app-status-bar-style']) {
    assert.ok(html.includes(token), `index.html missing ${token}`);
  }
});

test('SettingsModal exposes three-theme picker and System toggle', () => {
  const modal = readText('src/components/SettingsModal.tsx');
  assert.match(modal, /data-theme-option=\{opt\.id\}/);
  assert.match(modal, /THEME_OPTIONS\.map/);
  assert.match(modal, /aria-pressed=\{isSystem\}/);
  assert.match(modal, /System/);
});

test('server validates and persists standard, black, white, and system appearances', () => {
  // Appearance validation lives in the self-service profile routes module;
  // legacy dark/light -> standard/white mapping lives in the DB row mapper.
  const routes = readText('server/profileRoutes.mjs');
  for (const val of ["'standard'", "'black'", "'white'", "'system'"]) {
    assert.ok(routes.includes(val), `server/profileRoutes.mjs missing ${val}`);
  }
  assert.match(routes, /SET name = \$1, agency_name = \$2, phone = \$3, npn = \$4, appearance = \$5/);
  assert.match(routes, /rawAppearance === 'dark'\s*\?\s*'standard'/);
  assert.match(routes, /rawAppearance === 'light'\s*\?\s*'white'/);

  const db = readText('server/db.mjs');
  assert.match(db, /row\.appearance === 'dark'\s*\?\s*'standard'/);
  assert.match(db, /row\.appearance === 'light'\s*\?\s*'white'/);
});
