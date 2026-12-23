import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Flag,
  GraduationCap,
  Layers,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { EXAM_CATEGORIES, EXAM_QUESTIONS, type ExamQuestion } from '../data/examQuestions';
import type { ExamAttempt, FlashcardMastery, StudyProgress } from '../types';
import { uid } from '../utils/storage';
import { GlassCard, SegmentedControl } from './GlassUI';

type EduTab = 'analytics' | 'quiz' | 'flashcards' | 'bank';

const DEFAULT_STUDY: StudyProgress = {
  attempts: [],
  mastery: {},
  questionStats: {},
  passTargetPct: 70,
};

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ExamPrepModule({
  progress: rawProgress,
  onSaveProgress,
  onBack,
  onToast,
}: {
  progress?: StudyProgress;
  onSaveProgress: (next: StudyProgress) => void;
  onBack?: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const progress = rawProgress || DEFAULT_STUDY;
  const [subTab, setSubTab] = useState<EduTab>('analytics');

  // Quiz setup & active runner
  const [quizCategory, setQuizCategory] = useState<string>('All');
  const [quizMode, setQuizMode] = useState<'practice' | 'timed'>('practice');
  const [quizCount, setQuizCount] = useState<number>(10);
  const [activeQuiz, setActiveQuiz] = useState<{
    mode: ExamAttempt['mode'];
    category: string;
    questions: ExamQuestion[];
    index: number;
    answers: Record<string, number>;
    flagged: string[];
    startedAt: number;
    timeLimitSec: number;
    finished?: ExamAttempt;
  } | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Flashcards state
  const [fcCategory, setFcCategory] = useState<string>('All');
  const [fcFilter, setFcFilter] = useState<'all' | 'learning' | 'mastered'>('all');
  const [fcOrder, setFcOrder] = useState<string[]>(() => EXAM_QUESTIONS.map((q) => q.id));
  const [fcIndex, setFcIndex] = useState(0);
  const [fcFlipped, setFcFlipped] = useState(false);

  // Bank search
  const [bankSearch, setBankSearch] = useState('');
  const [bankCat, setBankCat] = useState('All');

  // Timer tick for active exam
  useEffect(() => {
    if (!activeQuiz || activeQuiz.finished) return;
    const t = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - activeQuiz.startedAt) / 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [activeQuiz]);

  // Strategic Analytics computations
  const analytics = useMemo(() => {
    const attempts = progress.attempts || [];
    const totalAttempts = attempts.length;
    const bestScore = attempts.reduce((m, a) => Math.max(m, a.scorePct), 0);
    const avgScore =
      totalAttempts > 0
        ? Math.round(attempts.reduce((s, a) => s + a.scorePct, 0) / totalAttempts)
        : 0;
    const masteredCount = EXAM_QUESTIONS.filter((q) => progress.mastery[q.id] === 'mastered').length;
    const learningCount = EXAM_QUESTIONS.filter((q) => progress.mastery[q.id] === 'learning').length;

    const categoryStats = EXAM_CATEGORIES.map((cat) => {
      const qs = EXAM_QUESTIONS.filter((q) => q.category === cat);
      let seen = 0;
      let correct = 0;
      for (const q of qs) {
        const st = progress.questionStats[q.id];
        if (st) {
          seen += st.seen;
          correct += st.correct;
        }
      }
      const accuracy = seen > 0 ? Math.round((correct / seen) * 100) : null;
      return { category: cat, total: qs.length, seen, correct, accuracy };
    });

    const weakCats = [...categoryStats]
      .filter((c) => c.accuracy !== null)
      .sort((a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100));

    // Readiness score blends recent avg score + flashcard mastery
    const masteryPct = Math.round((masteredCount / Math.max(1, EXAM_QUESTIONS.length)) * 100);
    const readiness =
      totalAttempts > 0 ? Math.round(avgScore * 0.7 + masteryPct * 0.3) : masteryPct;

    const recentMissedIds = Array.from(
      new Set(attempts.slice(0, 5).flatMap((a) => a.missedIds || []))
    );

    return {
      totalAttempts,
      bestScore,
      avgScore,
      masteredCount,
      learningCount,
      readiness,
      categoryStats,
      weakCats,
      recentMissedIds,
    };
  }, [progress]);

  const startQuiz = (
    mode: ExamAttempt['mode'],
    category = quizCategory,
    count = quizCount,
    specificIds?: string[]
  ) => {
    let pool = EXAM_QUESTIONS;
    if (specificIds && specificIds.length > 0) {
      pool = EXAM_QUESTIONS.filter((q) => specificIds.includes(q.id));
    } else if (mode === 'weak_spots' && analytics.weakCats.length > 0) {
      const targetCats = new Set(analytics.weakCats.slice(0, 2).map((c) => c.category));
      pool = EXAM_QUESTIONS.filter((q) => targetCats.has(q.category));
    } else if (category !== 'All') {
      pool = EXAM_QUESTIONS.filter((q) => q.category === category);
    }

    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, Math.min(count, shuffled.length));
    if (chosen.length === 0) {
      onToast('No questions available', 'Try another category or reset filters.', 'warning');
      return;
    }

    setElapsedSec(0);
    setActiveQuiz({
      mode,
      category: specificIds ? 'Missed Review' : mode === 'weak_spots' ? 'Weakest Topics' : category,
      questions: chosen,
      index: 0,
      answers: {},
      flagged: [],
      startedAt: Date.now(),
      timeLimitSec: chosen.length === 90 ? 105 * 60 : chosen.length * 60, // Official 105 min for full 90-Q exam
    });
    setSubTab('quiz');
  };

  const finishQuiz = () => {
    if (!activeQuiz || activeQuiz.finished) return;
    const durationSec = Math.max(1, Math.floor((Date.now() - activeQuiz.startedAt) / 1000));
    const missedIds: string[] = [];
    const byCategory: Record<string, { correct: number; total: number }> = {};
    const nextStats = { ...progress.questionStats };
    const nextMastery = { ...progress.mastery };
    let correctCount = 0;

    for (const q of activeQuiz.questions) {
      const chosen = activeQuiz.answers[q.id];
      const ok = chosen === q.correctIndex;
      if (ok) correctCount += 1;
      else missedIds.push(q.id);

      const catCur = byCategory[q.category] || { correct: 0, total: 0 };
      catCur.total += 1;
      if (ok) catCur.correct += 1;
      byCategory[q.category] = catCur;

      const qsCur = nextStats[q.id] || { seen: 0, correct: 0 };
      nextStats[q.id] = { seen: qsCur.seen + 1, correct: qsCur.correct + (ok ? 1 : 0) };
      if (!ok) nextMastery[q.id] = 'learning';
    }

    const scorePct = Math.round((correctCount / activeQuiz.questions.length) * 100);
    const attempt: ExamAttempt = {
      id: uid('exam'),
      date: new Date().toISOString(),
      mode: activeQuiz.mode,
      category: activeQuiz.category,
      totalQuestions: activeQuiz.questions.length,
      correctCount,
      scorePct,
      durationSec,
      missedIds,
      byCategory,
    };

    onSaveProgress({
      ...progress,
      attempts: [attempt, ...(progress.attempts || [])].slice(0, 50),
      questionStats: nextStats,
      mastery: nextMastery,
    });
    setActiveQuiz({ ...activeQuiz, finished: attempt });
    onToast(
      scorePct >= progress.passTargetPct ? `Passed! ${scorePct}%` : `Scored ${scorePct}%`,
      missedIds.length > 0 ? `${missedIds.length} missed question(s) added to Learning.` : 'Perfect run!',
      scorePct >= progress.passTargetPct ? 'success' : 'warning'
    );
  };

  // Filtered flashcards
  const deck = useMemo(() => {
    const byId = new Map(EXAM_QUESTIONS.map((q) => [q.id, q]));
    return fcOrder
      .map((id) => byId.get(id))
      .filter((q): q is ExamQuestion => Boolean(q))
      .filter((q) => (fcCategory === 'All' ? true : q.category === fcCategory))
      .filter((q) => {
        if (fcFilter === 'all') return true;
        const m = progress.mastery[q.id] || 'learning';
        if (fcFilter === 'mastered') return m === 'mastered';
        return m !== 'mastered';
      });
  }, [fcOrder, fcCategory, fcFilter, progress.mastery]);

  const currentCard = deck[Math.min(fcIndex, Math.max(0, deck.length - 1))];

  const setCardMastery = (qId: string, level: FlashcardMastery) => {
    onSaveProgress({
      ...progress,
      mastery: { ...progress.mastery, [qId]: level },
    });
    setFcFlipped(false);
    setFcIndex((idx) => (idx + 1 < deck.length ? idx + 1 : 0));
  };

  const bankItems = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return EXAM_QUESTIONS.filter((item) => {
      if (bankCat !== 'All' && item.category !== bankCat) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.explanation.toLowerCase().includes(q) ||
        item.choices.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [bankSearch, bankCat]);

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="glass-btn rounded-full px-3 py-1 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Onboarding
            </button>
          ) : null}
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-[var(--accent)]" />
            State Life Producer Exam Prep
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            90-question simulator, flashcards, explanations &amp; analytics—saved automatically to your account.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="pill-ok text-[11px] font-bold px-3 py-1.5 rounded-full">
            Full {EXAM_QUESTIONS.length}-Q Maryland Life Exam Bank · 70% Pass Target
          </span>
          <button
            type="button"
            onClick={() => startQuiz('practice', 'All', Math.min(10, EXAM_QUESTIONS.length))}
            className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Quick Practice
          </button>
        </div>
      </div>

      <SegmentedControl<EduTab>
        value={subTab}
        onChange={setSubTab}
        options={[
          { value: 'analytics', label: 'Analytics' },
          { value: 'quiz', label: 'Practice Test' },
          { value: 'flashcards', label: 'Flashcards', badge: deck.length },
          { value: 'bank', label: 'Answer Bank', badge: EXAM_QUESTIONS.length },
        ]}
      />

      {/* === ANALYTICS OVERVIEW === */}
      {subTab === 'analytics' ? (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard variant="strong" className="p-4">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Target className="w-3.5 h-3.5 text-[var(--accent)]" /> Exam Readiness
              </p>
              <p className="text-3xl font-bold mt-1">{analytics.readiness}%</p>
              <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                Target to pass: {progress.passTargetPct}%
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-emerald-500" /> Best Score
              </p>
              <p className="text-3xl font-bold mt-1">{analytics.bestScore}%</p>
              <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                {analytics.totalAttempts} attempt(s)
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" /> Flashcards Mastered
              </p>
              <p className="text-3xl font-bold mt-1">
                {analytics.masteredCount}/{EXAM_QUESTIONS.length}
              </p>
              <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                {analytics.learningCount} marked learning
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <BarChart3 className="w-3.5 h-3.5 text-amber-500" /> Missed Queue
              </p>
              <p className="text-3xl font-bold mt-1">{analytics.recentMissedIds.length}</p>
              <button
                type="button"
                disabled={analytics.recentMissedIds.length === 0}
                onClick={() =>
                  startQuiz('missed', 'All', 50, analytics.recentMissedIds)
                }
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer disabled:opacity-40"
              >
                Drill missed →
              </button>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Category Mastery */}
            <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15.5px] font-bold">Topic Mastery &amp; Weak Spots</h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Focus study time on any topic scoring below {progress.passTargetPct}%.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startQuiz('weak_spots', 'All', 10)}
                  className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" /> Drill Weakest Topics
                </button>
              </div>
              <div className="flex flex-col gap-3">
                {analytics.categoryStats.map((c) => {
                  const pct = c.accuracy ?? 0;
                  const barColor =
                    c.accuracy === null
                      ? 'rgba(148,163,184,0.35)'
                      : pct >= progress.passTargetPct
                      ? '#10b981'
                      : pct >= 55
                      ? '#f59e0b'
                      : '#ef4444';
                  return (
                    <div key={c.category} className="glass-subtle rounded-2xl p-3">
                      <div className="flex items-center justify-between gap-2 text-[12.5px] mb-1.5">
                        <span className="font-bold">{c.category}</span>
                        <div className="flex items-center gap-2.5">
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {c.seen > 0 ? `${c.correct}/${c.seen} right` : `${c.total} Qs`}
                          </span>
                          <span className="font-bold min-w-[38px] text-right">
                            {c.accuracy === null ? '—' : `${c.accuracy}%`}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${c.accuracy === null ? 0 : Math.max(4, pct)}%`, background: barColor }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </GlassCard>

            {/* Recent Attempts */}
            <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-3">
              <h2 className="text-[15.5px] font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--accent)]" /> Recent Practice Tests
              </h2>
              {progress.attempts.length === 0 ? (
                <div className="glass-subtle rounded-2xl p-6 text-center text-[13px] text-[var(--text-secondary)]">
                  Take your first practice quiz to unlock readiness scores and weak-spot tracking!
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {progress.attempts.slice(0, 6).map((a) => {
                    const passed = a.scorePct >= progress.passTargetPct;
                    return (
                      <div key={a.id} className="glass-subtle rounded-2xl p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold truncate">
                            {a.category} · <span className="capitalize font-medium text-[var(--text-muted)]">{a.mode}</span>
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {a.correctCount}/{a.totalQuestions} · {formatDuration(a.durationSec)} ·{' '}
                            {new Date(a.date).toLocaleDateString()}
                          </p>
                        </div>
                        <span className={`${passed ? 'pill-ok' : 'pill-decline'} text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0`}>
                          {a.scorePct}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      ) : null}

      {/* === PRACTICE TEST / TIMED EXAM SIMULATOR === */}
      {subTab === 'quiz' ? (
        !activeQuiz ? (
          <GlassCard variant="strong" className="p-6 max-w-2xl mx-auto w-full flex flex-col gap-5">
            <div>
              <h2 className="text-xl font-bold">Configure Practice Exam</h2>
              <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                Pick Study Mode for instant explanations or Timed Exam Mode to simulate the real state test.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['practice', 'Study Mode'],
                      ['timed', 'Timed Exam'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setQuizMode(id)}
                      className={`rounded-2xl py-2.5 text-[13px] font-semibold cursor-pointer ${
                        quizMode === id ? 'primary-glass-btn' : 'glass-subtle'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Question Count
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[10, 20, 45, EXAM_QUESTIONS.length].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setQuizCount(n)}
                      className={`rounded-2xl py-2.5 text-[13px] font-semibold cursor-pointer ${
                        quizCount === n ? 'primary-glass-btn' : 'glass-subtle'
                      }`}
                    >
                      {n === EXAM_QUESTIONS.length ? `All (${n})` : n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Category
              </label>
              <select
                className="glass-input"
                value={quizCategory}
                onChange={(e) => setQuizCategory(e.target.value)}
              >
                <option value="All">All Categories ({EXAM_QUESTIONS.length} questions)</option>
                {EXAM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => startQuiz(quizMode, quizCategory, quizCount)}
              className="primary-glass-btn rounded-full py-3 text-[14.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4" /> Start {quizMode === 'timed' ? 'Timed Exam' : 'Practice Quiz'}
            </button>
          </GlassCard>
        ) : activeQuiz.finished ? (
          /* Post-Exam Strategic Results Review */
          <div className="flex flex-col gap-5">
            <GlassCard variant="strong" className="p-6 text-center flex flex-col items-center gap-2">
              <span
                className={`${
                  activeQuiz.finished.scorePct >= progress.passTargetPct ? 'pill-ok' : 'pill-decline'
                } text-[11.5px] font-bold px-3 py-1 rounded-full uppercase`}
              >
                {activeQuiz.finished.scorePct >= progress.passTargetPct
                  ? 'Passing Score'
                  : 'Keep Practicing'}
              </span>
              <h2 className="text-4xl font-bold mt-1">{activeQuiz.finished.scorePct}%</h2>
              <p className="text-[13.5px] text-[var(--text-secondary)]">
                {activeQuiz.finished.correctCount} / {activeQuiz.finished.totalQuestions} correct ·
                Time: {formatDuration(activeQuiz.finished.durationSec)}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-3">
                {activeQuiz.finished.missedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      startQuiz('missed', 'All', 50, activeQuiz.finished!.missedIds)
                    }
                    className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    Retry {activeQuiz.finished.missedIds.length} Missed
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setActiveQuiz(null)}
                  className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
                >
                  New Practice Test
                </button>
              </div>
            </GlassCard>

            <div className="flex flex-col gap-3">
              {activeQuiz.questions.map((q, idx) => {
                const chosen = activeQuiz.answers[q.id];
                const ok = chosen === q.correctIndex;
                return (
                  <GlassCard key={q.id} className="p-4 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[14px] font-bold leading-snug">
                        {idx + 1}. {q.question}
                      </p>
                      {ok ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
                      )}
                    </div>
                    <p className="text-[12.5px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      Correct: {q.choices[q.correctIndex]}
                    </p>
                    {!ok && chosen !== undefined ? (
                      <p className="text-[12px] text-rose-500">
                        Your answer: {q.choices[chosen]}
                      </p>
                    ) : null}
                    <p className="text-[12px] text-[var(--text-secondary)] leading-snug">
                      {q.explanation}
                    </p>
                  </GlassCard>
                );
              })}
            </div>
          </div>
        ) : (
          /* Active Question Runner */
          (() => {
            const q = activeQuiz.questions[activeQuiz.index];
            const chosen = activeQuiz.answers[q.id];
            const isInstant = activeQuiz.mode !== 'timed';
            const isFlagged = activeQuiz.flagged.includes(q.id);
            const remaining = Math.max(0, activeQuiz.timeLimitSec - elapsedSec);
            return (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <GlassCard variant="strong" className="p-6 lg:col-span-9 flex flex-col gap-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                      Question {activeQuiz.index + 1} of {activeQuiz.questions.length} · {q.category}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="pill-neutral text-[11.5px] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {activeQuiz.mode === 'timed'
                          ? formatDuration(remaining)
                          : formatDuration(elapsedSec)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveQuiz({
                            ...activeQuiz,
                            flagged: isFlagged
                              ? activeQuiz.flagged.filter((id) => id !== q.id)
                              : [...activeQuiz.flagged, q.id],
                          })
                        }
                        className={`glass-btn rounded-full px-2.5 py-1 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          isFlagged ? 'text-amber-500' : ''
                        }`}
                      >
                        <Flag className="w-3.5 h-3.5" /> {isFlagged ? 'Flagged' : 'Flag'}
                      </button>
                    </div>
                  </div>

                  <h2 className="text-lg md:text-xl font-bold leading-snug">{q.question}</h2>

                  <div className="flex flex-col gap-2.5">
                    {q.choices.map((choice, cIdx) => {
                      const picked = chosen === cIdx;
                      const showRight = isInstant && chosen !== undefined && cIdx === q.correctIndex;
                      const showWrong = isInstant && picked && cIdx !== q.correctIndex;
                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => {
                            if (isInstant && chosen !== undefined) return;
                            setActiveQuiz({
                              ...activeQuiz,
                              answers: { ...activeQuiz.answers, [q.id]: cIdx },
                            });
                          }}
                          className={`rounded-2xl p-4 text-left text-[13.5px] font-medium flex items-center gap-3 cursor-pointer transition-all border ${
                            showRight
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-200'
                              : showWrong
                              ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-200'
                              : picked
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                              : 'glass-subtle border-transparent hover:border-[var(--accent)]/40'
                          }`}
                        >
                          <span className="w-7 h-7 rounded-full bg-black/10 dark:bg-white/10 text-[12px] font-bold flex items-center justify-center shrink-0">
                            {String.fromCharCode(65 + cIdx)}
                          </span>
                          <span className="flex-1">{choice}</span>
                          {showRight ? <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" /> : null}
                          {showWrong ? <XCircle className="w-5 h-5 text-rose-500 shrink-0" /> : null}
                        </button>
                      );
                    })}
                  </div>

                  {isInstant && chosen !== undefined ? (
                    <div className="rounded-2xl p-4 bg-[var(--accent-soft)] border border-[var(--accent)]/25 text-[13px] leading-relaxed">
                      <strong className="text-[var(--accent)]">Explanation: </strong>
                      {q.explanation}
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--divider)]">
                    <button
                      type="button"
                      disabled={activeQuiz.index === 0}
                      onClick={() => setActiveQuiz({ ...activeQuiz, index: activeQuiz.index - 1 })}
                      className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <ArrowLeft className="w-4 h-4" /> Prev
                    </button>
                    {activeQuiz.index + 1 < activeQuiz.questions.length ? (
                      <button
                        type="button"
                        onClick={() => setActiveQuiz({ ...activeQuiz, index: activeQuiz.index + 1 })}
                        className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        Next <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={finishQuiz}
                        className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
                      >
                        Grade Exam &amp; View Analytics
                      </button>
                    )}
                  </div>
                </GlassCard>

                {/* Question Jump Grid */}
                <GlassCard className="p-4 lg:col-span-3 flex flex-col gap-3">
                  <p className="text-[11.5px] font-bold uppercase text-[var(--text-muted)]">
                    Question Map
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {activeQuiz.questions.map((item, idx) => {
                      const answered = activeQuiz.answers[item.id] !== undefined;
                      const flagged = activeQuiz.flagged.includes(item.id);
                      const isCur = idx === activeQuiz.index;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveQuiz({ ...activeQuiz, index: idx })}
                          className={`rounded-xl py-2 text-[12px] font-bold cursor-pointer border ${
                            isCur
                              ? 'primary-glass-btn border-transparent'
                              : flagged
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
                              : answered
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                              : 'glass-subtle border-transparent'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={finishQuiz}
                    className="glass-btn rounded-full py-2 text-[12px] font-semibold cursor-pointer"
                  >
                    Submit &amp; Score Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveQuiz(null)}
                    className="text-[11.5px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                  >
                    Exit Quiz
                  </button>
                </GlassCard>
              </div>
            );
          })()
        )
      ) : null}

      {/* === FLASHCARDS === */}
      {subTab === 'flashcards' ? (
        <div className="flex flex-col gap-4 max-w-2xl mx-auto w-full">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="glass-input !w-auto !py-1.5 !text-[12.5px]"
                value={fcCategory}
                onChange={(e) => {
                  setFcCategory(e.target.value);
                  setFcIndex(0);
                  setFcFlipped(false);
                }}
              >
                <option value="All">All Categories</option>
                {EXAM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <SegmentedControl<'all' | 'learning' | 'mastered'>
                size="sm"
                value={fcFilter}
                onChange={(v) => {
                  setFcFilter(v);
                  setFcIndex(0);
                  setFcFlipped(false);
                }}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'learning', label: 'Learning' },
                  { value: 'mastered', label: 'Mastered' },
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setFcOrder([...fcOrder].sort(() => Math.random() - 0.5));
                setFcIndex(0);
                setFcFlipped(false);
              }}
              className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" /> Shuffle
            </button>
          </div>

          {!currentCard ? (
            <GlassCard className="p-8 text-center text-[13.5px] text-[var(--text-secondary)]">
              No flashcards match this filter! Switch back to “All”.
            </GlassCard>
          ) : (
            <>
              <GlassCard
                variant="strong"
                onClick={() => setFcFlipped((f) => !f)}
                className="p-8 min-h-[260px] flex flex-col justify-between gap-4 cursor-pointer select-none transition-transform active:scale-[0.99]"
              >
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
                  <span className="text-[var(--accent)]">
                    {fcFlipped ? 'Answer & Explanation' : `Question · ${currentCard.category}`}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {Math.min(fcIndex + 1, deck.length)} / {deck.length}
                  </span>
                </div>

                {!fcFlipped ? (
                  <p className="text-xl md:text-2xl font-bold leading-snug text-center my-auto">
                    {currentCard.question}
                  </p>
                ) : (
                  <div className="space-y-3 my-auto">
                    <p className="text-lg md:text-xl font-bold text-emerald-600 dark:text-emerald-400">
                      {currentCard.choices[currentCard.correctIndex]}
                    </p>
                    <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
                      {currentCard.explanation}
                    </p>
                  </div>
                )}

                <p className="text-[11.5px] text-center text-[var(--text-muted)]">
                  Tap card to flip {fcFlipped ? 'back to question' : 'for answer'}
                </p>
              </GlassCard>

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCardMastery(currentCard.id, 'learning')}
                  className="glass-btn rounded-2xl py-2.5 text-[12.5px] font-semibold text-rose-500 cursor-pointer"
                >
                  Still Learning
                </button>
                <button
                  type="button"
                  onClick={() => setCardMastery(currentCard.id, 'almost')}
                  className="glass-btn rounded-2xl py-2.5 text-[12.5px] font-semibold text-amber-500 cursor-pointer"
                >
                  Almost
                </button>
                <button
                  type="button"
                  onClick={() => setCardMastery(currentCard.id, 'mastered')}
                  className="primary-glass-btn rounded-2xl py-2.5 text-[12.5px] font-semibold cursor-pointer"
                >
                  Mastered ✓
                </button>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <button
                  type="button"
                  onClick={() => {
                    setFcIndex((i) => (i - 1 + deck.length) % deck.length);
                    setFcFlipped(false);
                  }}
                  className="glass-btn rounded-full px-3.5 py-1.5 font-semibold cursor-pointer"
                >
                  ← Prev Card
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFcIndex((i) => (i + 1) % deck.length);
                    setFcFlipped(false);
                  }}
                  className="glass-btn rounded-full px-3.5 py-1.5 font-semibold cursor-pointer"
                >
                  Next Card →
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* === FULL ANSWER BANK === */}
      {subTab === 'bank' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search any exam question, term, or answer..."
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input sm:w-[220px]"
              value={bankCat}
              onChange={(e) => setBankCat(e.target.value)}
            >
              <option value="All">All Categories</option>
              {EXAM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-3">
            {bankItems.map((q) => {
              const mastery = progress.mastery[q.id];
              return (
                <GlassCard key={q.id} className="p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-[var(--accent)]">
                      {q.category}
                    </span>
                    {mastery ? (
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          mastery === 'mastered' ? 'pill-ok' : mastery === 'almost' ? 'pill-depends' : 'pill-decline'
                        }`}
                      >
                        {mastery}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[14px] font-bold leading-snug">{q.question}</p>
                  <p className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ {q.choices[q.correctIndex]}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] leading-snug">
                    {q.explanation}
                  </p>
                </GlassCard>
              );
            })}
            <GlassCard variant="subtle" className="p-4 text-[12px] text-[var(--text-secondary)] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>
                Covers all 6 Maryland Prometric Life Producer exam domains ({EXAM_QUESTIONS.length} practice
                questions matching the 80 scored + 10 pretest format, 70% pass target, 105 min timed).
                Always confirm current statutory figures against official MIA materials before exam day.
              </span>
            </GlassCard>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Reset all Education exam history and flashcard mastery?')) {
                    onSaveProgress(DEFAULT_STUDY);
                    onToast('Study Progress Reset', undefined, 'info');
                  }
                }}
                className="text-[12px] text-[var(--text-muted)] hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Study Progress
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
