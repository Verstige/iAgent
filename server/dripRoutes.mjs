import { optedOut } from './dripDelivery.mjs';
import { isSuppressed } from './dncSuppression.mjs';
import { campaignReadiness } from './dripProviders.mjs';
import { requireStarterAccess, userHasPaidSubscription } from './billing.mjs';
import { campaignWriteGate } from './campaignAccess.mjs';
export function mountDripDeliveryRoutes(app,pool,requireDb,requireAuth){const guard=[requireDb,requireAuth];
 const paidView=requireStarterAccess(pool,{code:'campaign_upgrade_required',error:'Campaign deliveries require Starter ($49.99/month) or higher.'});
 const growthWrite=campaignWriteGate(pool);
 const paidSendMessage='Sending campaigns requires an active paid subscription. Tier overrides let you build campaigns, not send them.';
 const route=(fn)=>async(req,res)=>{try{await fn(req,res);}catch(e){console.error('[drip/api]',e.message);res.status(500).json({error:'Campaign delivery operation failed'});}};
 app.get('/api/campaigns/deliveries',...guard,paidView,route(async(req,res)=>{
 const q=await pool.query(`SELECT d.*,e.campaign_id,e.client_name,e.status AS enrollment_status FROM drip_deliveries d JOIN campaign_enrollments e ON e.id=d.enrollment_id WHERE e.owner_id=$1 ORDER BY d.updated_at DESC LIMIT 200`,[req.user.id]);res.json({deliveries:q.rows});}));
 app.get('/api/campaigns/delivery-health',...guard,paidView,route(async(req,res)=>{
 const q=await pool.query(`SELECT heartbeat, heartbeat > NOW()-INTERVAL '2 minutes' AS healthy FROM drip_worker_health WHERE id=1`);const healthy=q.rows[0]?.healthy===true;res.status(healthy?200:503).json({healthy,heartbeat:q.rows[0]?.heartbeat || null,alert:healthy?null:'Campaign scheduler heartbeat is stale'});}));
 app.post('/api/campaigns/drips/:id/live',...guard,paidView,route(async(req,res)=>{
 if(req.body?.enabled===true && !(await userHasPaidSubscription(pool,req.user)))return res.status(403).json({code:'paid_subscription_required',error:paidSendMessage});
 const campaign=(await pool.query('SELECT * FROM drip_campaigns WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id])).rows[0];if(!campaign)return res.status(404).json({error:'Campaign not found'});
 const readiness=await campaignReadiness(pool,req.user.id);
 if(req.body?.enabled===true && (!campaign.steps.length || !campaign.steps.every(s=>readiness[s.channel]?.ready)))return res.status(409).json({status:'setup_required',readiness});
 await pool.query('UPDATE drip_campaigns SET delivery_enabled=$3 WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id,req.body?.enabled===true]);if(req.body?.enabled===true)await pool.query(`UPDATE drip_deliveries SET status='pending',due_at=NOW() WHERE status='setup_required' AND enrollment_id IN (SELECT id FROM campaign_enrollments WHERE campaign_id=$1 AND owner_id=$2)`,[req.params.id,req.user.id]);res.json({ok:true});}));
 app.post('/api/campaigns/drips/:id/enroll',...guard,route(async(req,res)=>{
 if(!(await userHasPaidSubscription(pool,req.user)))return res.status(403).json({code:'paid_subscription_required',error:paidSendMessage});
 const campaign=(await pool.query('SELECT * FROM drip_campaigns WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id])).rows[0];if(!campaign)return res.status(404).json({error:'Campaign not found'});
 const readiness=await campaignReadiness(pool,req.user.id);
 if(!campaign.steps.every(s=>readiness[s.channel]?.ready))return res.status(409).json({error:'Complete channel setup and verified self-tests',status:'setup_required',readiness});
 const client=(await pool.query('SELECT id,data FROM clients WHERE id=$1 AND owner_id=$2',[req.body?.clientId,req.user.id])).rows[0];if(!client)return res.status(404).json({error:'Client not found'});
 if(campaign.steps.some(step=>optedOut(client.data,step.channel)) || await isSuppressed(pool,{ownerId:req.user.id,clientId:client.id,phone:client.data.phone || '',email:client.data.email || '',clientData:client.data}))return res.status(409).json({error:'Customer is opted out or do-not-contact'});
 if(req.body?.consentConfirmed===true && typeof req.body.timezone==='string'){
  try{new Intl.DateTimeFormat('en-US',{timeZone:req.body.timezone}).format();}catch{return res.status(400).json({error:'Choose a valid recipient timezone'});}
  client.data={...client.data,consentToContact:true,timezone:req.body.timezone,consentRecordedAt:new Date().toISOString(),consentRecordedBy:req.user.id};
  await pool.query(`UPDATE clients SET data=data || $3::jsonb WHERE id=$1 AND owner_id=$2`,[client.id,req.user.id,JSON.stringify({consentToContact:true,timezone:req.body.timezone,consentRecordedAt:client.data.consentRecordedAt,consentRecordedBy:req.user.id})]);
 }
 if(client.data.consentToContact!==true || !client.data.timezone)return res.status(409).json({error:'Document recipient consent before enrollment'});
 const id=`manual:${campaign.id}:${client.id}`;
 await pool.query(`INSERT INTO campaign_enrollments(id,campaign_id,owner_id,agency_key,client_id,client_name,client_phone,status,source) VALUES($1,$2,$3,$4,$5,$6,$7,'active','manual') ON CONFLICT(id) DO NOTHING`,[id,campaign.id,req.user.id,campaign.agency_key,client.id,client.data.name || '',client.data.phone || '']);res.status(201).json({id});}));
 app.patch('/api/campaigns/enrollments/:id',...guard,growthWrite,route(async(req,res)=>{
 const status=req.body?.status;if(!['paused','cancelled','active'].includes(status))return res.status(400).json({error:'Invalid status'});
 const q=await pool.query('UPDATE campaign_enrollments SET status=$3 WHERE id=$1 AND owner_id=$2 RETURNING id',[req.params.id,req.user.id,status]);if(!q.rowCount)return res.status(404).json({error:'Enrollment not found'});if(status==='cancelled')await pool.query(`UPDATE drip_deliveries SET status='cancelled',updated_at=NOW() WHERE enrollment_id=$1 AND status IN ('pending','setup_required')`,[req.params.id]);res.json({ok:true});}));
}
