import { getAppUrl } from './appUrl.mjs';
export const reservedSlugs = new Set('api admin app assets ai-chat book quote login logout signup register settings dashboard campaigns calendar health robots sitemap support privacy terms www mail oauth auth callback affiliate intake review sw favicon'.split(' '));
export function slugError(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(slug)) return 'Use 3–48 lowercase letters, numbers or hyphens, without leading or trailing hyphens.';
  return reservedSlugs.has(slug) ? 'This link is reserved.' : null;
}
export async function initPublicSlugs(pool) {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS public_slugs (slug TEXT PRIMARY KEY, owner_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('book','quote')), current BOOLEAN NOT NULL DEFAULT TRUE); CREATE UNIQUE INDEX IF NOT EXISTS public_slugs_current ON public_slugs(owner_id,kind) WHERE current`);
}
export function mountPublicSlugs(app, { pool, requireDb, requireAuth }) {
  const wrap = fn => async (req,res,next) => { try { await fn(req,res); } catch(e) { next(e); } };
  app.get('/api/public-links', requireDb, requireAuth, wrap(async(req,res) => {
    res.json((await pool.query('SELECT slug,kind FROM public_slugs WHERE owner_id=$1 AND current', [req.user.id])).rows);
  }));
  app.get('/api/public-links/availability', requireDb, requireAuth, wrap(async(req,res) => {
    const error = slugError(req.query.slug);
    if(error) return res.json({available:false,error});
    const q = await pool.query('SELECT owner_id,kind FROM public_slugs WHERE slug=$1', [req.query.slug]);
    const isCurrent = Boolean(q.rows.length && q.rows[0].owner_id===req.user.id && q.rows[0].kind===req.query.kind);
    res.json({available:!q.rows.length || isCurrent, isCurrent});
  }));
  app.put('/api/public-links', requireDb, requireAuth, wrap(async(req,res) => {
    const {slug,kind} = req.body || {};
    const error = slugError(slug);
    if(error || !['book','quote'].includes(kind)) return res.status(400).json({error:error || 'Invalid link type.'});
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [req.user.id + ':' + kind]);
      const existing = (await client.query('SELECT * FROM public_slugs WHERE slug=$1', [slug])).rows[0];
      if(existing && (existing.owner_id!==req.user.id || existing.kind!==kind)) { await client.query('ROLLBACK'); return res.status(409).json({error:'This link is already used.'}); }
      await client.query('UPDATE public_slugs SET current=FALSE WHERE owner_id=$1 AND kind=$2 AND current', [req.user.id,kind]);
      const saved = await client.query('INSERT INTO public_slugs(slug,owner_id,kind) VALUES($1,$2,$3) ON CONFLICT(slug) DO UPDATE SET current=TRUE WHERE public_slugs.owner_id=EXCLUDED.owner_id AND public_slugs.kind=EXCLUDED.kind RETURNING slug', [slug,req.user.id,kind]);
      if (!saved.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({error:'This link is already used.'}); }
      await client.query('COMMIT');
      res.json({slug,kind,url:`${getAppUrl()}/${slug}`});
    } catch(e) { await client.query('ROLLBACK'); if(e.code==='23505') return res.status(409).json({error:'This link is already used.'}); throw e; } finally { client.release(); }
  }));
  app.get('/:slug', wrap(async(req,res) => {
    if(!pool || slugError(req.params.slug)) return res.sendFile('index.html', {root:new URL('../dist',import.meta.url).pathname});
    const row=(await pool.query('SELECT * FROM public_slugs WHERE slug=$1',[req.params.slug])).rows[0];
    if(!row) return res.status(404).send('Link not found');
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    if(!row.current) {
      const current=(await pool.query('SELECT slug FROM public_slugs WHERE owner_id=$1 AND kind=$2 AND current',[row.owner_id,row.kind])).rows[0];
      if(!current?.slug) return res.status(404).send('Link not found');
      return res.redirect(301,`/${current.slug}${query}`);
    }
    res.redirect(302,`/${row.kind}/${encodeURIComponent(row.owner_id)}${query}`);
  }));
}
