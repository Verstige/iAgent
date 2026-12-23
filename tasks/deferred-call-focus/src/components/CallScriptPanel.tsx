import { useState } from 'react';
import { ArrowLeft, ArrowRight, Phone, ChevronDown, ChevronUp } from 'lucide-react';
import type { WalkthroughState } from '../types';
import { buildCallScript } from '../data/callScript';
export function CallScriptPanel({state,agentName,onStep,onExit}:{state:WalkthroughState;agentName:string;onStep:(step:number)=>void;onExit:()=>void}) {
  const [index,setIndex]=useState(0);
  const [size,setSize]=useState(21);
  const [opacity,setOpacity]=useState(12);
  const [collapsed,setCollapsed]=useState(false);
  const cards=buildCallScript(state,agentName);
  const active=Math.min(index,cards.length-1);
  const card=cards[active];
  const move=(i:number)=>{const next=Math.max(0,Math.min(cards.length-1,i));setIndex(next);onStep(cards[next].step);};
  return <section aria-label="Live call script" className="call-script rounded-[26px] border border-[var(--glass-border)] p-4 sm:p-5 space-y-4" style={{background:`color-mix(in srgb, var(--text-primary) ${opacity}%, var(--bg-base))`}}>
    <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--accent)] flex items-center gap-2"><Phone size={13}/>Call focus</p><p className="text-xs text-[var(--text-muted)] mt-1">Guided script · updates as you type</p></div><button className="glass-btn rounded-full p-2" type="button" onClick={()=>setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={collapsed?'Expand script':'Collapse script'}>{collapsed?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</button></div>
    <div className="flex items-center justify-between gap-2"><span className="text-xs text-[var(--text-muted)]">Card {active+1} of {cards.length}</span><button type="button" className="text-xs text-[var(--accent)]" onClick={onExit}>Exit call focus</button></div>
    {!collapsed&&<><div className="flex gap-1" aria-hidden="true">{cards.map((c,i)=><span key={c.id} className="h-1 flex-1 rounded-full" style={{background:i<=active?'var(--accent)':'var(--divider)'}}/>)}</div><div key={card.id} className="animate-in space-y-4"><h2 className="font-bold text-lg">{card.title}</h2><p className="leading-relaxed font-medium" style={{fontSize:size}}>{card.text}</p><p className="text-xs text-[var(--accent)] border-l-2 border-[var(--accent)] pl-3">{card.cue}</p><p className="text-xs text-[var(--text-secondary)] leading-relaxed">{card.prompt}</p></div><div className="flex gap-2"><button type="button" disabled={active===0} onClick={()=>move(active-1)} className="glass-btn rounded-xl px-3 py-2 disabled:opacity-30" aria-label="Previous script card"><ArrowLeft size={17}/></button><button type="button" disabled={active===cards.length-1} onClick={()=>move(active+1)} className="primary-glass-btn rounded-xl px-4 py-2 flex-1 flex items-center justify-center gap-2 disabled:opacity-30">Next card<ArrowRight size={17}/></button></div><details className="text-xs"><summary className="cursor-pointer text-[var(--text-muted)]">Script controls</summary><div className="space-y-3 mt-3"><label className="block">Jump to card<select className="glass-input mt-1" value={active} onChange={e=>move(Number(e.target.value))}>{cards.map((c,i)=><option key={c.id} value={i}>{i+1}. {c.title}</option>)}</select></label><label className="flex items-center justify-between gap-3">Text size<input aria-label="Script text size" type="range" min="17" max="30" value={size} onChange={e=>setSize(Number(e.target.value))}/></label><label className="flex items-center justify-between gap-3">Card tint<input aria-label="Script card opacity" type="range" min="4" max="22" value={opacity} onChange={e=>setOpacity(Number(e.target.value))}/></label></div></details></>}
  </section>;
}
