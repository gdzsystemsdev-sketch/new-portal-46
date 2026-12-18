import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Banknote, ChartBar as BarChart3, Check, ChevronRight, CircleDollarSign, Clock3, FileText, Goal, HeartPulse, ChartLine as LineChart, Pencil, Plus, ScrollText, Trash2, Wallet, WalletCards, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useModelPortal } from '@/components/ModelPortalProvider';
import { SANDBOX_CREATOR_ID } from '@/lib/creatorStore';
import { activityPillClass } from '@/lib/modelStatistics';
import { platformRosterForModel, type PlatformCategoryKey } from '@/lib/platformStore';
import { loadEntries, loadPlatformConfig } from '@/lib/statistics';
import { PAYOUT_STATUSES, loadPayouts as loadAdminPayouts, requestPayout, type PayoutStatus } from '@/lib/payouts';
import { subscribe } from '@/lib/snapshotStore';
import {
  formatCurrency,
  loadActivityStats,
  loadGoals,
  loadNotes,
  loadPayoutMethod,
  loadPayouts,
  loadPlatformMetrics,
  newId,
  saveGoals,
  saveNotes,
  type ActivityStats,
  type GoalType,
  type PersonalGoal,
  type PayoutMethod,
  type PayoutRecord,
  type PlatformMetric,
  type StatisticsCategory,
  type StatisticsNote,
  type StatisticsNoteCategory,
} from '@/lib/modelStatistics';

type Panel = 'platforms' | 'payouts' | 'activity' | 'goals' | 'notes' | null;
type PlatformTab = 'All Platforms' | StatisticsCategory;

const QUICK_LINKS: Array<{ key: Exclude<Panel, null>; title: string; subtitle: string; icon: typeof BarChart3 }> = [
  { key: 'platforms', title: 'Earnings by Platform', subtitle: 'Breakdown across Streaming, Off-Platform & Subscriptions', icon: BarChart3 },
  { key: 'payouts', title: 'Payout Tracker', subtitle: '4-step payout stages, issued history & payment method', icon: WalletCards },
  { key: 'activity', title: 'Stream & Activity Stats', subtitle: 'Hours logged, shifts completed & performance trends', icon: Clock3 },
  { key: 'goals', title: 'My Goals & Milestones', subtitle: 'Personal income, hour & milestone targets', icon: Goal },
  { key: 'notes', title: 'Earnings Notes', subtitle: 'Questions or notes about your numbers & payouts', icon: ScrollText },
];

const NOTE_CATEGORIES: StatisticsNoteCategory[] = ['Payout Questions', 'Rate & Split Notes', 'General Notes'];
const GOAL_TYPES: GoalType[] = ['Monthly Net Goal', 'Weekly Stream Hours Goal', 'Custom Savings Goal'];

