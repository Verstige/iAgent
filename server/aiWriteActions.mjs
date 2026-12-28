import crypto from 'node:crypto';
import { userHasProAccess } from './billing.mjs';
import { basicCopilotGate } from './copilotAccess.mjs';
import { audit } from './aiPermissions.mjs';
import { sendDripProvider } from './dripProviders.mjs';

export const WRITE_SOURCES = ['tasks', 'crm', 'calendar', 'messages', 'email'];
const kinds = { create_task: 'tasks', edit_client: 'crm', reschedule_meeting: 'calendar', text_customer: 'messages', email_customer: 'email' };
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export async function initAiWriteSchema(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_write_permissions(owner_id TEXT PRIMARY KEY, permissions JSONB NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS ai_write_actions(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, kind TEXT NOT NULL, payload JSONB NOT NULL, snapshot JSONB, status TEXT NOT NULL DEFAULT 'pending', result JSONB, expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '10 minutes', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);
}
export async function writeAccess(pool, user, source, hasAccess = userHasProAccess) {
  if (!user?.id) throw fail('Authentication required.', 401);
  if (!await hasAccess(pool, user)) throw fail('Copilot actions require Growth or higher.', 403);
  const q = await pool.query('SELECT permissions FROM ai_write_permissions WHERE owner_id=$1', [user.id]);
  if (q.rows[0]?.permissions?.[source] !== true) throw fail(`Enable ${source} write permission first.`, 403);
}
function clean(kind, raw) {
  const fields = { create_task: ['title','dueDate','dueTime','priority'], edit_client: ['clientId','name','phone','email','notes'], reschedule_meeting: ['meetingId','date','time'], text_customer: ['clientId','body'], email_customer: ['clientId','subject','body'] }[kind];
  if (!fields || !raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !fields.includes(k))) throw fail('Unsupported action or fields.');
  const p = Object.fromEntries(Object.entries(raw).map(([k,v]) => { if (typeof v !== 'string' || v.length > (k === 'body' || k === 'notes' ? 10000 : 300)) throw fail('Invalid action value.'); return [k,v.trim()]; }));
  const required = { create_task: ['title','dueDate'], edit_client: ['clientId'], reschedule_meeting: ['meetingId','date','time'], text_customer: ['clientId','body'], email_customer: ['clientId','subject','body'] }[kind];
  if (required.some(k => !p[k])) throw fail('Missing required action fields.');
  if (kind === 'edit_client' && Object.keys(p).length < 2) throw fail('Choose fields to edit.');
  for (const k of ['date','dueDate']) if (p[k] && (!/^\d{4}-\d{2}-\d{2}$/.test(p[k]) || (!Number.isFinite(Date.parse(p[k])) || new Date(p[k]).toISOString().slice(0,10) !== p[k]))) throw fail('Invalid date.');
  for (const k of ['time','dueTime']) if (p[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p[k])) throw fail('Invalid time.');
  if (p.priority && !['low','medium','high'].includes(p.priority)) throw fail('Invalid priority.');
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw fail('Invalid email.');
  return p;
}
async function target(db, user, p, lock = false) {
  if (p.clientId) {
    const q = await db.query(`SELECT data FROM clients WHERE id=$1 AND owner_id=$2${lock ? ' FOR UPDATE' : ''}`, [p.clientId,user.id]);
    if (!q.rows[0]) throw fail('Client not found in your account.',404);
    return q.rows[0].data;
  }
  if (p.meetingId) {
    const q = await db.query(`SELECT * FROM public_bookings WHERE id=$1 AND agent_id=$2${lock ? ' FOR UPDATE' : ''}`, [p.meetingId,user.id]);
    if (!q.rows[0]) throw fail('Meeting not found in your account.',404);
    if (q.rows[0].google_event_id) throw fail('Change this Google-synced meeting in Calendar to keep the external event synchronized.',409);
    if (q.rows[0].status !== 'confirmed') throw fail('Only confirmed meetings can be rescheduled.',409);
    return q.rows[0];
  }
  return null;
}
export async function proposeAiAction(pool,user,kind,raw,{hasAccess=userHasProAccess}={}) {
  if (!kinds[kind]) throw fail('Unsupported action.');
  await writeAccess(pool,user,kinds[kind],hasAccess);
  const payload=clean(kind,raw), snapshot=await target(pool,user,payload);
  if (kind==='text_customer' && !snapshot.phone || kind==='email_customer' && !snapshot.email) throw fail('Customer has no destination for this channel.');
  const id=crypto.randomUUID();
  const q=await pool.query('INSERT INTO ai_write_actions(id,owner_id,kind,payload,snapshot) VALUES($1,$2,$3,$4::jsonb,$5::jsonb) RETURNING *',[id,user.id,kind,JSON.stringify(payload),JSON.stringify(snapshot)]);
  await audit(pool,user.id,'write_proposed',{id,kind});
  return publicAction(q.rows[0]);
}
function publicAction(row) { return {before: row.kind === 'edit_client' ? Object.fromEntries(Object.keys(row.payload).filter(k => k !== 'clientId').map(k => [k, row.snapshot?.[k] ?? ''])) : row.kind === 'reschedule_meeting' ? {date:row.snapshot?.booking_date,time:row.snapshot?.booking_time} : null,id:row.id,kind:row.kind,payload:row.payload,status:row.status,expiresAt:row.expires_at,customer:row.snapshot ? {name:row.snapshot.name || row.snapshot.client_name,phone:row.snapshot.phone,email:row.snapshot.email} : null,result:row.result}; }
export async function confirmAiAction(pool,user,id,{hasAccess=userHasProAccess,send=sendDripProvider}={}) {
  const db=await pool.connect(); let action, committed=false;
  try {
    await db.query('BEGIN');
    action=(await db.query('SELECT * FROM ai_write_actions WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,user.id])).rows[0];
    if(!action) throw fail('Action not found.',404);
    await writeAccess(db,user,kinds[action.kind],hasAccess);
    if(action.status!=='pending') throw fail('Action already processed. Refresh its status.',409);
    if(new Date(action.expires_at)<=new Date()) throw fail('Confirmation expired. Request a new proposal.',409);
    const p=action.payload, current=await target(db,user,p,true);
    if(JSON.stringify(current)!==JSON.stringify(action.snapshot)) throw fail('Record changed. Request a fresh confirmation.',409);
    let result;
    if(action.kind==='create_task') {
      const data={id:crypto.randomUUID(),title:p.title,dueDate:p.dueDate,dueTime:p.dueTime || '',priority:p.priority || 'medium',category:'general',createdAt:new Date().toISOString(),completed:false};
      await db.query('INSERT INTO tasks(id,owner_id,data,updated_at) VALUES($1,$2,$3::jsonb,NOW())',[data.id,user.id,JSON.stringify(data)]); result={task:data};
    } else if(action.kind==='edit_client') {
      const {clientId,...patch}=p, data={...current,...patch};
      await db.query('UPDATE clients SET data=$3::jsonb,updated_at=NOW() WHERE id=$1 AND owner_id=$2',[clientId,user.id,JSON.stringify(data)]); result={client:data};
    } else if(action.kind==='reschedule_meeting') {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id]);
      const conflicts = await db.query("SELECT id FROM public_bookings WHERE agent_id=$1 AND booking_date=$2 AND id<>$3 AND status='confirmed' AND booking_time::time < ($4::time + ($5::int * INTERVAL '1 minute')) AND (booking_time::time + (COALESCE(duration_min,30) * INTERVAL '1 minute')) > $4::time", [user.id,p.date,p.meetingId,p.time,current.duration_min || 30]);
      if (conflicts.rows.length) throw fail('That meeting time overlaps another booking.',409);
      await db.query('UPDATE public_bookings SET booking_date=$3,booking_time=$4 WHERE id=$1 AND agent_id=$2',[p.meetingId,user.id,p.date,p.time]); result={meetingId:p.meetingId,date:p.date,time:p.time};
    }
    const external=!result;
    await db.query('UPDATE ai_write_actions SET status=$3,result=$4::jsonb WHERE id=$1 AND owner_id=$2',[id,user.id,external?'sending':'completed',JSON.stringify(result || null)]);
    await audit(db,user.id,external?'write_send_claimed':'write_completed',{id,kind:action.kind});
    await db.query('COMMIT'); committed=true;
    if(external) {
      // Persist the claim before contacting the provider. Never automatically retry an ambiguous send.
      try {
        result=await send(pool,{ownerId:user.id,step:{channel:action.kind==='email_customer'?'email':'sms',subject:p.subject,message:p.body,body:p.body},client:current,idempotencyKey:`copilot:${id}`});
        if (action.kind === 'text_customer') await pool.query(
          "INSERT INTO ai_outreach_messages(id,owner_id,client_id,client_name,client_phone,direction,body,ai_generated,status,external_message_id) VALUES($1,$2,$3,$4,$5,'outbound',$6,TRUE,$7,$8)",
          [crypto.randomUUID(),user.id,p.clientId,current.name || '',current.phone,p.body,result.status || 'queued',result.id || '']);
        await pool.query('UPDATE ai_write_actions SET status=$3,result=$4::jsonb WHERE id=$1 AND owner_id=$2',[id,user.id,'completed',JSON.stringify(result)]);
        await audit(pool,user.id,'write_completed',{id,kind:action.kind});
      } catch {
        await pool.query("UPDATE ai_write_actions SET status='uncertain' WHERE id=$1 AND owner_id=$2",[id,user.id]);
        await audit(pool,user.id,'write_send_uncertain',{id,kind:action.kind});
        throw fail('Send outcome uncertain. Check communication history before creating another send.',409);
      }
    }
    return {id,status:'completed',result};
  } catch(e) { if(!committed) await db.query('ROLLBACK'); throw e; } finally {db.release();}
}
export const AI_WRITE_TOOLS=Object.entries(kinds).map(([kind])=>({type:'function',function:{name:`propose_my_${kind}`,description:`Prepare ${kind} for the signed-in account. Does not execute. User must review and confirm the returned card.`,parameters:{type:'object',properties:{payload:{type:'object',properties:Object.fromEntries(({create_task:['title','dueDate','dueTime','priority'],edit_client:['clientId','name','phone','email','notes'],reschedule_meeting:['meetingId','date','time'],text_customer:['clientId','body'],email_customer:['clientId','subject','body']}[kind]).map(field=>[field,{type:'string'}])),additionalProperties:false,description:'Action fields: create_task title,dueDate,dueTime,priority; edit_client clientId,name,phone,email,notes; reschedule_meeting meetingId,date,time; text_customer clientId,body; email_customer clientId,subject,body.'}},required:['payload'],additionalProperties:false}}}));
export function mountAiWriteActions(app,pool,requireDb,requireAuth) {
  const requireBasicCopilot = basicCopilotGate(pool);
  const route=(method,path,fn)=>app[method](path,requireDb,requireAuth,requireBasicCopilot,async(req,res,next)=>{try {res.json(await fn(req));}catch(e){if(e.status)res.status(e.status).json({error:e.message});else next(e);}});
  route('get','/api/ai-chat/write-permissions',async req=>({growthAccess:await userHasProAccess(pool,req.user),permissions:(await pool.query('SELECT permissions FROM ai_write_permissions WHERE owner_id=$1',[req.user.id])).rows[0]?.permissions || {}}));
  route('put','/api/ai-chat/write-permissions',async req=>{
    const p=req.body?.permissions;
    if(!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).some(k=>!WRITE_SOURCES.includes(k) || typeof p[k]!=='boolean'))throw fail('Invalid write permissions.');
    if(Object.values(p).some(Boolean) && !await userHasProAccess(pool,req.user))throw fail('Growth or higher required.',403);
    await pool.query('INSERT INTO ai_write_permissions(owner_id,permissions) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO UPDATE SET permissions=EXCLUDED.permissions',[req.user.id,JSON.stringify(p)]);
    await audit(pool,req.user.id,'write_consent_changed',{permissions:p}); return {permissions:p};
  });
  route('post','/api/ai-chat/actions',req=>proposeAiAction(pool,req.user,req.body?.kind,req.body?.payload));
  route('get','/api/ai-chat/actions',async req=>({actions:(await pool.query('SELECT * FROM ai_write_actions WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 30',[req.user.id])).rows.map(publicAction)}));
  route('post','/api/ai-chat/actions/:id/confirm',req=>confirmAiAction(pool,req.user,req.params.id));
  route('post','/api/ai-chat/actions/:id/cancel',async req=>{
    const q=await pool.query("UPDATE ai_write_actions SET status='cancelled' WHERE id=$1 AND owner_id=$2 AND status='pending' RETURNING id",[req.params.id,req.user.id]);
    if(!q.rows[0])throw fail('Pending action not found.',404);
    await audit(pool,req.user.id,'write_cancelled',{id:req.params.id});return {id:req.params.id,status:'cancelled'};
  });
}
