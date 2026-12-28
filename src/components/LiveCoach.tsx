import { useEffect, useState } from 'react';
import { Sparkles, ArrowUpRight } from 'lucide-react';
export function LiveCoach() {
  const [insight, setInsight] = useState('Your next move starts with a clear view of your pipeline.');
  useEffect(() => {
    let active = true;
    fetch('/api/coach/snapshot', { credentials: 'include' }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (active && data.snapshot?.headline) setInsight(data.snapshot.headline);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const open = () => window.dispatchEvent(new CustomEvent('open-assistant', { detail: { full: true } }));
  return <section className="glass-surface rounded-[20px] p-4 sm:p-5" aria-label="Copilot insight">
    <button type="button" onClick={open} className="flex items-center gap-3 w-full text-left cursor-pointer group">
      <span className="w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 coach-orb-glow"><Sparkles className="w-6 h-6" /></span>
      <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold">Copilot</span><span className="block truncate mt-1 text-[13px] text-[var(--text-secondary)]">{insight}</span></span>
      <ArrowUpRight className="w-4 h-4 opacity-60" />
    </button>
    <div className="flex flex-wrap gap-2 mt-4">{['My pipeline', 'Today’s priorities', 'Help me prepare'].map(label => <button key={label} type="button" onClick={open} className="glass-btn rounded-full px-3 py-2 min-h-[44px] text-xs cursor-pointer">{label}</button>)}</div>
  </section>;
}