export default function ModelStatistics() {
  const { creatorId } = useModelPortal();
  const navigate = useNavigate();
  const effectiveCreatorId = creatorId ?? SANDBOX_CREATOR_ID;
  const [panel, setPanel] = useState<Panel>(null);
  const [metrics, setMetrics] = useState<PlatformMetric[]>([]);
  const [activity, setActivity] = useState<ActivityStats>({ streamingHours: 0, shiftsCompleted: 0, offPlatformActivity: 0, subscriptionActivity: 0 });
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod | null>(null);
  const [goals, setGoals] = useState<PersonalGoal[]>([]);
  const [notes, setNotes] = useState<StatisticsNote[]>([]);
  const [storageError, setStorageError] = useState('');

  useEffect(() => {
    setMetrics(loadPlatformMetrics(effectiveCreatorId));
    setActivity(loadActivityStats(effectiveCreatorId));
    setPayouts(loadPayouts(effectiveCreatorId));
    setPayoutMethod(loadPayoutMethod(effectiveCreatorId));
    setGoals(loadGoals(effectiveCreatorId));
    setNotes(loadNotes(effectiveCreatorId));
    const reloadMetrics = () => setMetrics(loadPlatformMetrics(effectiveCreatorId));
    const unsubscribe = subscribe(reloadMetrics);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith('minicookies_')) reloadMetrics();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, [effectiveCreatorId]);

  const netTotal = metrics.reduce((total, metric) => total + metric.net, 0);
  const nextPayout = Math.max(netTotal - payouts.reduce((total, payout) => total + payout.amount, 0), 0);
  const saveGoalList = (next: PersonalGoal[]) => {
    if (!saveGoals(effectiveCreatorId, next)) setStorageError('Storage may be full. This goal could not be saved.');
    setGoals(next);
  };
  const saveNoteList = (next: StatisticsNote[]) => {
    if (!saveNotes(effectiveCreatorId, next)) setStorageError('Storage may be full. This note could not be saved.');
    setNotes(next);
  };
  const goToSettings = () => navigate('/model/settings');

  if (panel === 'platforms') return <EarningsByPlatform metrics={metrics} onBack={() => setPanel(null)} />;
  if (panel === 'payouts') return <PayoutTracker creatorId={effectiveCreatorId} amount={nextPayout} method={payoutMethod} payouts={payouts} onBack={() => setPanel(null)} onSettings={goToSettings} />;
  if (panel === 'activity') return <ActivityView activity={activity} onBack={() => setPanel(null)} />;
  if (panel === 'goals') return <GoalsView goals={goals} netTotal={netTotal} activity={activity} onBack={() => setPanel(null)} onSave={saveGoalList} />;
  if (panel === 'notes') return <NotesView notes={notes} onBack={() => setPanel(null)} onSave={saveNoteList} />;

  return <div className="w-full space-y-8">
    {storageError && <button onClick={() => setStorageError('')} className="flex w-full items-center justify-between rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm text-amber-200"><span>{storageError}</span><X size={17} /></button>}
    <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:p-8"><div className="flex items-start gap-4"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FF1493] text-black"><LineChart size={23} /></span><div className="min-w-0"><h1 className="text-[25px] font-bold leading-tight text-white">Statistics &amp; Earnings</h1><p className="mt-2 text-base leading-relaxed text-[#888888]">Track your earnings, payout status, stream hours, and personal goals.</p></div></div><p className="mt-5 text-sm text-[#666666]">{effectiveCreatorId === SANDBOX_CREATOR_ID ? 'Sandbox preview' : 'Your private creator workspace'}</p></section>
    <SummaryCard net={netTotal} hours={activity.streamingHours} nextPayout={nextPayout} onSettings={goToSettings} />
    <section><p className="mb-4 text-xs font-bold uppercase tracking-[0.24em] text-[#888888]">Quick Links</p><div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{QUICK_LINKS.map((link) => { const Icon = link.icon; return <button key={link.key} onClick={() => setPanel(link.key)} className="group flex min-h-[142px] flex-col items-start justify-between rounded-2xl border border-white/10 bg-[#0A0A0A] p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#FF1493]/60 hover:bg-[#111111] sm:min-h-[154px] sm:p-5"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493] text-black transition-transform group-hover:scale-105"><Icon size={20} /></span><span className="mt-5 block"><span className="block text-base font-bold leading-tight text-white sm:text-[17px]">{link.title}</span><span className="mt-1 block line-clamp-2 text-sm leading-snug text-[#888888]">{link.subtitle}</span></span></button>; })}</div></section>
  </div>;
}

function SummaryCard({ net, hours, nextPayout, onSettings }: { net: number; hours: number; nextPayout: number; onSettings: () => void }) {
  return <section className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="grid grid-cols-3 gap-3"><Metric label="My Net Earnings" value={formatCurrency(net)} /><Metric label="Hours Streamed" value={`${hours}h`} /><Metric label="Next Payout" value={formatCurrency(nextPayout)} /></div><button onClick={onSettings} className="mt-5 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF1493] text-sm font-bold text-black hover:opacity-90">Manage Payout Method <ChevronRight size={17} /></button></section>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#888888]">{label}</p><p className="mt-2 truncate text-xl font-bold text-white sm:text-2xl">{value}</p></div>; }

function SubViewShell({ title, subtitle, onBack, children, action }: { title: string; subtitle: string; onBack: () => void; children: ReactNode; action?: ReactNode }) {
  return <div className="w-full space-y-6"><button onClick={onBack} className="flex min-h-[48px] items-center gap-2 rounded-xl px-1 text-base font-semibold text-[#FF1493] transition-colors hover:text-white"><ArrowLeft size={20} /> Back to Statistics &amp; Earnings</button><div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-[25px] font-bold leading-tight text-white">{title}</h1><p className="mt-2 max-w-2xl text-base leading-relaxed text-[#888888]">{subtitle}</p></div>{action}</div>{children}</div>;
}

function EarningsByPlatform({ metrics, onBack }: { metrics: PlatformMetric[]; onBack: () => void }) {
  const [active, setActive] = useState<PlatformTab>('All Platforms');
  const visible = active === 'All Platforms' ? metrics : metrics.filter((metric) => metric.category === active);
  const groups: StatisticsCategory[] = ['Streaming', 'Off-Platform', 'Subscriptions'];
  return <SubViewShell title="Earnings by Platform" subtitle="See gross revenue, your model share, and activity status grouped by platform category." onBack={onBack}><Tabs items={['All Platforms', ...groups]} active={active} onChange={(value) => setActive(value as PlatformTab)} /><div className="space-y-6">{groups.filter((group) => active === 'All Platforms' || group === active).map((group) => <section key={group}><h2 className="mb-3 text-lg font-bold text-white">{group}</h2><div className="space-y-3">{visible.filter((metric) => metric.category === group).map((metric) => <PlatformCard key={metric.platform} metric={metric} />)}</div></section>)}</div></SubViewShell>;
}

function PlatformCard({ metric }: { metric: PlatformMetric }) {
  return <article className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="flex items-start justify-between gap-4"><div><h3 className="text-base font-bold text-white">{metric.platform}</h3></div><span className={'rounded-full border px-3 py-1 text-xs font-semibold ' + activityPillClass(metric.status)}>{metric.status}</span></div><div className="mt-5 grid grid-cols-2 gap-4"><div><p className="text-xs uppercase tracking-[0.12em] text-[#666666]">Gross</p><p className="mt-1 text-lg font-bold text-white">{formatCurrency(metric.gross)}</p></div><div><p className="text-xs uppercase tracking-[0.12em] text-[#666666]">Net Model Share</p><p className="mt-1 text-lg font-bold text-[#FF1493]">{formatCurrency(metric.net)}</p></div></div></article>;
}

function PayoutTracker({ creatorId, amount, method, payouts, onBack, onSettings }: { creatorId: string; amount: number; method: PayoutMethod | null; payouts: PayoutRecord[]; onBack: () => void; onSettings: () => void }) {
  const [stageStatus, setStageStatus] = useState<PayoutStatus>('Funds Processing');
  const [stagePlatform, setStagePlatform] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [configRes, entriesRes, adminPayoutsRes] = await Promise.all([
        loadPlatformConfig(),
        loadEntries(),
        loadAdminPayouts(),
      ]);
      if (cancelled || !configRes) return;
      const categories: PlatformCategoryKey[] = ['streaming', 'off_platform', 'subscription'];
      const roster = categories.flatMap((category) => platformRosterForModel(creatorId, category));
      const myEntries = entriesRes.entries.filter(
        (entry) => entry.creator_id === creatorId && roster.includes(entry.platform)
      );
      if (myEntries.length === 0) return;
      const byPlatform = new Map<string, number>();
      for (const entry of myEntries) {
        byPlatform.set(entry.platform, (byPlatform.get(entry.platform) ?? 0) + Number(entry.gross_usd));
      }
      const topPlatform = [...byPlatform.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!topPlatform) return;
      const payoutRow = adminPayoutsRes.find(
        (p) => p.creator_id === creatorId && p.platform === topPlatform
      );
      setStagePlatform(topPlatform);
      setStageStatus(payoutRow?.status ?? 'Funds Processing');
    })();
    return () => {
      cancelled = true;
    };
  }, [creatorId]);

  const canRequest = stageStatus === 'Ready for Request' && stagePlatform !== '';
  const handleRequest = async () => {
    if (!canRequest) return;
    setRequesting(true);
    const saved = await requestPayout(creatorId, stagePlatform);
    setRequesting(false);
    if (saved) {
      setStageStatus('Payout Requested');
      setRequested(true);
    }
  };

  const currentIndex = Math.max(PAYOUT_STATUSES.indexOf(stageStatus), 0);
  const stages = PAYOUT_STATUSES;
  return <SubViewShell title="Payout Tracker" subtitle="Follow your payout through four simple stages and keep your payment method close at hand." onBack={onBack}><section className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#888888]">Current payout amount</p><p className="mt-2 text-3xl font-bold text-white">{formatCurrency(amount)}</p><div className="mt-6 grid grid-cols-4 gap-2">{stages.map((stage, index) => <div key={stage} className="relative text-center"><div className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${index < currentIndex ? 'bg-emerald-400/20 text-emerald-300' : index === currentIndex ? 'bg-[#FF1493] text-black' : 'border border-white/15 bg-[#111111] text-[#666666]'}`}>{index < currentIndex ? <Check size={17} /> : index + 1}</div><p className={`mt-2 text-[10px] leading-tight sm:text-xs ${index === currentIndex ? 'font-semibold text-[#FF1493]' : 'text-[#666666]'}`}>{index + 1}. {stage}</p>{index < stages.length - 1 && <span className="absolute left-[calc(50%+20px)] right-[calc(-50%+20px)] top-4 h-px bg-white/10" />}</div>)}</div>{canRequest ? <button onClick={handleRequest} disabled={requesting} className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF1493] text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-50"><Wallet size={18} />{requesting ? 'Sending request…' : 'Request Payout'}</button> : stageStatus === 'Payout Requested' || requested ? <p className="mt-5 rounded-xl border border-[#FF1493]/30 bg-[#FF1493]/10 px-4 py-3 text-sm text-[#FF1493]">Payout requested — your agency will review and issue payment.</p> : stageStatus === 'Payment Issued' ? <p className="mt-5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">This payout has been issued. Check your issued payouts below.</p> : <p className="mt-5 rounded-xl border border-white/10 bg-[#111111] px-4 py-3 text-sm text-[#888888]">Funds are still processing — the Request Payout button unlocks once your agency marks them ready.</p>}</section><section className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]"><Banknote size={19} /></span><div><p className="text-sm font-semibold text-[#888888]">Saved payout method</p><p className="mt-1 text-base font-bold text-white">{method ? method.method : 'No payout method added yet'}</p>{method?.detail && <p className="mt-1 text-sm text-[#888888]">{method.detail}</p>}</div></div><button onClick={onSettings} className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-[#FF1493]/40 bg-[#FF1493]/10 text-sm font-semibold text-[#FF1493] hover:bg-[#FF1493]/20">Edit Payout Method in Settings &amp; Payouts <ChevronRight size={17} /></button></section><section><h2 className="mb-3 text-lg font-bold text-white">Issued payouts</h2>{payouts.length === 0 ? <EmptyState icon={WalletCards} text="No payouts issued yet" /> : <div className="space-y-3">{payouts.map((payout) => <article key={payout.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="flex items-start justify-between gap-4"><div><p className="text-base font-bold text-white">{formatCurrency(payout.amount)}</p><p className="mt-1 text-sm text-[#888888]">{payout.issuedAt} · {payout.method}</p></div><Check size={18} className="text-emerald-300" /></div>{payout.proof && <p className="mt-3 text-sm leading-relaxed text-[#888888]">{payout.proof}</p>}</article>)}</div>}</section></SubViewShell>;
}

function ActivityView({ activity, onBack }: { activity: ActivityStats; onBack: () => void }) {
  return <SubViewShell title="Stream & Activity Stats" subtitle="A simple view of the hours and activity you have logged. These figures stay at zero until activity is recorded." onBack={onBack}><section><h2 className="mb-3 text-lg font-bold text-white">Streaming Hours &amp; Shifts</h2><div className="grid gap-3 sm:grid-cols-2"><ActivityCard icon={Clock3} label="Hours Streamed" value={`${activity.streamingHours}h`} explanation="Total approved stream hours logged for your creator profile." /><ActivityCard icon={Check} label="Shifts Completed" value={String(activity.shiftsCompleted)} explanation="Completed streaming shifts recorded by the portal." /></div></section><section><h2 className="mb-3 text-lg font-bold text-white">Off-Platform &amp; Subscription Activity</h2><div className="grid gap-3 sm:grid-cols-2"><ActivityCard icon={HeartPulse} label="Off-Platform Activity" value={String(activity.offPlatformActivity)} explanation="Logged updates, calls, or content activity outside subscription pages." /><ActivityCard icon={CircleDollarSign} label="Subscription Activity" value={String(activity.subscriptionActivity)} explanation="Logged feed, PPV, or custom subscription activity." /></div></section></SubViewShell>;
}

function ActivityCard({ icon: Icon, label, value, explanation }: { icon: typeof Clock3; label: string; value: string; explanation: string }) {
  return <article className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]"><Icon size={19} /></span><p className="mt-4 text-sm text-[#888888]">{label}</p><p className="mt-1 text-2xl font-bold text-white">{value}</p><p className="mt-3 text-sm leading-relaxed text-[#666666]">{explanation}</p></article>;
}

function GoalsView({ goals, netTotal, activity, onBack, onSave }: { goals: PersonalGoal[]; netTotal: number; activity: ActivityStats; onBack: () => void; onSave: (goals: PersonalGoal[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<GoalType>(GOAL_TYPES[0]);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const currentFor = (goal: PersonalGoal) => goal.type === 'Weekly Stream Hours Goal' ? activity.streamingHours : netTotal;
  const save = () => { const numericTarget = Number(target); if (!title.trim() || !Number.isFinite(numericTarget) || numericTarget <= 0) return; const nextGoal: PersonalGoal = { id: editingId ?? newId(), type, title: title.trim(), target: numericTarget, unit: type === 'Weekly Stream Hours Goal' ? 'hours' : '$', createdAt: new Date().toISOString() }; onSave(editingId ? goals.map((goal) => goal.id === editingId ? nextGoal : goal) : [nextGoal, ...goals]); setAdding(false); setEditingId(null); setTitle(''); setTarget(''); };
  const edit = (goal: PersonalGoal) => { setEditingId(goal.id); setType(goal.type); setTitle(goal.title); setTarget(String(goal.target)); setAdding(true); };
  return <SubViewShell title="My Goals & Milestones" subtitle="Set personal targets for income, hours, or savings and check progress without pressure." onBack={onBack} action={<button onClick={() => { setEditingId(null); setTitle(''); setTarget(''); setType(GOAL_TYPES[0]); setAdding((value) => !value); }} className="flex min-h-[50px] items-center gap-2 rounded-xl bg-[#FF1493] px-4 text-sm font-bold text-black"><Plus size={17} /> Set a Goal</button>}>{adding && <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="grid gap-4 sm:grid-cols-2"><SelectField label="Goal type" value={type} options={GOAL_TYPES} onChange={(value) => setType(value as GoalType)} /><Field label="Goal title" value={title} onChange={setTitle} placeholder="A target to work toward" /></div><Field label={type === 'Weekly Stream Hours Goal' ? 'Target hours' : 'Target amount'} value={target} onChange={setTarget} placeholder={type === 'Weekly Stream Hours Goal' ? 'Example: 20' : 'Example: 500'} type="number" /><button onClick={save} disabled={!title.trim() || !target || Number(target) <= 0} className="mt-4 min-h-[50px] rounded-xl bg-[#FF1493] px-5 text-sm font-bold text-black disabled:opacity-40">{editingId ? 'Save Changes' : 'Save Goal'}</button></div>}{goals.length === 0 ? <EmptyState icon={Goal} text="No personal goals set yet" /> : <div className="space-y-3">{goals.map((goal) => { const current = currentFor(goal); const progress = Math.min(100, Math.round((current / goal.target) * 100)); return <article key={goal.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="flex items-start justify-between gap-4"><div><span className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-2 py-1 text-xs font-semibold text-[#FF1493]">{goal.type}</span><h2 className="mt-3 text-base font-bold text-white">{goal.title}</h2></div><div className="flex gap-1"><button onClick={() => edit(goal)} className="rounded-xl p-2 text-[#888888] hover:text-white" aria-label="Edit goal"><Pencil size={16} /></button><button onClick={() => onSave(goals.filter((entry) => entry.id !== goal.id))} className="rounded-xl p-2 text-[#888888] hover:text-red-300" aria-label="Delete goal"><Trash2 size={16} /></button></div></div><div className="mt-5 flex items-center justify-between text-sm"><span className="text-[#888888]">{goal.unit === '$' ? formatCurrency(current) : `${current}h`} of {goal.unit === '$' ? formatCurrency(goal.target) : `${goal.target}h`}</span><span className="font-bold text-[#FF1493]">{progress}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-[#111111]"><div className="h-full rounded-full bg-[#FF1493] transition-all" style={{ width: `${progress}%` }} /></div></article>; })}</div>}</SubViewShell>;
}

function NotesView({ notes, onBack, onSave }: { notes: StatisticsNote[]; onBack: () => void; onSave: (notes: StatisticsNote[]) => void }) {
  const [active, setActive] = useState<StatisticsNoteCategory>(NOTE_CATEGORIES[0]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const visible = notes.filter((note) => note.category === active);
  const add = () => { if (!title.trim() || !body.trim()) return; onSave([{ id: newId(), category: active, title: title.trim(), body: body.trim(), createdAt: new Date().toISOString() }, ...notes]); setTitle(''); setBody(''); setAdding(false); };
  return <SubViewShell title="Earnings Notes" subtitle="Keep questions for your manager, split reminders, and payout notes organized by category." onBack={onBack} action={<button onClick={() => setAdding((value) => !value)} className="flex min-h-[50px] items-center gap-2 rounded-xl bg-[#FF1493] px-4 text-sm font-bold text-black"><Plus size={17} /> Add Note</button>}><Tabs items={NOTE_CATEGORIES} active={active} onChange={(value) => setActive(value as StatisticsNoteCategory)} />{adding && <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><Field label="Note title" value={title} onChange={setTitle} placeholder="A question to remember" /><label className="mt-4 block text-sm font-semibold text-white">Details<textarea value={body} onChange={(event) => setBody(event.target.value)} rows={4} placeholder="Write the note here" className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-[#111111] p-3 text-base font-normal text-white outline-none placeholder:text-[#555555] focus:border-[#FF1493]" /></label><button onClick={add} disabled={!title.trim() || !body.trim()} className="mt-4 min-h-[50px] rounded-xl bg-[#FF1493] px-5 text-sm font-bold text-black disabled:opacity-40">Save Note</button></div>}{visible.length === 0 ? <EmptyState icon={FileText} text="No notes added yet" /> : <div className="space-y-3">{visible.map((note) => <article key={note.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5"><div className="flex items-start justify-between gap-4"><div><h2 className="text-base font-bold text-white">{note.title}</h2><p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-[#888888]">{note.body}</p><p className="mt-3 text-xs text-[#666666]">{new Date(note.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p></div><button onClick={() => onSave(notes.filter((entry) => entry.id !== note.id))} className="rounded-xl p-2 text-[#888888] hover:text-red-300" aria-label="Delete note"><Trash2 size={17} /></button></div></article>)}</div>}</SubViewShell>;
}

function Tabs({ items, active, onChange }: { items: string[]; active: string; onChange: (value: string) => void }) { return <div className="flex gap-2 overflow-x-auto pb-1">{items.map((item) => <button key={item} onClick={() => onChange(item)} className={`min-h-[48px] shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors ${active === item ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]' : 'border-white/10 bg-[#0A0A0A] text-[#888888] hover:text-white'}`}>{item}</button>)}</div>; }

function Field({ label, value, onChange, placeholder, type = 'text' }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: 'text' | 'number' }) { return <label className="mt-4 block text-sm font-semibold text-white">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={type === 'number' ? 0 : undefined} className="mt-2 min-h-[50px] w-full rounded-xl border border-white/10 bg-[#111111] px-3 text-base font-normal text-white outline-none placeholder:text-[#555555] focus:border-[#FF1493]" /></label>; }

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) { return <label className="text-sm font-semibold text-white">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 min-h-[50px] w-full rounded-xl border border-white/10 bg-[#111111] px-3 text-base font-normal text-white outline-none focus:border-[#FF1493]">{options.map((option) => <option key={option}>{option}</option>)}</select></label>; }

function EmptyState({ icon: Icon, text }: { icon: typeof WalletCards; text: string }) { return <div className="flex min-h-[150px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#0A0A0A] p-8 text-center"><Icon size={25} className="text-[#FF1493]" /><p className="mt-3 text-base leading-relaxed text-[#888888]">{text}</p></div>; }
