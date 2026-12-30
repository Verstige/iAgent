import { randomUUID } from 'node:crypto';

export async function initSocialStudioSchema(pool) {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS social_studio_items (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('draft','template','calendar')),
    title TEXT NOT NULL DEFAULT '', data JSONB NOT NULL DEFAULT '{}',
    scheduled_at TIMESTAMPTZ, status TEXT NOT NULL DEFAULT 'draft',
    compliance JSONB NOT NULL DEFAULT '{"reviewed":false,"approved":false,"notes":""}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ); CREATE INDEX IF NOT EXISTS social_studio_owner_kind_idx ON social_studio_items(owner_id,kind,updated_at DESC)`);
}

export function mountSocialStudio(app, pool, requireDb, requireAuth) {
  const guard=[requireDb,requireAuth];
  app.get('/api/social-studio/items',...guard,async(req,res)=>{
    const kind=String(req.query.kind||'');
    try { const q=await pool.query(`SELECT id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at FROM social_studio_items WHERE owner_id=$1 AND ($2='' OR kind=$2) ORDER BY updated_at DESC`,[req.user.id,kind]); res.json({items:q.rows}); }
    catch(e){ console.error('[social-studio list]',e.message); res.status(500).json({error:'Could not load social studio items.'}); }
  });
  app.post('/api/social-studio/items',...guard,async(req,res)=>{
    const kind=String(req.body?.kind||''); if(!['draft','template','calendar'].includes(kind)) return res.status(400).json({error:'Unsupported item type.'});
    const title=String(req.body?.title||'').trim().slice(0,120); const data=req.body?.data&&typeof req.body.data==='object'?req.body.data:{}; const scheduledAt=req.body?.scheduledAt||null;
    try { const id=randomUUID(); const q=await pool.query(`INSERT INTO social_studio_items(id,owner_id,kind,title,data,scheduled_at,status,compliance) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb) RETURNING id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at`,[id,req.user.id,kind,title,JSON.stringify(data),scheduledAt,'draft',JSON.stringify(req.body?.compliance||{reviewed:false,approved:false,notes:''})]); res.status(201).json({item:q.rows[0],publishingEnabled:false}); }
    catch(e){ console.error('[social-studio create]',e.message); res.status(500).json({error:'Could not save social studio item.'}); }
  });
  app.patch('/api/social-studio/items/:id',...guard,async(req,res)=>{
    const title=String(req.body?.title||'').trim().slice(0,120); const data=req.body?.data&&typeof req.body.data==='object'?req.body.data:{}; const scheduledAt=req.body?.scheduledAt||null; const compliance=req.body?.compliance&&typeof req.body.compliance==='object'?req.body.compliance:{reviewed:false,approved:false,notes:''};
    try { const q=await pool.query(`UPDATE social_studio_items SET title=$3,data=$4::jsonb,scheduled_at=$5,compliance=$6::jsonb,updated_at=NOW() WHERE id=$1 AND owner_id=$2 RETURNING id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at`,[req.params.id,req.user.id,title,JSON.stringify(data),scheduledAt,JSON.stringify(compliance)]); if(!q.rowCount)return res.status(404).json({error:'Item not found.'}); res.json({item:q.rows[0],publishingEnabled:false}); }
    catch(e){ console.error('[social-studio update]',e.message); res.status(500).json({error:'Could not update social studio item.'}); }
  });
  app.delete('/api/social-studio/items/:id',...guard,async(req,res)=>{
    try { const q=await pool.query('DELETE FROM social_studio_items WHERE id=$1 AND owner_id=$2 RETURNING id',[req.params.id,req.user.id]); if(!q.rowCount)return res.status(404).json({error:'Item not found.'}); res.json({ok:true}); }
    catch(e){ console.error('[social-studio delete]',e.message); res.status(500).json({error:'Could not delete social studio item.'}); }
  });
}
