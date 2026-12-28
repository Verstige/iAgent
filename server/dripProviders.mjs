import { getAppUrl } from './appUrl.mjs';
import crypto from 'node:crypto';
import { getCampaignEmailReadiness, sendCampaignEmail } from './mail.mjs';
import { userHasPaidSubscription } from './billing.mjs';
import { campaignWriteGate } from './campaignAccess.mjs';
const setup = message => Object.assign(new Error(message),{outcome:'setup_required'});
function encryptionKey(){const key=process.env.CAMPAIGN_CREDENTIAL_KEY;if(!key || !/^[a-f0-9]{64}$/i.test(key))throw setup('Configure CAMPAIGN_CREDENTIAL_KEY (32-byte hex)');return Buffer.from(key,'hex');}
function encrypt(value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);return [iv.toString('hex'),Buffer.concat([cipher.update(value,'utf8'),cipher.final()]).toString('hex'),cipher.getAuthTag().toString('hex')].join(':');}
function decrypt(value){const [iv,data,tag]=value.split(':');const cipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'hex'));cipher.setAuthTag(Buffer.from(tag,'hex'));return Buffer.concat([cipher.update(Buffer.from(data,'hex')),cipher.final()]).toString('utf8');}
export async function initDripProviders(pool){await pool.query(`CREATE TABLE IF NOT EXISTS campaign_twilio_accounts(owner_id TEXT PRIMARY KEY,sid TEXT NOT NULL,token_encrypted TEXT NOT NULL,from_number TEXT NOT NULL,own_number TEXT NOT NULL,sms_test_id TEXT,call_test_id TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);}
async function account(pool,ownerId){const q=await pool.query('SELECT * FROM campaign_twilio_accounts WHERE owner_id=$1',[ownerId]);if(!q.rows[0])throw setup('Connect your Twilio account and owned number');return {...q.rows[0],token:decrypt(q.rows[0].token_encrypted)};}
async function twilio(a,path,params){const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${a.sid}/${path}`,{method:params?'POST':'GET',headers:{Authorization:`Basic ${Buffer.from(`${a.sid}:${a.token}`).toString('base64')}`,...(params?{'Content-Type':'application/x-www-form-urlencoded'}:{})},body:params?new URLSearchParams(params):undefined,signal:AbortSignal.timeout(20000)});if(!response.ok){const error=new Error(`Twilio request rejected (${response.status})`);error.safeToRetry=response.status===429;throw error;}return response.json();}
export async function campaignReadiness(pool,ownerId){let sms={ready:false,status:'setup_required'},call={...sms};try{const a=await account(pool,ownerId);for(const channel of ['sms','call']){const field=channel==='sms'?'sms_test_id':'call_test_id';if(a[field]?.startsWith('pending:')){const id=a[field].slice(8);const result=await twilio(a,`${channel==='sms'?'Messages':'Calls'}/${id}.json`);if(result.status===(channel==='sms'?'delivered':'completed')){await pool.query(`UPDATE campaign_twilio_accounts SET ${field}=$2 WHERE owner_id=$1 AND ${field}=$3`,[ownerId,id,a[field]]);a[field]=id;}}}sms={ready:!!a.sms_test_id && !a.sms_test_id.startsWith('pending:'),status:a.sms_test_id && !a.sms_test_id.startsWith('pending:')?'ready':'setup_required',fromNumber:a.from_number,ownNumber:a.own_number};call={...sms,ready:!!a.call_test_id && !a.call_test_id.startsWith('pending:') && !!process.env.OPENAI_API_KEY,status:a.call_test_id && !a.call_test_id.startsWith('pending:') && process.env.OPENAI_API_KEY?'ready':'setup_required'};}catch{}return {sms,call,email:await getCampaignEmailReadiness(pool,ownerId)};}
export async function sendDripProvider(pool,{ownerId,step,client,idempotencyKey,testOnly=false}){
 const channel=step.channel;
 if(!testOnly && channel!=='call' && !String(step.message || step.body || '').trim())throw setup('Add explicit message content before sending');
 if(channel==='email')return sendCampaignEmail(pool,{ownerId,to:client.email,subject:step.subject || 'Campaign update',body:step.body || step.message || '',idempotencyKey,testOnly});
 if(!['sms','call'].includes(channel))throw setup('Unsupported campaign channel');
 const a=await account(pool,ownerId);
 if(testOnly && client.phone!==a.own_number)throw setup('Test sends must use verified own number');
 if(!testOnly && (!(channel==='sms'?a.sms_test_id:a.call_test_id) || (channel==='sms'?a.sms_test_id:a.call_test_id).startsWith('pending:')))throw setup('Complete channel self-test first');
 // Verify ownership at send time as well as setup, so deleted/transferred numbers stop sending.
 const numbers=await twilio(a,`IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(a.from_number)}`);
 if(!numbers.incoming_phone_numbers?.some(n=>n.phone_number===a.from_number && n.capabilities?.[channel==='sms'?'sms':'voice']))throw setup('Selected Twilio number is not owned or channel-capable');
 if(!testOnly){
  const inbound=await twilio(a,`Messages.json?From=${encodeURIComponent(client.phone)}&To=${encodeURIComponent(a.from_number)}&PageSize=1000`);
  if(inbound.messages?.some(m=>m.direction==='inbound' && /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i.test(m.body || ''))){
   throw Object.assign(new Error('Recipient opted out'),{outcome:'opted_out'});
  }
 }
 let data;
 if(channel==='sms')data=await twilio(a,'Messages.json',{From:a.from_number,To:client.phone,Body:step.message || step.body || ''});
 else {
  if(!process.env.OPENAI_API_KEY)throw setup('AI voice is not configured');
  const base=getAppUrl();
  if(!base?.startsWith('https://'))throw setup('Configure PUBLIC_APP_URL for AI voice');
  const callId=crypto.randomUUID();
  await pool.query(`INSERT INTO ai_outreach_calls(id,owner_id,client_id,client_name,client_phone,provider,status) VALUES($1,$2,$3,$4,$5,'iagent_voice_hd','queued')`,[callId,ownerId,client.id || null,client.name || 'Self test',client.phone]);
  data=await twilio(a,'Calls.json',{From:a.from_number,To:client.phone,Url:`${base}/api/ai-outreach/twiml/realtime/${callId}`});
  await pool.query('UPDATE ai_outreach_calls SET external_call_id=$2 WHERE id=$1',[callId,data.sid]);
 }
 if(!data.sid)throw new Error('Provider outcome uncertain');
 return {id:data.sid,status:'queued'};
}
export function mountDripProviderRoutes(app,pool,requireDb,requireAuth){const guard=[requireDb,requireAuth,campaignWriteGate(pool)];
 app.get('/api/campaigns/readiness',...guard,async(req,res)=>{try{res.json(await campaignReadiness(pool,req.user.id));}catch{res.status(503).json({error:'Channel readiness unavailable'});}});
 app.post('/api/campaigns/twilio',...guard,async(req,res)=>{try{
  const {sid,token,fromNumber,ownNumber}=req.body || {};
  if(!/^AC[a-f0-9]{32}$/i.test(sid || '') || typeof token!=='string' || !/^\+[1-9]\d{7,14}$/.test(fromNumber || '') || !/^\+[1-9]\d{7,14}$/.test(ownNumber || ''))return res.status(400).json({error:'Valid Twilio account, token and E.164 numbers required'});
  const a={sid,token};
  const own=await twilio(a,`OutgoingCallerIds.json?PhoneNumber=${encodeURIComponent(ownNumber)}`);
  if(!own.outgoing_caller_ids?.some(n=>n.phone_number===ownNumber))return res.status(400).json({error:'Verify your own test number in Twilio Verified Caller IDs first'});
  const nums=await twilio(a,`IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(fromNumber)}`);
  if(!nums.incoming_phone_numbers?.some(n=>n.phone_number===fromNumber))return res.status(400).json({error:'Select a number owned by this Twilio account'});
  await pool.query(`INSERT INTO campaign_twilio_accounts(owner_id,sid,token_encrypted,from_number,own_number) VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner_id) DO UPDATE SET sid=$2,token_encrypted=$3,from_number=$4,own_number=$5,sms_test_id=NULL,call_test_id=NULL,updated_at=NOW()`,[req.user.id,sid,encrypt(token),fromNumber,ownNumber]);res.json({ok:true,status:'test_required'});
 }catch{res.status(400).json({error:'Could not verify Twilio connection; check credentials and server encryption configuration'});}});
 app.delete('/api/campaigns/twilio',...guard,async(req,res)=>{await pool.query('DELETE FROM campaign_twilio_accounts WHERE owner_id=$1',[req.user.id]);res.json({ok:true});});
 app.post('/api/campaigns/test-send',...guard,async(req,res)=>{try{
  if(!(await userHasPaidSubscription(pool,req.user)))return res.status(403).json({code:'paid_subscription_required',error:'Campaign sending and test sends require an active paid subscription. Tier overrides let you build campaigns, not send them.'});
  const channel=req.body?.channel;if(!['sms','call'].includes(channel))return res.status(400).json({error:'Choose SMS or AI call'});
  const a=await account(pool,req.user.id);
  const sent=await sendDripProvider(pool,{ownerId:req.user.id,step:{channel,message:'iAgent campaign connection self-test'},client:{phone:a.own_number,name:req.user.name},idempotencyKey:crypto.randomUUID(),testOnly:true});
  // Only a provider-confirmed delivery/completed call qualifies, never mere queue acceptance.
  await pool.query(`UPDATE campaign_twilio_accounts SET ${channel==='sms'?'sms_test_id':'call_test_id'}=$2 WHERE owner_id=$1`,[req.user.id,`pending:${sent.id}`]);res.json({...sent,status:'queued',verificationRequired:true});
 }catch{res.status(409).json({error:'Self-test unavailable; complete channel setup'});}});
}
export async function reconcileDripProviders(pool){
 const q=await pool.query(`SELECT d.id,d.provider_id,d.step,e.owner_id FROM drip_deliveries d JOIN campaign_enrollments e ON e.id=d.enrollment_id WHERE d.status IN ('queued','sent') AND d.provider_id IS NOT NULL AND d.step->>'channel' IN ('sms','call') ORDER BY d.updated_at LIMIT 100`);
 for(const job of q.rows){try{
 const a=await account(pool,job.owner_id);const channel=job.step.channel;
 const result=await twilio(a,`${channel==='sms'?'Messages':'Calls'}/${encodeURIComponent(job.provider_id)}.json`);
 const status=result.status==='delivered'?'delivered':result.status==='completed'?'completed':['failed','undelivered','busy','no-answer','canceled'].includes(result.status)?'failed':null;
 if(status)await pool.query('UPDATE drip_deliveries SET status=$2,updated_at=NOW() WHERE id=$1',[job.id,status]);
 }catch{ /* Retain acknowledgement; never infer delivery from polling failure. */ }}
}
