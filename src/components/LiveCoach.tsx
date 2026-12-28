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
  return <section className="glass-panel rounded-3xl p-5 sm:p-7 mb-6" aria-label="Live Coach">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-widest opacity-60">Your business, in focus</p><h2 className="text-xl font-semibold">Live Coach</h2></div><button disabled={busy} className="primary-glass-btn rounded-full px-4 py-2" onClick={() => void act(async () => { const data = await request('snapshot/refresh', {}); setSnapshot(data.snapshot); })}>Refresh analysis</button></div>
    <p className="text-xs opacity-60 mt-3">Permission-scoped account insights · {snapshot?.engine === 'local' ? 'Local coaching' : 'AI coaching'} · updates every minute</p>
    {error && <p role="alert" className="mt-3 text-red-500">{error}</p>}
    <h3 className="font-medium mt-4">{snapshot?.headline || 'Preparing your account snapshot…'}</h3><p className="text-sm opacity-75 mt-2">{snapshot?.summary}</p><p className="text-sm mt-3 italic">{snapshot?.motivation}</p>
    <div className="grid sm:grid-cols-2 gap-6 mt-6"><div><h3 className="font-semibold">Goals</h3>{goals.map(goal => <button key={goal.id} disabled={busy} className="block text-left w-full py-2 text-sm" onClick={() => void act(async () => { await request('goals', { ...goal, current: goal.current >= goal.target ? 0 : goal.target }); await load(); })}>{goal.current >= goal.target ? '✓' : '○'} {goal.title} · {goal.current}/{goal.target} {goal.unit}</button>)}<form className="flex gap-2 mt-2" onSubmit={event => { event.preventDefault(); void act(async () => { await request('goals', { title, target: 1, unit: 'goal' }); setTitle(''); await load(); }); }}><input aria-label="New goal" className="min-w-0 w-full rounded-xl border border-current/15 bg-transparent p-2" placeholder="Set your next goal" required value={title} onChange={e => setTitle(e.target.value)} /><button disabled={busy}>Add</button></form></div>
    <div><h3 className="font-semibold">Focus block</h3><p className="text-3xl tabular-nums my-3" role="timer">{String(Math.floor(Math.max(0, 1500 - elapsed) / 60)).padStart(2, '0')}:{String(Math.max(0, 1500 - elapsed) % 60).padStart(2, '0')}</p><button disabled={busy} className="primary-glass-btn rounded-full px-4 py-2" onClick={() => { if (!started) { setNow(Date.now()); setStarted(Date.now()); } else void act(async () => { await request('focus', { mode: '25m', durationMs: Date.now() - started, startedAt: new Date(started).toISOString() }); setStarted(null); }); }}>{started ? 'Finish & save' : 'Start 25 minutes'}</button></div></div>
    <form className="flex gap-3 mt-6" onSubmit={event => { event.preventDefault(); void act(async () => { const data = await request('chat', { message: question }); setReply(data.message.content); setQuestion(''); }); }}><input required aria-label="Ask your coach" className="min-w-0 flex-1 rounded-xl border border-current/15 bg-transparent p-3" placeholder="Ask about your pipeline, calls, or next move…" value={question} onChange={e => setQuestion(e.target.value)} /><button disabled={busy}>Ask coach</button></form>{reply && <p className="mt-4 text-sm whitespace-pre-wrap" aria-live="polite">{reply}</p>}
  </section>;
}
