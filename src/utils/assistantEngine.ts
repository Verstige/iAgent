import { CARRIERS, CARRIER_ORDER, GI_EVERYWHERE_LIST, PIVOT_LADDER, QUICK_RULES } from '../data/carriers';
import { CONDITION_MAP, HEALTH_CONDITIONS } from '../data/conditions';
import { INSURANCE_KNOWLEDGE } from '../data/insuranceKnowledge';
import { MEDICATIONS } from '../data/medications';
import type {
  AgentSettings,
  AppTab,
  CrmClient,
  CrmTask,
  TeamMember,
} from '../types';
import { formatCurrency, todayISO } from './storage';

export interface AssistantAction {
  label: string;
  type: 'open_client' | 'navigate' | 'copy_text';
  clientId?: string;
  tab?: AppTab;
  text?: string;
}

export interface AssistantReply {
  id: string;
  role: 'assistant';
  title: string;
  body: string;
  bullets?: string[];
  script?: string;
  badge?: string;
  actions?: AssistantAction[];
  followUps?: string[];
  timestamp: string;
}

export interface AssistantContext {
  settings: AgentSettings;
  clients: CrmClient[];
  tasks: CrmTask[];
  team: TeamMember[];
  activeUser: TeamMember;
  downlineIds: Set<string>;
}

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'and', 'or', 'my', 'me',
  'i', 'we', 'you', 'what', 'whats', "what's", 'how', 'do', 'does', 'can', 'if',
  'with', 'about', 'tell', 'show', 'give', 'explain', 'client', 'clients', 'customer',
  'customers', 'policy', 'policies', 'are', 'have', 'has', 'they', 'them', 'this',
  'that', 'be', 'it', 'its', 'from', 'at', 'by', 'as', 'will', 'would', 'should',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

function getAllDownlineIds(userId: string, team: TeamMember[]): Set<string> {
  const result = new Set<string>([userId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of team) {
      if (m.uplineId && result.has(m.uplineId) && !result.has(m.id)) {
        result.add(m.id);
        changed = true;
      }
    }
  }
  return result;
}

export function computeBusinessMetrics(
  userId: string,
  clients: CrmClient[],
  team: TeamMember[]
) {
  const member = team.find((m) => m.id === userId) || team[0];
  const scopeIds = getAllDownlineIds(userId, team);
  const scopeClients = clients.filter((c) => scopeIds.has(c.ownerId || 'user-owner'));
  const personalClients = clients.filter((c) => (c.ownerId || 'user-owner') === userId);
  const downlineClients = scopeClients.filter((c) => (c.ownerId || 'user-owner') !== userId);

  const apOf = (c: CrmClient) => (c.policy?.monthlyPremium || 0) * 12;
  const isWritten = (c: CrmClient) =>
    ['app_submitted', 'pending_uw', 'issued'].includes(c.stage) ||
    ['submitted', 'pending_uw', 'approved', 'issued'].includes(c.policy?.status || '');
  const isIssued = (c: CrmClient) =>
    c.stage === 'issued' || c.policy?.status === 'issued';

  const personalAP = personalClients.reduce((s, c) => s + apOf(c), 0);
  const downlineAP = downlineClients.reduce((s, c) => s + apOf(c), 0);
  const totalAP = personalAP + downlineAP;
  const issuedAP = scopeClients.filter(isIssued).reduce((s, c) => s + apOf(c), 0);
  const issuedCount = scopeClients.filter(isIssued).length;
  const writtenCount = scopeClients.filter(isWritten).length;
  const pendingCount = scopeClients.filter(
    (c) => c.stage === 'pending_uw' || c.stage === 'app_submitted'
  ).length;

  const personalComm = personalAP * ((member?.compLevel || 90) / 100);
  const memberMap = new Map(team.map((m) => [m.id, m]));
  const overrideEst = downlineClients.reduce((sum, c) => {
    const prod = memberMap.get(c.ownerId || '');
    const spread = Math.max(0, (member?.compLevel || 100) - (prod?.compLevel || 85));
    return sum + apOf(c) * (spread / 100);
  }, 0);

  return {
    scopeIds,
    scopeClients,
    personalClients,
    downlineClients,
    totalAP,
    personalAP,
    downlineAP,
    issuedAP,
    issuedCount,
    writtenCount,
    pendingCount,
    avgCaseSize: writtenCount > 0 ? totalAP / writtenCount : 0,
    closeRate: scopeClients.length > 0 ? Math.round((writtenCount / scopeClients.length) * 100) : 0,
    personalComm,
    overrideEst,
    totalEstEarnings: personalComm + overrideEst,
  };
}

