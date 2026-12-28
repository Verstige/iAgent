export const SOURCES = ['email','messages','crm','calendar','campaigns','tasks','performance','transcripts'];
export const VERSION = '2026-12-27';
export async function initAiPermissions(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_permissions (owner_id TEXT PRIMARY KEY, permissions JSONB NOT NULL, consent_version TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS ai_permission_audit (id BIGSERIAL PRIMARY KEY, owner_id TEXT NOT NULL, event TEXT NOT NULL, details JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}
export async function permissions(pool, owner) {
  const q = await pool.query('SELECT * FROM ai_permissions WHERE owner_id=$1', [owner]);
  return q.rows[0] || { permissions: Object.fromEntries(SOURCES.map(s=>[s,'off'])), consent_version: VERSION, updated_at: null };
}
export async function audit(pool, owner, event, details) {
  await pool.query('INSERT INTO ai_permission_audit(owner_id,event,details) VALUES($1,$2,$3::jsonb)', [owner,event,JSON.stringify(details)]);
}
export function sourceForQuery(sql) {
  if (/mail_/.test(sql)) return 'email';
  if (/outreach_messages/.test(sql)) return 'messages';
  if (/outreach_calls/.test(sql)) return 'transcripts';
  if (/clients|FROM users/.test(sql)) return 'crm';
  if (/tasks|coach_goals|coach_focus|coach_reflections/.test(sql)) return 'tasks';
  if (/bookings|calendar_/.test(sql)) return 'calendar';
  if (/campaign|automation/.test(sql)) return 'campaigns';
  return null;
}
export function scopedPool(pool, owner) {
  return { async query(sql, params) {
    const source = sourceForQuery(sql);
    const p = await permissions(pool, owner);
    if (!source || p.permissions[source] !== 'read') return { rows: [], rowCount: 0 };
    await audit(pool, owner, 'read', { source });
    return pool.query(sql, params);
  }};
}
export function mountAiPermissions(app,pool,requireDb,requireAuth) {
  app.get('/api/ai-permissions',requireDb,requireAuth,async(req,res,next)=>{try {
    const state = await permissions(pool,req.user.id);
    const log = await pool.query('SELECT event,details,created_at FROM ai_permission_audit WHERE owner_id=$1 ORDER BY id DESC LIMIT 50',[req.user.id]);
    res.json({...state,audit:log.rows});
  } catch(e){next(e);}});
  app.put('/api/ai-permissions',requireDb,requireAuth,async(req,res,next)=>{try {
    const p=req.body?.permissions;
    if(req.body?.version!==VERSION || !p || Object.keys(p).length!==SOURCES.length || SOURCES.some(s=>!['off','read'].includes(p[s]))) return res.status(400).json({error:'Invalid permissions or consent version.'});
    await audit(pool,req.user.id,'consent_change',{permissions:p,version:VERSION});
    await pool.query(`INSERT INTO ai_permissions(owner_id,permissions,consent_version) VALUES($1,$2::jsonb,$3) ON CONFLICT(owner_id) DO UPDATE SET permissions=EXCLUDED.permissions,consent_version=EXCLUDED.consent_version,updated_at=NOW()`,[req.user.id,JSON.stringify(p),VERSION]);
    res.json(await permissions(pool,req.user.id));
  }catch(e){next(e);}});
}
