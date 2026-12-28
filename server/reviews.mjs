import { getAppUrl } from './appUrl.mjs';
import { randomBytes, createHash } from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';
export function mountReviews(app,pool,requireDb,requireAuth,limit) {
  const hash=t=>createHash('sha256').update(t).digest('hex');
  app.post('/api/clients/:id/review-link',requireDb,requireAuth,async(req,res)=>{
    const q=await pool.query('SELECT data FROM clients WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id]);
    if(!q.rowCount)return res.status(404).json({error:'Client not found.'});
    const c=q.rows[0].data;
    const snapshot={coverageGoal:c.goal,coverageAmount:c.coverageAmount,monthlyBudget:c.monthlyBudget,carrier:c.contract?.recommendedCarrier||c.recommendedCarrierId||'',product:c.recommendedProduct||'',agentName:req.user.name};
    const token=randomBytes(32).toString('hex');
    await pool.query("INSERT INTO client_review_links(token_hash,user_id,client_id,snapshot,expires_at) VALUES($1,$2,$3,$4::jsonb,NOW()+INTERVAL '7 days')",[hash(token),req.user.id,req.params.id,JSON.stringify(snapshot)]);
    res.json({url:`${getAppUrl()}/?review=${token}`});
  });
  app.get('/api/reviews/:token',requireDb,limit,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const q=await pool.query('SELECT l.snapshot,u.name AS agent_name,u.agency_name,u.agency_logo,u.avatar_data,u.npn,u.license_state,u.phone,u.email,l.responded_at FROM client_review_links l JOIN users u ON u.id=l.user_id JOIN clients c ON c.id=l.client_id AND c.owner_id=l.user_id WHERE l.token_hash=$1 AND l.expires_at>NOW() AND u.active=TRUE',[hash(String(req.params.token))]);
    if(!q.rowCount)return res.status(404).json({error:'Review link is unavailable or expired.'});
    const r=q.rows[0];
    res.json({
      snapshot:r.snapshot,
      agencyName:r.agency_name,
      agencyLogo:r.agency_logo,
      agent:{
        name:r.agent_name||r.snapshot?.agentName||'',
        agencyName:r.agency_name||'',
        agencyLogo:r.agency_logo||'',
        avatarData:r.avatar_data||'',
        npn:r.npn||'',
        licenseState:r.license_state||'',
        phone:r.phone||'',
        email:r.email||'',
      },
      responded:Boolean(r.responded_at),
    });
  });
  app.post('/api/reviews/:token',requireDb,limit,async(req,res)=>{
    const response=String(req.body?.response||'');
    if(!['request_call','changes_requested','reviewed'].includes(response))return res.status(400).json({error:'Choose a review response.'});
    const note=String(req.body?.note||'').trim().slice(0,2000);
    const db=await pool.connect();
    try {await db.query('BEGIN');
      const q=await db.query('UPDATE client_review_links l SET responded_at=NOW() WHERE token_hash=$1 AND expires_at>NOW() AND responded_at IS NULL AND EXISTS(SELECT 1 FROM users WHERE id=l.user_id AND active=TRUE) RETURNING *',[hash(String(req.params.token))]);
      if(!q.rowCount){await db.query('ROLLBACK');return res.status(410).json({error:'This review has expired or already received a response.'});}
      const l=q.rows[0];const activity={id:randomBytes(16).toString('hex'),type:'note',text:`Client coverage review: ${response.replaceAll('_',' ')}${note?' — '+note:''}`,timestamp:new Date().toISOString()};
      const updated=await db.query("UPDATE clients SET data=jsonb_set(data,'{activity}',COALESCE(data->'activity','[]'::jsonb) || $3::jsonb),updated_at=NOW() WHERE id=$1 AND owner_id=$2 RETURNING data->>'name' AS client_name",[l.client_id,l.user_id,JSON.stringify([activity])]);
      if(!updated.rowCount)throw new Error('Client unavailable');
      await db.query('COMMIT');
      const clientName = updated.rows[0]?.client_name || 'Client';
      emitNotificationSafely(pool, {
        userId: l.user_id,
        category: 'crm',
        eventType: 'crm.review_responded',
        title: `Coverage review: ${clientName} (${response.replaceAll('_', ' ')})`,
        body: note ? note.slice(0, 180) : 'Open CRM to review client feedback.',
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: l.client_id,
        severity: response === 'request_call' ? 'warning' : 'success',
      });
      res.json({ok:true});
    }catch {await db.query('ROLLBACK');res.status(500).json({error:'Unable to save review response.'});}finally{db.release();}
  });
}
