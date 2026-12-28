export function getAppUrl() {
  const value = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || 'https://iagentsystem.com').trim();
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('APP_URL must be an HTTP(S) URL');
  return url.origin;
}
