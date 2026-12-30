// Durable drip dispatch. Unknown provider outcomes require reconciliation, never blind retry.
import { isSuppressed, recordDncSuppression } from './dncSuppression.mjs';

export async function initDripDelivery(pool) {
  await pool.query(`ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS delivery_enabled BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE TABLE IF NOT EXISTS drip_deliveries (
    id TEXT PRIMARY KEY, enrollment_id TEXT NOT NULL REFERENCES campaign_enrollments(id),
    step_index INTEGER NOT NULL, step JSONB NOT NULL, due_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
    provider_id TEXT, error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(enrollment_id, step_index));
    CREATE INDEX IF NOT EXISTS drip_delivery_due ON drip_deliveries(status,due_at);
    CREATE TABLE IF NOT EXISTS drip_worker_health (id INTEGER PRIMARY KEY, heartbeat TIMESTAMPTZ NOT NULL);`);
}
export function withinWindow(schedule, now) {
  if (!schedule?.enabled) return true;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone:schedule.timezone || 'America/New_York',weekday:'short',hour:'numeric',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const day = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
  const hour = Number(parts.hour);
  return (schedule.days || [1,2,3,4,5]).includes(day) && hour >= Number(schedule.startHour ?? 9) && hour < Number(schedule.endHour ?? 19);
}
export function optedOut(client, channel) {
  const tags = (Array.isArray(client.tags) ? client.tags : []).map(t=>String(t).toLowerCase());
  return client.dnc === true || client.doNotContact === true || client.optedOut === true || tags.some(t=>['dnc','opt-out','unsubscribed','stop'].includes(t)) || (channel === 'email' ? client.emailOptOut === true : client.smsOptOut === true || client.doNotCall === true);
}
export async function materializeDripSteps(pool) {
  await pool.query(`INSERT INTO campaign_enrollments(id,campaign_id,owner_id,agency_key,client_id,client_name,client_phone,status,source)
    SELECT 'stage:' || c.id || ':' || cl.id,c.id,c.owner_id,c.agency_key,cl.id,COALESCE(cl.data->>'name',''),COALESCE(cl.data->>'phone',''),'active','stage'
    FROM drip_campaigns c JOIN clients cl ON cl.owner_id=c.owner_id
    WHERE c.active=true AND c.delivery_enabled=true AND COALESCE(cl.data->>'stage',cl.data->>'pipelineStage')=c.trigger_stage
    AND cl.data->>'consentToContact'='true'
    AND NOT EXISTS(SELECT 1 FROM campaign_enrollments e WHERE e.campaign_id=c.id AND e.client_id=cl.id)
    ON CONFLICT(id) DO NOTHING`);
  // Enrollment time is an absolute UTC instant; day offsets are elapsed 24-hour periods.
  await pool.query(`INSERT INTO drip_deliveries(id,enrollment_id,step_index,step,due_at)
    SELECT e.id || ':' || (s.ordinality-1), e.id, (s.ordinality-1)::int, s.value,
      e.enrolled_at + make_interval(secs => GREATEST(0,COALESCE((s.value->>'day')::double precision,0))*86400)
    FROM campaign_enrollments e JOIN drip_campaigns c ON c.id=e.campaign_id
    CROSS JOIN LATERAL jsonb_array_elements(c.steps) WITH ORDINALITY s(value,ordinality)
    WHERE e.status='active' AND c.active=true AND c.delivery_enabled=true AND c.owner_id=e.owner_id
    AND e.id=(SELECT first.id FROM campaign_enrollments first WHERE first.campaign_id=e.campaign_id AND first.client_id=e.client_id AND first.status IN ('active','paused') ORDER BY first.enrolled_at,first.id LIMIT 1) ON CONFLICT(enrollment_id,step_index) DO NOTHING`);
}
export async function dispatchDrip(provider, job, client) {
  if (optedOut(client, job.step.channel)) return {status:'cancelled'};
  const result = await provider({ownerId:job.owner_id,step:job.step,client,idempotencyKey:job.id});
  if (result?.simulated || !result?.id || !['sent','delivered','queued'].includes(result.status)) throw new Error('Provider did not acknowledge delivery');
  return {status:result.status,providerId:result.id};
}
export async function tickDripDelivery(pool, provider) {
  await materializeDripSteps(pool);
  await pool.query(`INSERT INTO drip_worker_health VALUES(1,NOW()) ON CONFLICT(id) DO UPDATE SET heartbeat=NOW()`);
  // A crashed request may already have sent. Preserve uncertainty instead of double sending.
  await pool.query(`UPDATE drip_deliveries SET status='unknown',error='Worker interrupted; reconcile with provider before retry' WHERE status='sending' AND updated_at < NOW()-INTERVAL '5 minutes'`);
  for (let i=0;i<25;i++) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const q = await db.query(`SELECT d.*, e.owner_id, e.client_id, e.status AS enrollment_status, c.active, c.schedule, cl.data AS client
        FROM drip_deliveries d JOIN campaign_enrollments e ON e.id=d.enrollment_id
        JOIN drip_campaigns c ON c.id=e.campaign_id
        LEFT JOIN clients cl ON cl.id=e.client_id AND cl.owner_id=e.owner_id
        WHERE d.status='pending' AND d.due_at<=NOW() AND e.status='active' AND c.active=true AND c.delivery_enabled=true
        AND NOT EXISTS (SELECT 1 FROM drip_deliveries prev WHERE prev.enrollment_id=d.enrollment_id AND prev.step_index<d.step_index AND prev.status NOT IN ('sent','delivered','completed','cancelled','failed'))
        ORDER BY d.due_at FOR UPDATE OF d,e,c SKIP LOCKED LIMIT 1`);
      const job=q.rows[0];
      if (!job) { await db.query('COMMIT'); break; }
      if (!withinWindow(job.schedule,new Date()) || !withinWindow({enabled:true,timezone:job.client?.timezone || 'America/New_York',startHour:9,endHour:19,days:[0,1,2,3,4,5,6]},new Date())) {
        await db.query(`UPDATE drip_deliveries SET due_at=NOW()+INTERVAL '1 minute' WHERE id=$1`,[job.id]);
        await db.query('COMMIT'); continue;
      }
      await db.query(`UPDATE drip_deliveries SET status='sending',attempts=attempts+1,updated_at=NOW() WHERE id=$1`,[job.id]);
      await db.query('COMMIT');
      await db.query('BEGIN');
      const guard=await db.query(`SELECT e.status,c.active,c.delivery_enabled FROM campaign_enrollments e JOIN drip_campaigns c ON c.id=e.campaign_id WHERE e.id=$1 FOR UPDATE OF e,c`,[job.enrollment_id]);
      const fresh=await db.query('SELECT data FROM clients WHERE id=$1 AND owner_id=$2 FOR UPDATE',[job.client_id,job.owner_id]);
      job.client=fresh.rows[0]?.data ? {...fresh.rows[0].data,id:job.client_id} : null;
      let result;
      try {
        const suppressed = job.client
          ? await isSuppressed(db, {
              ownerId: job.owner_id,
              clientId: job.client_id,
              phone: job.client.phone || '',
              email: job.client.email || '',
              clientData: job.client,
            })
          : false;
        result = guard.rows[0]?.status==='paused'
          ? {status:'pending'}
          : guard.rows[0]?.status!=='active' || !guard.rows[0]?.active || !guard.rows[0]?.delivery_enabled || !job.client || !job.client.timezone || job.client.consentToContact !== true || suppressed
            ? {status:'cancelled', error: suppressed ? 'suppressed_dnc' : null}
            : await dispatchDrip(provider,job,job.client);
      }
      catch (err) {
        if (err.outcome === 'opted_out') {
          await recordDncSuppression(db, {
            ownerId: job.owner_id,
            clientId: job.client_id,
            phone: job.client?.phone || '',
            email: job.client?.email || '',
            sourceChannel: 'campaign',
            reason: 'drip_provider_opted_out',
          });
        }
        result={status:err.outcome==='opted_out' ? 'cancelled' : err.outcome==='setup_required' ? 'setup_required' : err.safeToRetry && job.attempts<4 ? 'pending' : err.safeToRetry ? 'failed' : 'unknown',error:String(err.message).slice(0,300)};
      }
      await db.query(`UPDATE drip_deliveries SET status=$2,provider_id=$3,error=$4,updated_at=NOW(),due_at=CASE WHEN $2='pending' THEN NOW()+make_interval(secs=>$5) ELSE due_at END WHERE id=$1`,[job.id,result.status,result.providerId || null,result.error || null,Math.min(3600,30*2**job.attempts)]);
      await db.query('COMMIT');
      await pool.query(`UPDATE drip_worker_health SET heartbeat=NOW() WHERE id=1`);
      console.info('[drip/delivery]',JSON.stringify({id:job.id,status:result.status}));
    } catch(err) { await db.query('ROLLBACK'); throw err; }
    finally { db.release(); }
  }
}
export function startDripDelivery(pool, provider) {
  let busy=false,lastSuccess=Date.now();
  const watchdog=setInterval(()=>{if(Date.now()-lastSuccess>120000)console.error('[drip/ALERT] Scheduler has not completed a tick for over two minutes');},60000);watchdog.unref();
  const tick=async()=>{if(busy)return;busy=true;try{await tickDripDelivery(pool,provider);lastSuccess=Date.now();}catch(e){console.error('[drip/worker]',e.message);}finally{busy=false;}};
  void tick(); const timer=setInterval(tick,15000);timer.unref();return timer;
}
