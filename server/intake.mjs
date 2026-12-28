import { getAppUrl } from './appUrl.mjs';
import { randomBytes, createHash } from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';
import { userHasStarterAccess } from './billing.mjs';
import { freeCrmCapacityReached, freeCrmLimitResponse } from './freeTier.mjs';
export function mountIntake(app,pool,requireDb,requireAuth,limit) {
  const digest=t=>createHash('sha256').update(t).digest('hex');
  app.post('/api/intake/links',requireDb,requireAuth,async(req,res)=>{
    const token=randomBytes(32).toString('hex');
    await pool.query("INSERT INTO intake_links(token_hash,user_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '7 days')",[digest(token),req.user.id]);
    res.json({url:`${getAppUrl()}/?intake=${token}`});
  });
  app.get('/api/intake/:token',requireDb,limit,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const q=await pool.query('SELECT u.agency_name,u.agency_logo FROM intake_links l JOIN users u ON u.id=l.user_id WHERE l.token_hash=$1 AND l.expires_at>NOW() AND l.used_at IS NULL AND u.active=TRUE',[digest(String(req.params.token))]);
    if(!q.rowCount)return res.status(404).json({error:'This intake link expired or has already been submitted.'});
    res.json({agencyName:q.rows[0].agency_name,agencyLogo:q.rows[0].agency_logo});
  });
  app.post('/api/intake/:token',requireDb,limit,async(req,res)=>{
    const b=req.body||{};
    const clean=(k,n=150)=>String(b[k]||'').trim().slice(0,n);
    if(!clean('name')||!clean('email')||!b.consent)return res.status(400).json({error:'Enter your name, email, and consent to be contacted.'});
    const db=await pool.connect();
    try{await db.query('BEGIN');
      const q=await db.query('UPDATE intake_links SET used_at=NOW() WHERE token_hash=$1 AND expires_at>NOW() AND used_at IS NULL AND EXISTS (SELECT 1 FROM users WHERE users.id=intake_links.user_id AND users.active=TRUE) RETURNING user_id',[digest(String(req.params.token))]);
      if(!q.rowCount){await db.query('ROLLBACK');return res.status(410).json({error:'This intake link expired or has already been submitted.'});}
      const ownerId = q.rows[0].user_id;
      await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[ownerId]);
      if(!(await userHasStarterAccess(pool,{id:ownerId}))){
        if(await freeCrmCapacityReached(db,ownerId)){
          await db.query('ROLLBACK');
          return res.status(402).json({...freeCrmLimitResponse(),error:'This free CRM already has 50 contacts. The agent can upgrade to Starter to accept more.'});
        }
      }
      const id=randomBytes(16).toString('hex');const now=new Date().toISOString();
      const c={id,ownerId,name:clean('name'),email:clean('email'),phone:clean('phone',40),state:clean('state',2).toUpperCase(),city:'',address:'',dob:'',age:0,gender:'other',tobacco:'non_smoker',goal:['final_expense','mortgage_protection','level_term'].includes(b.goal)?b.goal:'final_expense',stage:'new_lead',source:'Client intake',tags:['Client submitted'],coverageAmount:Math.min(10000000,Math.max(0,Number(b.coverageAmount)||0)),monthlyBudget:Math.min(100000,Math.max(0,Number(b.monthlyBudget)||0)),conditions:[],medications:[],followUpAnswers:{},contract:{},notes:'Client intake: age, health, and tobacco status have not been collected or verified.',activity:[{id,type:'note',text:'Client submitted intake and consented to agent contact.',timestamp:now}],createdAt:now,updatedAt:now};
      await db.query('INSERT INTO clients(id,owner_id,data) VALUES($1,$2,$3::jsonb)',[id,c.ownerId,JSON.stringify(c)]);await db.query('COMMIT');
      emitNotificationSafely(pool, {
        userId: c.ownerId,
        category: 'crm',
        eventType: 'crm.intake_submitted',
        title: `New client intake: ${c.name}`,
        body: `${c.state ? `${c.state} · ` : ''}${c.goal.replace(/_/g, ' ')}${c.coverageAmount > 0 ? ` · $${c.coverageAmount.toLocaleString('en-US')}` : ''}`,
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: id,
        severity: 'success',
        dedupeKey: `ev:intake:${id}`,
      });
      res.json({ok:true});
    }catch{await db.query('ROLLBACK');res.status(500).json({error:'Could not save intake. Please try again.'});}finally{db.release();}
  });
}
