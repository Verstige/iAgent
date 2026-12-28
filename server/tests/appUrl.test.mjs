import test from 'node:test';
import assert from 'node:assert/strict';
import { getAppUrl } from '../appUrl.mjs';
test('canonical public origin defaults and APP_URL precedence', () => {
  const saved = { APP_URL: process.env.APP_URL, PUBLIC_APP_URL: process.env.PUBLIC_APP_URL };
  try {
    delete process.env.APP_URL; delete process.env.PUBLIC_APP_URL;
    assert.equal(getAppUrl(), 'https://iagentsystem.com');
    process.env.PUBLIC_APP_URL = 'https://legacy.example';
    process.env.APP_URL = 'https://iagentsystem.com/';
    assert.equal(getAppUrl(), 'https://iagentsystem.com');
    process.env.APP_URL = 'javascript:alert(1)';
    assert.throws(getAppUrl);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
