import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const readPngInfo = (rel) => {
  const buf = fs.readFileSync(path.join(root, rel));
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} must be a valid PNG`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
  };
};

test('manifest meets PWA installability criteria with maskable 192/512 icons', () => {
  const manifest = JSON.parse(readText('public/manifest.webmanifest'));

  assert.equal(manifest.id, '/');
  assert.ok(manifest.name && manifest.name.length > 0);
  assert.equal(manifest.short_name, 'iAgent');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.display_override));
  assert.ok(manifest.display_override.includes('standalone'));
  assert.ok(manifest.display_override.includes('fullscreen'));
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.theme_color, '#000000');
  assert.equal(manifest.prefer_related_applications, false);

  for (const size of ['192x192', '512x512']) {
    for (const purpose of ['any', 'maskable']) {
      const icon = manifest.icons.find(
        (i) => i.sizes === size && i.purpose === purpose && i.type === 'image/png'
      );
      assert.ok(icon, `Missing ${size} ${purpose} PNG icon in manifest`);
      const rel = path.join('public', icon.src.replace(/^\//, ''));
      const png = readPngInfo(rel);
      const [w, h] = size.split('x').map(Number);
      assert.equal(png.width, w, `${icon.src} width mismatch`);
      assert.equal(png.height, h, `${icon.src} height mismatch`);
      if (purpose === 'maskable') {
        assert.equal(png.colorType, 2, `${icon.src} maskable icon must be opaque RGB (no alpha)`);
      }
    }
  }
});

test('index.html has iOS standalone PWA meta tags, matching colors, apple icon, and splashes', () => {
  const html = readText('index.html');
  const manifest = JSON.parse(readText('public/manifest.webmanifest'));

  assert.match(html, /<meta[^>]+name="viewport"[^>]+viewport-fit=cover/i);
  assert.match(html, new RegExp(`<meta[^>]+name="theme-color"[^>]+content="${manifest.theme_color}"`, 'i'));
  assert.match(html, /<meta[^>]+name="mobile-web-app-capable"[^>]+content="yes"/i);
  assert.match(html, /<meta[^>]+name="apple-mobile-web-app-capable"[^>]+content="yes"/i);
  assert.match(html, /<meta[^>]+name="apple-mobile-web-app-status-bar-style"[^>]+content="black-translucent"/i);
  assert.match(html, /<meta[^>]+name="apple-mobile-web-app-title"[^>]+content="iAgent"/i);
  assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/i);

  const touchMatch = html.match(/<link[^>]+rel="apple-touch-icon"[^>]+href="([^"]+)"/i);
  assert.ok(touchMatch, 'Missing apple-touch-icon link');
  const touchPng = readPngInfo(path.join('public', touchMatch[1].replace(/^\//, '')));
  assert.equal(touchPng.width, 180);
  assert.equal(touchPng.height, 180);
  assert.equal(touchPng.colorType, 2, 'apple-touch-icon must be opaque RGB (no alpha)');

  const splashTags = [...html.matchAll(/<link[^>]+rel="apple-touch-startup-image"[^>]+href="([^"]+)"[^>]+media="([^"]+)"/gi)];
  assert.ok(splashTags.length >= 10, `Expected >= 10 iPhone splash screens, found ${splashTags.length}`);
  for (const [, href, media] of splashTags) {
    const png = readPngInfo(path.join('public', href.replace(/^\//, '')));
    const dw = Number(media.match(/device-width:\s*(\d+)px/)?.[1]);
    const dh = Number(media.match(/device-height:\s*(\d+)px/)?.[1]);
    const dpr = Number(media.match(/-webkit-device-pixel-ratio:\s*(\d+)/)?.[1]);
    assert.equal(png.width, dw * dpr, `${href} width mismatch for media ${media}`);
    assert.equal(png.height, dh * dpr, `${href} height mismatch for media ${media}`);
    assert.equal(png.colorType, 2, `${href} splash must be opaque RGB`);
  }
});

test('service worker supports installability, offline fallback, and safe caching rules', () => {
  const sw = readText('public/sw.js');
  assert.match(sw, /addEventListener\('install'/);
  assert.match(sw, /addEventListener\('activate'/);
  assert.match(sw, /addEventListener\('fetch'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /skipWaiting\(\)/);
  assert.match(sw, /clients\.claim\(\)/);
  assert.match(sw, /\/offline-reference\.html/);
  assert.match(sw, /\/api\//);
  assert.match(sw, /\/sw\.js/);
  assert.match(sw, /mode === 'navigate'/);
  assert.ok(fs.existsSync(path.join(root, 'public/brand/iagent-icon-192-maskable.png')));
  assert.ok(fs.existsSync(path.join(root, 'public/brand/iagent-icon-512-maskable.png')));
});

test('server headers and app registration configure PWA correctly', () => {
  const server = readText('server/index.mjs');
  assert.match(server, /Service-Worker-Allowed/);
  assert.match(server, /no-cache, no-store, must-revalidate/);
  assert.match(server, /application\/manifest\+json/);

  const main = readText('src/main.tsx');
  assert.match(main, /serviceWorker[\s\S]*register\('\/sw\.js'/);
  assert.match(main, /scope:\s*'\/'/);

  const css = readText('src/index.css');
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test('mobile header clears Dynamic Island in standalone PWA and dashboard omits top Gmail widget', () => {
  const app = readText('src/App.tsx');
  assert.match(app, /mobile-app-header/);
  assert.match(app, /mobile-safe-top/);
  assert.doesNotMatch(app, /pt-\[max\(0\.875rem,env\(safe-area-inset-top\)\)\]/);

  const css = readText('src/index.css');
  assert.match(css, /\.mobile-app-header\s*\{[\s\S]*background:\s*var\(--bg-base\);/);
  assert.match(css, /calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*2rem\)/);
  assert.match(css, /@supports\s*\(-webkit-touch-callout:\s*none\)/);
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)\s*and\s*\(min-height:\s*812px\)\s*and\s*\(max-width:\s*767px\)/);
  assert.match(css, /max\(5\.5rem,\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*2rem\)\)/);
  assert.match(css, /html:not\(\.dark\)\s+body::before\s*\{[\s\S]*z-index:\s*90;/);
  assert.match(css, /--badge-danger-bg:\s*#d92d20;/);
  assert.match(css, /--badge-danger-bg:\s*#e02424;/);

  const notif = readText('src/components/NotificationCenter.tsx');
  assert.match(notif, /bg-\[var\(--badge-danger-bg\)\]/);
  assert.match(notif, /text-\[var\(--badge-danger-fg\)\]/);
  assert.match(notif, /mobile-panel-header/);
  assert.doesNotMatch(notif, /-top-1 -right-1/);

  const glass = readText('src/components/GlassUI.tsx');
  assert.match(glass, /mobile-toast-top/);
  assert.match(css, /\.mobile-toast-top\s*\{[\s\S]*max\(9rem,\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*5\.5rem\)\)/);

  const chat = readText('src/components/ChatView.tsx');
  assert.match(chat, /mobile-chat-header/);

  const assistant = readText('src/components/AssistantSheet.tsx');
  assert.match(assistant, /mobile-panel-header/);

  const nav = readText('src/components/MobileNavDrawer.tsx');
  assert.match(nav, /bg-\[var\(--badge-danger-bg\)\]/);

  const home = readText('src/components/HomeView.tsx');
  assert.doesNotMatch(home, /GmailConnectCard/);
});