export function answerAssistantQuestion(
  question: string,
  ctx: AssistantContext
): AssistantReply {
  const q = question.trim();
  const ql = q.toLowerCase();
  const now = new Date().toISOString();
  const id = `asst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const today = todayISO();

  const metrics = computeBusinessMetrics(ctx.activeUser.id, ctx.clients, ctx.team);
  const scopedClients = metrics.scopeClients;
  const memberMap = new Map(ctx.team.map((m) => [m.id, m]));

  // 1. Draft follow-up text for a specific named client
  const matchedClient = ctx.clients.find((c) => {
    const full = c.name.toLowerCase();
    const first = full.split(' ')[0];
    return ql.includes(full) || (first.length >= 3 && new RegExp(`\\b${first}\\b`).test(ql));
  });

  if (matchedClient && /(text|sms|message|draft|follow.?up|script|email)/.test(ql)) {
    const firstName = matchedClient.name.split(' ')[0];
    const prod = matchedClient.recommendedProduct || matchedClient.policy?.productName || 'your coverage option';
    const carrierName = matchedClient.recommendedCarrierId
      ? CARRIERS[matchedClient.recommendedCarrierId].name
      : 'our carrier lineup';
    const sms = `Hi ${firstName}, it's ${ctx.activeUser.name.split(' ')[0]} checking in about your ${carrierName} (${prod}) quote for ${formatCurrency(
      matchedClient.coverageAmount
    )}. Do you have 5 minutes today or tomorrow morning to confirm details and answer any questions?`;
    return {
      id,
      role: 'assistant',
      title: `Follow-up Draft for ${matchedClient.name}`,
      body: `Ready-to-send message tailored to ${matchedClient.name} (${matchedClient.stage.replace('_', ' ')}).`,
      script: sms,
      badge: 'Client Draft',
      actions: [
        { label: `Copy Message`, type: 'copy_text', text: sms },
        { label: `Open ${firstName} in CRM`, type: 'open_client', clientId: matchedClient.id },
      ],
      followUps: [`Tell me about ${firstName}`, 'Show my overdue tasks', 'Handling I need to think about it'],
      timestamp: now,
    };
  }

  // 2. Specific client profile lookup
  if (matchedClient) {
    const owner = memberMap.get(matchedClient.ownerId || '');
    const condNames = matchedClient.conditions.map((cid) => CONDITION_MAP.get(cid)?.name || cid);
    const openClientTasks = ctx.tasks.filter((t) => t.clientId === matchedClient.id && !t.completed);
    const ap = (matchedClient.policy?.monthlyPremium || 0) * 12;
    return {
      id,
      role: 'assistant',
      title: matchedClient.name,
      badge: matchedClient.stage.replace('_', ' ').toUpperCase(),
      body: `${matchedClient.age} yrs · ${matchedClient.city ? `${matchedClient.city}, ` : ''}${matchedClient.state} · Owner: **${owner?.name || 'Owner'}** · Target: **${formatCurrency(matchedClient.coverageAmount)}**.`,
      bullets: [
        `Carrier match: **${matchedClient.recommendedCarrierId ? CARRIERS[matchedClient.recommendedCarrierId].name : 'Not matched yet'}**${matchedClient.recommendedProduct ? ` (${matchedClient.recommendedProduct})` : ''}`,
        `Conditions: ${condNames.length ? condNames.join(', ') : 'None reported'} | Meds: ${matchedClient.medications.length ? matchedClient.medications.join(', ') : 'None'}`,
        matchedClient.policy?.monthlyPremium
          ? `Policy: $${matchedClient.policy.monthlyPremium}/mo (${formatCurrency(ap)} AP) · Status: ${matchedClient.policy.status}`
          : 'No quoted monthly premium recorded yet.',
        openClientTasks.length > 0
          ? `Open tasks (${openClientTasks.length}): ${openClientTasks.map((t) => `${t.title} (${t.dueDate})`).join(' · ')}`
          : 'No open reminders on this client.',
        matchedClient.notes ? `Notes: ${matchedClient.notes}` : '',
      ].filter(Boolean),
      actions: [
        { label: `Open in CRM`, type: 'open_client', clientId: matchedClient.id },
        {
          label: `Draft Follow-Up Text`,
          type: 'copy_text',
          text: `Hi ${matchedClient.name.split(' ')[0]}, it's ${ctx.activeUser.name.split(' ')[0]} checking in about your ${matchedClient.recommendedProduct || 'insurance'} option. Is today a good time for a quick 5-minute chat?`,
        },
      ],
      followUps: [`Draft a follow-up text for ${matchedClient.name.split(' ')[0]}`, 'Summarize my business & AP'],
      timestamp: now,
    };
  }

  // 3. Direct Medication lookup (226 medications!)
  const matchedMeds = MEDICATIONS.filter((m) => {
    const ml = m.name.toLowerCase();
    return ql.includes(ml) && ml.length >= 4;
  });
  if (matchedMeds.length > 0) {
    const m = matchedMeds[0];
    return {
      id,
      role: 'assistant',
      title: `Rx Screening: ${m.name}`,
      badge: m.category,
      body: m.note || `Mapped to **${m.category}** across your carrier training guide.`,
      bullets: [
        `**Mutual of Omaha**: ${m.moo.toUpperCase()}`,
        `**Americo**: ${m.americo === 'unlisted' ? 'Not listed — check condition' : m.americo.toUpperCase()}`,
        `**Corebridge**: ${m.corebridge === 'unlisted' ? 'Not listed — check condition' : m.corebridge.toUpperCase()}`,
        `**Transamerica**: ${m.transamerica === 'unlisted' ? 'Not listed — check condition' : m.transamerica.toUpperCase()}`,
        ...(m.termFlag ? [`⚠ **Term Knockout**: ${m.termFlag}`] : []),
        'Always verify exact dosages and fill dates in the carrier’s current e-app guide.',
      ],
      actions: [
        { label: 'Open Walkthrough', type: 'navigate', tab: 'walkthrough' },
        { label: 'Open Rx Lookup', type: 'navigate', tab: 'lookup' },
      ],
      followUps: ['Explain the Pivot Ladder', 'Client has CHF & A-fib', 'GI-everywhere triggers'],
      timestamp: now,
    };
  }

  // 4. Live Business / AP / Commissions / Team Queries
  if (
    /\b(my business|summary|summarize|how much ap|total ap|pipeline|commission|override|earnings|sales|stats|analytics|book of business)\b/.test(
      ql
    )
  ) {
    const carrierTotals = new Map<string, number>();
    for (const c of scopedClients) {
      if (c.policy?.monthlyPremium) {
        const name = CARRIERS[c.policy.carrierId]?.shortName || 'Other';
        carrierTotals.set(name, (carrierTotals.get(name) || 0) + c.policy.monthlyPremium * 12);
      }
    }
    const carrierLine =
      carrierTotals.size > 0
        ? Array.from(carrierTotals.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${k}: ${formatCurrency(v)}`)
            .join(' · ')
        : 'No policy premiums entered yet.';

    return {
      id,
      role: 'assistant',
      title: `Business Snapshot — ${ctx.activeUser.name}`,
      badge: `${ctx.activeUser.compLevel}% Comp`,
      body: `Live rollup across **${scopedClients.length} clients** (${metrics.personalClients.length} personal + ${metrics.downlineClients.length} downline).`,
      bullets: [
        `**Total Tracked AP**: ${formatCurrency(metrics.totalAP)} (Personal: ${formatCurrency(metrics.personalAP)} · Team: ${formatCurrency(metrics.downlineAP)})`,
        `**Issued / In Force**: ${metrics.issuedCount} policies (${formatCurrency(metrics.issuedAP)} AP) · **Pending/Submitted**: ${metrics.pendingCount}`,
        `**Avg Written Case**: ${formatCurrency(metrics.avgCaseSize)} · **Write Rate**: ${metrics.closeRate}%`,
        `**Est. Personal Comm + Override**: ${formatCurrency(metrics.totalEstEarnings)} *(approx: ${formatCurrency(metrics.personalComm)} personal + ${formatCurrency(metrics.overrideEst)} override)*`,
        `**Carrier Mix**: ${carrierLine}`,
      ],
      actions: [
        { label: 'Open Business Analytics', type: 'navigate', tab: 'business' },
        { label: 'Open CRM', type: 'navigate', tab: 'crm' },
      ],
      followUps: ['Who is my top producer?', 'Who is pending underwriting?', 'What are my overdue tasks?'],
      timestamp: now,
    };
  }

  // 5. Team / Top producer / Leaderboard query
  if (/(top producer|leaderboard|team sales|who sold|downline|best agent|agents on my team)/.test(ql)) {
    const board = ctx.team
      .filter((m) => metrics.scopeIds.has(m.id))
      .map((m) => {
        const mc = ctx.clients.filter((c) => (c.ownerId || 'user-owner') === m.id);
        const ap = mc.reduce((s, c) => s + (c.policy?.monthlyPremium || 0) * 12, 0);
        const issued = mc.filter((c) => c.stage === 'issued' || c.policy?.status === 'issued').length;
        return { m, ap, issued, leads: mc.length };
      })
      .sort((a, b) => b.ap - a.ap);

    const top = board[0];
    return {
      id,
      role: 'assistant',
      title: `Team Leaderboard (${board.length} members)`,
      badge: top ? `#1 ${top.m.name.split(' ')[0]}` : 'Team',
      body: top
        ? `**${top.m.name}** currently leads your visible team with **${formatCurrency(top.ap)} AP** (${top.issued} issued).`
        : 'No team members found yet.',
      bullets: board.map(
        (row, idx) =>
          `${idx + 1}. **${row.m.name}** (${row.m.compLevel}%) — ${formatCurrency(row.ap)} AP · ${row.issued} issued · ${row.leads} clients`
      ),
      actions: [{ label: 'Manage Team & Analytics', type: 'navigate', tab: 'business' }],
      followUps: ['Summarize my business & AP', 'Explain overrides'],
      timestamp: now,
    };
  }

  // 6. Pending underwriting / submitted apps
  if (/(pending|underwriting|submitted|in uw|waiting approval)/.test(ql)) {
    const pending = scopedClients.filter(
      (c) => c.stage === 'pending_uw' || c.stage === 'app_submitted'
    );
    return {
      id,
      role: 'assistant',
      title: `Submitted & Pending Underwriting (${pending.length})`,
      badge: 'Pipeline',
      body:
        pending.length > 0
          ? 'Here are the cases currently waiting on carrier underwriting or issue:'
          : 'You have no submitted or pending underwriting cases right now.',
      bullets: pending.map((c) => {
        const carrier = c.policy?.carrierId
          ? CARRIERS[c.policy.carrierId].name
          : c.recommendedCarrierId
          ? CARRIERS[c.recommendedCarrierId].name
          : 'Unassigned';
        const ap = (c.policy?.monthlyPremium || 0) * 12;
        return `**${c.name}** — ${carrier} (${c.policy?.productName || c.recommendedProduct || 'Policy'}) · ${formatCurrency(ap)} AP · *${c.stage.replace('_', ' ')}*`;
      }),
      actions: pending[0]
        ? [
            { label: `Open ${pending[0].name.split(' ')[0]}`, type: 'open_client', clientId: pending[0].id },
            { label: 'View CRM Pipeline', type: 'navigate', tab: 'crm' },
          ]
        : [{ label: 'Open CRM', type: 'navigate', tab: 'crm' }],
      followUps: ['What are my overdue tasks?', 'Summarize my business & AP'],
      timestamp: now,
    };
  }

  // 7. Tasks / Overdue / Reminders query
  if (/(task|tasks|overdue|reminder|reminders|due today|schedule|calls today)/.test(ql)) {
    const overdue = ctx.tasks.filter((t) => !t.completed && t.dueDate < today);
    const dueToday = ctx.tasks.filter((t) => !t.completed && t.dueDate === today);
    const upcoming = ctx.tasks.filter((t) => !t.completed && t.dueDate > today);
    const clientById = new Map(ctx.clients.map((c) => [c.id, c]));
    return {
      id,
      role: 'assistant',
      title: `Your Task Queue (${overdue.length} overdue · ${dueToday.length} today)`,
      badge: overdue.length > 0 ? 'Action Needed' : 'On Track',
      body:
        overdue.length + dueToday.length > 0
          ? 'Focus on overdue items first, then knock out today’s appointments:'
          : 'You are completely caught up on overdue and today’s reminders!',
      bullets: [
        ...overdue.map(
          (t) => `🔴 **OVERDUE (${t.dueDate})**: ${t.title}${t.clientId && clientById.get(t.clientId) ? ` — *${clientById.get(t.clientId)!.name}*` : ''}`
        ),
        ...dueToday.map(
          (t) => `🔵 **Today ${t.dueTime || ''}**: ${t.title}${t.clientId && clientById.get(t.clientId) ? ` — *${clientById.get(t.clientId)!.name}*` : ''}`
        ),
        upcoming.length > 0 ? `Upcoming later: ${upcoming.length} scheduled task(s).` : '',
      ].filter(Boolean),
      actions: [{ label: 'Open Tasks Hub', type: 'navigate', tab: 'tasks' }],
      followUps: ['Summarize my business & AP', 'Follow-up text template'],
      timestamp: now,
    };
  }

  // 8. Pivot Ladder & GI-Everywhere & Quick Rules
  if (/pivot ladder/.test(ql)) {
    return {
      id,
      role: 'assistant',
      title: 'The 5-Step Pivot Ladder',
      badge: 'Carrier Guide',
      body: 'Follow this exact order on Final Expense calls so you never waste an application:',
      bullets: PIVOT_LADDER.map((r) => `**${r.step}. ${r.title}**: ${r.detail}`),
      actions: [{ label: 'Open Walkthrough', type: 'navigate', tab: 'walkthrough' }],
      followUps: ['GI-everywhere triggers', 'Client has CHF & A-fib'],
      timestamp: now,
    };
  }

  if (/(gi.?everywhere|declined everywhere|always guaranteed|auto gi)/.test(ql)) {
    return {
      id,
      role: 'assistant',
      title: 'Declined Everywhere → Go Guaranteed Issue',
      badge: 'GI Fast Gate',
      body: 'All 4 Final Expense carriers decline these triggers. Skip standard apps and go straight to **Corebridge GIWL (50–80, up to $25k)** or **Mutual of Omaha GI**:',
      bullets: GI_EVERYWHERE_LIST,
      actions: [{ label: 'View Pivot & GI Guide', type: 'navigate', tab: 'lookup' }],
      followUps: ['Simplified vs Guaranteed Issue', 'Open Walkthrough'],
      timestamp: now,
    };
  }

  if (/(quick rule|cheat sheet|which carrier)/.test(ql)) {
    return {
      id,
      role: 'assistant',
      title: 'Carrier Quick Rules',
      badge: 'Cheat Sheet',
      body: 'Fast cheat sheet to pick the right carrier on any live call:',
      bullets: QUICK_RULES.map((r) => `**${r.label}**: ${r.answer}`),
      actions: [{ label: 'Open Lookup', type: 'navigate', tab: 'lookup' }],
      followUps: ['Explain the Pivot Ladder', 'Compare all 5 carriers'],
      timestamp: now,
    };
  }

  // 9. Specific Health Condition lookup (35 conditions!)
  const matchedConds = HEALTH_CONDITIONS.filter((c) => {
    const terms = [c.name.toLowerCase(), ...(c.keywords || []).map((k) => k.toLowerCase())];
    return terms.some((t) => t.length >= 3 && ql.includes(t));
  });
  if (matchedConds.length > 0 && !/(objection|script|think about it)/.test(ql)) {
    const top = matchedConds.slice(0, 2);
    return {
      id,
      role: 'assistant',
      title:
        top.length === 1
          ? `Underwriting: ${top[0].name}`
          : `Underwriting: ${top.map((c) => c.name).join(' + ')}`,
      badge: top.some((c) => c.alwaysGI) ? 'GI Trigger' : 'Condition Guide',
      body: top.map((c) => `**${c.name}** → Pivot: *${c.pivotTo}*`).join('\n'),
      bullets: top.flatMap((c) => [
        `• **Americo**: ${c.rules.americo.status.toUpperCase()} — ${c.rules.americo.detail}`,
        `• **Mutual of Omaha**: ${c.rules.mutual_of_omaha.status.toUpperCase()} — ${c.rules.mutual_of_omaha.detail}`,
        `• **Corebridge**: ${c.rules.corebridge.status.toUpperCase()} — ${c.rules.corebridge.detail}`,
        `• **Transamerica**: ${c.rules.transamerica.status.toUpperCase()} — ${c.rules.transamerica.detail}`,
      ]),
      actions: [
        { label: 'Run in Walkthrough', type: 'navigate', tab: 'walkthrough' },
        { label: 'Open Conditions Matrix', type: 'navigate', tab: 'lookup' },
      ],
      followUps: ['Explain the Pivot Ladder', 'What if a client takes Eliquis?'],
      timestamp: now,
    };
  }

  // 10. Specific Carrier Pitch / Info
  const matchedCarrier = CARRIER_ORDER.map((cid) => CARRIERS[cid]).find((c) => {
    const nl = c.name.toLowerCase();
    return ql.includes(nl) || (c.id === 'mutual_of_omaha' && /\bmoo\b|omaha/.test(ql));
  });
  if (matchedCarrier && !/(compare all)/.test(ql)) {
    return {
      id,
      role: 'assistant',
      title: `${matchedCarrier.name} (AM Best: ${matchedCarrier.amBest})`,
      badge: matchedCarrier.founded,
      body: `**Best for**: ${matchedCarrier.bestFor}.\n**Why**: ${matchedCarrier.why}`,
      script: matchedCarrier.pitch,
      bullets: [
        `FE Product: ${matchedCarrier.feProduct}`,
        matchedCarrier.termProduct ? `Term / MP: ${matchedCarrier.termProduct}` : '',
        matchedCarrier.giProduct ? `GI Option: ${matchedCarrier.giProduct}` : '',
        matchedCarrier.naicNote ? matchedCarrier.naicNote : '',
        matchedCarrier.drugListNote,
      ].filter(Boolean),
      actions: [{ label: 'Open Carrier Cards', type: 'navigate', tab: 'lookup' }],
      followUps: ['Explain the Pivot Ladder', 'Quick rules cheat sheet'],
      timestamp: now,
    };
  }

  // 11. Compare all 5 carriers
  if (/(compare|all carriers|lineup|5 carriers|am best)/.test(ql)) {
    return {
      id,
      role: 'assistant',
      title: 'Your 5-Carrier Lineup at a Glance',
      badge: 'Comparison',
      body: 'Summary of strengths and AM Best ratings across your guide:',
      bullets: CARRIER_ORDER.map((cid) => {
        const c = CARRIERS[cid];
        return `**${c.name}** (AM Best ${c.amBest}) — *${c.bestFor}*`;
      }),
      actions: [{ label: 'View Radar Chart', type: 'navigate', tab: 'lookup' }],
      followUps: ['Quick rules cheat sheet', 'Explain the Pivot Ladder'],
      timestamp: now,
    };
  }

  // 12. Score curated Insurance Knowledge Base (TF-IDF-like token + phrase match)
  const qTokens = tokenize(q);
  let bestEntry = INSURANCE_KNOWLEDGE[0];
  let bestScore = 0;

  for (const entry of INSURANCE_KNOWLEDGE) {
    let score = 0;
    const titleLower = entry.title.toLowerCase();
    if (titleLower.includes(ql) && ql.length > 3) score += 12;

    for (const kw of entry.keywords) {
      const kwl = kw.toLowerCase();
      if (ql.includes(kwl)) score += kwl.includes(' ') ? 10 : 6;
      else {
        const kwTokens = tokenize(kwl);
        for (const t of qTokens) {
          if (kwTokens.includes(t)) score += 3;
        }
      }
    }

    const ansLower = `${entry.answer} ${(entry.bullets || []).join(' ')}`.toLowerCase();
    for (const t of qTokens) {
      if (titleLower.includes(t)) score += 3;
      else if (ansLower.includes(t)) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestScore >= 3) {
    return {
      id,
      role: 'assistant',
      title: bestEntry.title,
      badge: bestEntry.category,
      body: bestEntry.answer,
      bullets: bestEntry.bullets,
      script: bestEntry.script,
      actions: bestEntry.script
        ? [{ label: 'Copy Script', type: 'copy_text', text: bestEntry.script }]
        : undefined,
      followUps: bestEntry.followUps || ['Summarize my business & AP', 'Explain the Pivot Ladder'],
      timestamp: now,
    };
  }

  // 13. Smart fallback listing what the local assistant can do
  return {
    id,
    role: 'assistant',
    title: 'I can help with your entire book & insurance questions',
    badge: 'Local AI',
    body: `I run **100% locally inside iAgent** with zero external API. I didn't find an exact match for "${q}", so try asking about one of these:`,
    bullets: [
      '**Your Business & CRM**: *"Summarize my business & AP"*, *"Who is pending underwriting?"*, *"Who is my top producer?"*, *"What are my overdue tasks?"*',
      '**Specific Client**: *"Tell me about Margaret"*, *"Draft a follow-up text for Sandra"*',
      '**Underwriting & Meds**: *"Client has CHF & A-fib"*, *"What if a client takes Eliquis?"*, *"Explain the Pivot Ladder"*, *"GI-everywhere triggers"*',
      '**Sales & Insurance Basics**: *"I need to think about it"*, *"Too expensive objection"*, *"Explain chargebacks"*, *"What is an IUL?"*, *"How does AP work?"*',
    ],
    followUps: [
      'Summarize my business & AP',
      'What if a client takes Eliquis?',
      'Client says I need to think about it',
      'Explain chargebacks',
    ],
    timestamp: now,
  };
}
