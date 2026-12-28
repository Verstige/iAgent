import { useEffect, useState } from 'react';
type Goal = { id: string; title: string; target: number; current: number; unit: string };
type Snapshot = { headline: string; summary: string; motivation: string; engine: string };
async function request(path: string, body?: unknown) {
  const response = await fetch(`/api/coach/${path}`, { credentials: 'include', ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Coach unavailable');
  return data;
}
export function LiveCoach() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  async function load() {
    try { const [s, g] = await Promise.all([request('snapshot'), request('goals')]); setSnapshot(s.snapshot); setGoals(g.goals); setError(''); } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { void load(); const timer = setInterval(() => { void load(); }, 60000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (!started) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [started]);
  async function act(work: () => Promise<void>) { setBusy(true); setError(''); try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
  const elapsed = started ? Math.floor((now - started) / 1000) : 0;
  if (error.includes('Growth ($99/month)')) return <section className="glass-surface rounded-[20px] p-4 sm:p-5" aria-label="CoachAI preview"><h2 className="font-semibold text-[15px]">CoachAI · Growth</h2><p className="mt-2 text-[13.5px] text-[var(--text-secondary)]">Get personalized account coaching, daily briefings, live call cues, goals and focus sessions with Growth at $99/month.</p><p className="mt-2 text-[13px] opacity-75">Preview: Ask CoachAI what to say next or how to move your pipeline forward.</p><button type="button" className="primary-glass-btn inline-flex items-center justify-center min-h-[44px] rounded-full px-5 py-2.5 mt-3 text-[13.5px] font-medium cursor-pointer" onClick={() => window.dispatchEvent(new Event('open-billing'))}>Upgrade to Growth</button></section>;
  return <section className="glass-surface rounded-[20px] p-4 sm:p-5" aria-label="CoachAI">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-[14.5px] font-semibold">CoachAI</h2></div><div className="flex items-center gap-2"><button type="button" className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3 sm:py-1.5 text-[13px] sm:text-xs font-medium cursor-pointer" onClick={() => window.dispatchEvent(new Event('open-assistant'))}>Open chat</button><button type="button" disabled={busy} aria-label="Refresh analysis" title="Refresh analysis" className="primary-glass-btn rounded-full w-11 h-11 sm:w-8 sm:h-8 inline-flex items-center justify-center cursor-pointer" onClick={() => void act(async () => { const data = await request('snapshot/refresh', {}); setSnapshot(data.snapshot); })}>↻</button></div></div>
    {error && <p role="alert" className="mt-2 text-[13px] text-[var(--status-danger)]">{error}</p>}
    <h3 className="text-[14px] font-medium mt-2 line-clamp-2">{snapshot?.headline || 'Preparing your account snapshot…'}</h3>
    <div className="flex flex-wrap gap-2 mt-3 text-[12px]"><span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1">Live coaching</span><span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1">{goals.filter(goal => goal.current >= goal.target).length}/{goals.length} goals</span><span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1">25 min focus</span></div>
    <details className="mt-3 text-sm"><summary className="cursor-pointer opacity-75 py-2 min-h-[44px] flex items-center">Goals & focus · Ask coach</summary>
    <p className="text-[13px] opacity-75 mt-2">{snapshot?.summary}</p><p className="text-[12.5px] mt-2 italic">{snapshot?.motivation}</p>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3"><div><h3 className="font-semibold">Goals</h3>{goals.map(goal => <button type="button" key={goal.id} disabled={busy} className="block text-left w-full py-2.5 min-h-[44px] text-[13.5px] cursor-pointer" onClick={() => void act(async () => { await request('goals', { ...goal, current: goal.current >= goal.target ? 0 : goal.target }); await load(); })}>{goal.current >= goal.target ? '✓' : '○'} {goal.title} · {goal.current}/{goal.target} {goal.unit}</button>)}<form className="flex gap-2 mt-2" onSubmit={event => { event.preventDefault(); void act(async () => { await request('goals', { title, target: 1, unit: 'goal' }); setTitle(''); await load(); }); }}><input aria-label="New goal" className="glass-input min-w-0 flex-1" placeholder="Set your next goal" required value={title} onChange={e => setTitle(e.target.value)} /><button type="submit" className="glass-btn rounded-[12px] px-4 min-h-[44px] text-[13px] font-medium shrink-0 cursor-pointer" disabled={busy}>Add</button></form></div>
    <div><h3 className="font-semibold">Focus block</h3><p className="text-2xl font-semibold tabular-nums my-2" role="timer">{String(Math.floor(Math.max(0, 1500 - elapsed) / 60)).padStart(2, '0')}:{String(Math.max(0, 1500 - elapsed) % 60).padStart(2, '0')}</p><button type="button" disabled={busy} className="primary-glass-btn rounded-full px-5 min-h-[44px] text-[13.5px] font-medium cursor-pointer" onClick={() => { if (!started) { setNow(Date.now()); setStarted(Date.now()); } else void act(async () => { await request('focus', { mode: '25m', durationMs: Date.now() - started, startedAt: new Date(started).toISOString() }); setStarted(null); }); }}>{started ? 'Finish & save' : 'Start 25 minutes'}</button></div></div>
    <form className="flex gap-2 mt-4" onSubmit={event => { event.preventDefault(); void act(async () => { const data = await request('chat', { message: question }); setReply(data.message.content); setQuestion(''); }); }}><input required aria-label="Ask your coach" className="glass-input min-w-0 flex-1" placeholder="Ask about your pipeline, calls, or next move…" value={question} onChange={e => setQuestion(e.target.value)} /><button type="submit" className="primary-glass-btn rounded-[12px] px-4 min-h-[44px] text-[13px] font-medium shrink-0 cursor-pointer" disabled={busy}>Ask</button></form>{reply && <p className="mt-4 text-[13.5px] whitespace-pre-wrap" aria-live="polite">{reply}</p>}
    </details>
  </section>;
}
