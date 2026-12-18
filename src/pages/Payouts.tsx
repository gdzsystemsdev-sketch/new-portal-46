import { useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, BadgeCheck, FileDown, Loader as Loader2, PencilLine, Plus, Wallet, X } from 'lucide-react';
import { supabase, type Creator } from '@/lib/supabase';
import {
  loadEntries,
  loadPlatformConfig,
  type EntrySource,
  type PlatformConfig,
} from '@/lib/statistics';
import {
  PAYOUT_STATUSES,
  STATUS_DOT_CLASS,
  STATUS_PILL_CLASS,
  WITHDRAWAL_PILL_CLASS,
  buildLedger,
  loadPaymentConfigs,
  loadPayouts,
  scopedPlatformCatalog,
  upsertPayout,
  upsertPaymentConfig,
  withdrawalLabel,
  type LedgerRow,
  type Payout,
  type PayoutStatus,
  type PaymentConfig,
} from '@/lib/payouts';
import IssuePaymentModal from '@/components/payouts/IssuePaymentModal';
import PaymentConfigModal from '@/components/payouts/PaymentConfigModal';
import { writeKV } from '@/lib/snapshotStore';

const CATEGORY_LABEL: Record<EntrySource, string> = {
  streaming: 'Streaming App',
  off_platform: 'Off-Platform App',
  subscription: 'Subscription App',
};

const CATEGORY_TITLE: Record<EntrySource, string> = {
  streaming: 'All Streaming',
  off_platform: 'All Off-Platform',
  subscription: 'All Subscriptions',
};

function fmtUsd(value: number): string {
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface IssueTarget {
  row: LedgerRow;
  creator: Creator;
}

export default function Payouts() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [entries, setEntries] = useState<Parameters<typeof buildLedger>[0]['entries']>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [configs, setConfigs] = useState<PaymentConfig[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [modelKey, setModelKey] = useState('all');
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [platformScope, setPlatformScope] = useState<'all' | 'selected'>('all');
  const [tab, setTab] = useState<'active' | 'archived'>('active');

  const [issueTarget, setIssueTarget] = useState<IssueTarget | null>(null);
  const [editConfigTarget, setEditConfigTarget] = useState<Creator | null>(null);
  const [proofView, setProofView] = useState<LedgerRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [creatorsRes, entriesRes, payoutsRes, configsRes, configRes] = await Promise.all([
        supabase.from('creators').select('*').order('created_at', { ascending: true }),
        loadEntries(),
        loadPayouts(),
        loadPaymentConfigs(),
        loadPlatformConfig(),
      ]);
      if (cancelled) return;
      setCreators(creatorsRes.data ?? []);
      setEntries(entriesRes.entries);
      setLoadError(entriesRes.error);
      setPayouts(payoutsRes);
      setConfigs(configsRes);
      setPlatformConfig(configRes);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const catalog = useMemo(
    () => (platformConfig ? scopedPlatformCatalog(platformConfig, creators, entries, modelKey) : []),
    [platformConfig, creators, entries, modelKey]
  );

  const togglePlatform = (platform: string) =>
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );

  const selectCategory = (category: EntrySource) => {
    const group = catalog.filter((p) => p.category === category).map((p) => p.platform);
    const allSelected = group.every((p) => selectedPlatforms.includes(p));
    setSelectedPlatforms((prev) =>
      allSelected
        ? prev.filter((p) => !group.includes(p))
        : Array.from(new Set([...prev, ...group]))
    );
  };

  const activeRows = useMemo(() => {
    if (!platformConfig) return [];
    return buildLedger({ creators, entries, payouts: payouts.filter((p) => !p.archived), modelKey, platforms: selectedPlatforms, config: platformConfig });
  }, [creators, entries, payouts, modelKey, selectedPlatforms, platformConfig]);

  const archivedRows = useMemo(() => {
    if (!platformConfig) return [];
    return buildLedger({ creators, entries, payouts: payouts.filter((p) => p.archived), modelKey, platforms: selectedPlatforms, config: platformConfig });
  }, [creators, entries, payouts, modelKey, selectedPlatforms, platformConfig]);

  /* Totals always count every payout, archived or not. */
  const ledgerRows = useMemo(() => {
    if (!platformConfig) return [];
    return buildLedger({ creators, entries, payouts, modelKey, platforms: selectedPlatforms, config: platformConfig });
  }, [creators, entries, payouts, modelKey, selectedPlatforms, platformConfig]);

  const totals = useMemo(() => {
    const gross = ledgerRows.reduce((sum, row) => sum + row.gross, 0);
    const net = ledgerRows.reduce((sum, row) => sum + row.net, 0);
    const issuedRows = ledgerRows.filter((row) => row.status === 'Payment Issued');
    const issued = issuedRows.reduce((sum, row) => sum + row.net, 0);
    return { gross, agency: gross - net, net, issued, remaining: net - issued };
  }, [ledgerRows]);

  const creatorForHandle = (row: LedgerRow): Creator | null => {
    if (modelKey !== 'all') return creators.find((c) => c.id === modelKey) ?? null;
    const match = creators.find(
      (c) => entries.some((e) => e.creator_id === c.id && e.platform === row.platform)
    );
    return match ?? null;
  };

  const savePayout = async (
    row: LedgerRow,
    creatorId: string,
    patch: { status?: PayoutStatus; withdrawn?: boolean; archived?: boolean; proof_type?: string; proof_ref?: string; proof_note?: string; paid_at?: string | null }
  ) => {
    const saved = await upsertPayout({
      creator_id: creatorId,
      platform: row.platform,
      amount_usd: row.net,
      ...patch,
    });
    if (saved) {
      setPayouts((prev) => {
        const without = prev.filter((p) => !(p.creator_id === creatorId && p.platform === row.platform));
        return [saved, ...without];
      });
    }
    return saved;
  };

  /* Stage 1 → 2 is admin-owned; stage 2 → 3 belongs to the model; stage 3 → 4
     happens through the Issue Payment modal. */
  const handleMarkReady = async (row: LedgerRow, creator: Creator) => {
    await savePayout(row, creator.id, { status: 'Ready for Request' });
  };

  const handleArchive = async (row: LedgerRow, creator: Creator) => {
    await savePayout(row, creator.id, { archived: !row.archived });
  };

  const handleSaveConfig = async (input: {
    creator_id: string;
    method: PaymentConfig['method'];
    account_details: string;
    verified: boolean;
    routing_streaming: string;
    routing_off_platform: string;
    routing_subscription: string;
  }) => {
    /* Mirror into the model-side payout settings so the portal's saved
       payout method updates immediately. */
    writeKV(`minicookies_settings_${input.creator_id}_payout_method`, {
      method: input.method,
      detail: input.account_details.trim(),
    });
    const saved = await upsertPaymentConfig(input);
    if (!saved) return false;
    setConfigs((prev) => {
      const without = prev.filter((c) => c.creator_id !== input.creator_id);
      return [saved, ...without];
    });
    return true;
  };

  if (loading || !platformConfig) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={20} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  const selectedCreator = modelKey === 'all' ? null : creators.find((c) => c.id === modelKey) ?? null;
  const visibleRows = tab === 'active' ? activeRows : archivedRows;
  const visibleBreakdown =
    platformScope === 'selected'
      ? visibleRows.filter((row) => selectedPlatforms.includes(row.platform))
      : visibleRows;

  const kpis = [
    { label: 'TOTAL GROSS', value: fmtUsd(totals.gross) },
    { label: 'AGENCY SHARE', value: fmtUsd(totals.agency) },
    { label: 'NET MODEL PAYOUT', value: fmtUsd(totals.net) },
    {
      label: 'ISSUED vs. REMAINING',
      value: fmtUsd(totals.issued) + ' / ' + fmtUsd(totals.remaining),
    },
  ];

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-white">Payouts</h1>
        <p className="mt-2 text-sm text-[#888888]">Track creator payouts and payment runs.</p>
      </div>

      <div className="mb-6 flex gap-2">
        {(
          [
            { key: 'active' as const, label: 'Active' },
            { key: 'archived' as const, label: 'Archived' },
          ]
        ).map((option) => (
          <button
            key={option.key}
            onClick={() => setTab(option.key)}
            className={
              'rounded-full border px-5 py-2 text-xs transition-colors ' +
              (tab === option.key
                ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
            }
          >
            {option.label}
            {option.key === 'archived' && archivedRows.length > 0 && (
              <span className="ml-1.5 text-[10px] opacity-70">{archivedRows.length}</span>
            )}
          </button>
        ))}
      </div>

      {loadError && (
        <div className="mb-6 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          Could not load payout data. Please refresh the page.
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-[#888888]">Model</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => setModelKey('all')}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (modelKey === 'all'
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              All Models (Total)
            </button>
            {creators.map((creator) => (
              <button
                key={creator.id}
                onClick={() => setModelKey(creator.id)}
                className={
                  'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                  (modelKey === creator.id
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                {creator.display_name}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6">
          <h3 className="text-xs font-medium uppercase tracking-wide text-[#888888]">App Platforms</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => setSelectedPlatforms([])}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (selectedPlatforms.length === 0
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              All Platforms
            </button>
            {(['streaming', 'off_platform', 'subscription'] as EntrySource[]).map((category) => {
              const group = catalog.filter((p) => p.category === category).map((p) => p.platform);
              const allSelected = group.length > 0 && group.every((p) => selectedPlatforms.includes(p));
              return (
                <button
                  key={category}
                  onClick={() => selectCategory(category)}
                  className={
                    'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                    (allSelected
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  {CATEGORY_TITLE[category]}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {catalog.map(({ platform, category }) => {
              const active = selectedPlatforms.includes(platform);
              return (
                <button
                  key={category + platform}
                  onClick={() => togglePlatform(platform)}
                  className={
                    'rounded-full border px-3 py-1.5 text-xs transition-colors ' +
                    (active
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  <span className={'mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ' + (
                    category === 'streaming'
                      ? 'bg-[#FF1493]'
                      : category === 'off_platform'
                        ? 'bg-sky-400'
                        : 'bg-emerald-400'
                  )} />
                  {platform}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
            <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
            <p className="mt-3 text-2xl font-semibold text-white">{kpi.value}</p>
            {kpi.label === 'ISSUED vs. REMAINING' && (
              <p className="mt-2 text-xs text-[#666666]">
                {selectedCreator ? selectedCreator.display_name : 'All Models'} · net model payouts
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-white">PER-PLATFORM BREAKDOWN</h2>
          <div className="flex items-center gap-2">
            {(
              [
                { key: 'all' as const, label: 'All Platforms' },
                { key: 'selected' as const, label: 'Only Selected Platforms' },
              ]
            ).map((option) => (
              <button
                key={option.key}
                onClick={() => setPlatformScope(option.key)}
                className={
                  'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                  (platformScope === option.key
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {visibleBreakdown.length === 0 ? (
          <div className="mt-4 flex min-h-[140px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
            <p className="text-sm text-[#666666]">
              {platformScope === 'selected'
                ? 'Select at least one platform in the filter bar'
                : 'No payout activity recorded yet'}
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBreakdown.map((row) => {
              const active = selectedPlatforms.includes(row.platform);
              const creator = creatorForHandle(row);
              return (
                <div
                  key={row.platform}
                  onClick={() => togglePlatform(row.platform)}
                  className={
                    'cursor-pointer rounded-2xl border p-5 transition-colors ' +
                    (active
                      ? 'border-[#FF1493]/60 bg-[#0A0A0A]'
                      : 'border-white/10 bg-[#0A0A0A] hover:border-white/25')
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">{row.platform}</p>
                      <p className="mt-0.5 text-xs text-[#888888]">{CATEGORY_LABEL[row.category]}</p>
                    </div>
                    <span
                      className={
                        'inline-block rounded-full border px-3 py-1 text-[10px] ' + STATUS_PILL_CLASS[row.status]
                      }
                    >
                      {row.status}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-[#888888]">
                    <span>
                      Gross <span className="text-white">{fmtUsd(row.gross)}</span>
                    </span>
                    <span>
                      Net Payout <span className="text-[#FF1493]">{fmtUsd(row.net)}</span>
                    </span>
                  </div>

                  <div className="mt-4 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {creator && row.status === 'Funds Processing' && (
                      <button
                        onClick={() => handleMarkReady(row, creator)}
                        className="flex items-center gap-1.5 rounded-lg border border-[#FF1493]/50 bg-[#FF1493]/10 px-3 py-1.5 text-xs text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
                      >
                        Mark Ready for Request
                      </button>
                    )}
                    {row.status === 'Ready for Request' && (
                      <span className="text-xs text-[#666666]">Waiting for the model to request payout</span>
                    )}
                    {row.status === 'Payout Requested' && creator && (
                      <button
                        onClick={() => setIssueTarget({ row, creator })}
                        className="flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                      >
                        <Wallet size={12} />
                        Issue Payment
                      </button>
                    )}
                    {row.status === 'Payment Issued' && creator && (
                      <button
                        onClick={() => handleArchive(row, creator)}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                      >
                        {row.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                        {row.archived ? 'Unarchive' : 'Archive'}
                      </button>
                    )}
                    {row.proofRef && (
                      <button
                        onClick={() => setProofView(row)}
                        className="flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-xs text-emerald-300 transition-colors hover:border-emerald-400/60"
                      >
                        <FileDown size={12} />
                        View Proof
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">
            {tab === 'active' ? 'MANUAL PAYOUT CONTROL LEDGER' : 'ARCHIVED PAYOUT LEDGER'}
          </h2>
          <p className="mt-1 text-xs text-[#888888]">
            {selectedCreator ? selectedCreator.display_name : 'All Models'} ·{' '}
            {selectedPlatforms.length === 0 ? 'All Platforms' : selectedPlatforms.length + ' platform(s) selected'}
          </p>
        </div>

        {visibleRows.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              {tab === 'active' ? 'No payout line items recorded yet' : 'No archived payouts yet'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Creator</th>
                  <th className="px-4 py-3 font-medium">Platform</th>
                  <th className="px-4 py-3 font-medium">Payout Amount</th>
                  <th className="px-4 py-3 font-medium">Withdrawal</th>
                  <th className="px-4 py-3 font-medium">Status Workflow</th>
                  <th className="px-6 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const creator = creatorForHandle(row);
                  return (
                    <tr key={row.platform + (creator?.id ?? '')} className="border-b border-white/5 last:border-0 hover:bg-white/[0.03]">
                      <td className="px-6 py-4">
                        {creator ? (
                          <>
                            <span className="text-white">{creator.display_name}</span>
                            <span className="ml-2 text-xs text-[#888888]">{creator.handle}</span>
                          </>
                        ) : (
                          <span className="text-[#888888]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-white">{row.platform}</span>
                        <span className="ml-2 text-xs text-[#888888]">{CATEGORY_LABEL[row.category]}</span>
                      </td>
                      <td className="px-4 py-4 font-medium text-[#FF1493]">{fmtUsd(row.net)}</td>
                      <td className="px-4 py-4">
                        {creator ? (
                          <span
                            className={
                              'rounded-full border px-3 py-1 text-xs ' +
                              WITHDRAWAL_PILL_CLASS[withdrawalLabel(row)]
                            }
                          >
                            {withdrawalLabel(row)}
                          </span>
                        ) : (
                          <span className="text-xs text-[#666666]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-1.5">
                          {PAYOUT_STATUSES.map((status, index) => {
                            const currentIndex = PAYOUT_STATUSES.indexOf(row.status);
                            const done = index < currentIndex;
                            const activeStatus = index === currentIndex;
                            return (
                              <span key={status} className="flex items-center gap-1.5">
                                <span
                                  className={
                                    'flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ' +
                                    (activeStatus
                                      ? STATUS_PILL_CLASS[status]
                                      : done
                                        ? 'border-emerald-400/20 bg-emerald-400/5 text-emerald-300/70'
                                        : 'border-white/10 bg-black/40 text-[#555555]')
                                  }
                                >
                                  <span
                                    className={
                                      'h-1 w-1 rounded-full ' +
                                      (activeStatus
                                        ? STATUS_DOT_CLASS[status]
                                        : done
                                          ? 'bg-emerald-400/70'
                                          : 'bg-[#555555]')
                                    }
                                  />
                                  <span className="hidden xl:inline">{status}</span>
                                </span>
                                {index < PAYOUT_STATUSES.length - 1 && (
                                  <span className="h-px w-2 bg-white/10" />
                                )}
                              </span>
                            );
                          })}
                        </div>
                        {row.proofRef && (
                          <p className="mt-1.5 flex items-center gap-1 text-[10px] text-emerald-300">
                            <BadgeCheck size={11} />
                            Proof saved: {row.proofType} — {row.proofRef}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {creator && row.status === 'Funds Processing' ? (
                          <button
                            onClick={() => handleMarkReady(row, creator)}
                            className="flex items-center justify-end gap-1.5 rounded-lg border border-[#FF1493]/50 bg-[#FF1493]/10 px-3 py-1.5 text-xs text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
                          >
                            Mark Ready for Request
                          </button>
                        ) : creator && row.status === 'Ready for Request' ? (
                          <span className="text-xs text-[#666666]">Awaiting model request</span>
                        ) : creator && row.status === 'Payout Requested' ? (
                          <button
                            onClick={() => setIssueTarget({ row, creator })}
                            className="flex items-center justify-end gap-1.5 rounded-lg bg-[#FF1493] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                          >
                            <Wallet size={12} />
                            Issue Payment
                          </button>
                        ) : creator && row.status === 'Payment Issued' ? (
                          <button
                            onClick={() => handleArchive(row, creator)}
                            className="flex items-center justify-end gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                          >
                            {row.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                            {row.archived ? 'Unarchive' : 'Archive'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#666666]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight text-white">PAYMENT CONFIGURATION &amp; ROUTING</h2>
          <span className="text-xs text-[#888888]">{creators.length} creator{creators.length === 1 ? '' : 's'} on roster</span>
        </div>

        {creators.length === 0 ? (
          <div className="flex min-h-[140px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
            <p className="text-sm text-[#666666]">Add creators on the Dashboard to configure payouts</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {creators.map((creator) => {
              const config = configs.find((c) => c.creator_id === creator.id) ?? null;
              return (
                <div key={creator.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FF1493]/15 text-base font-semibold text-[#FF1493]">
                        {creator.display_name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">{creator.display_name}</p>
                        <p className="text-xs text-[#888888]">{creator.handle}</p>
                      </div>
                    </div>
                    {config?.verified && (
                      <span className="flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[10px] text-emerald-300">
                        <BadgeCheck size={11} />
                        Verified
                      </span>
                    )}
                  </div>

                  {config ? (
                    <div className="mt-4 space-y-2 text-xs">
                      <p className="flex justify-between">
                        <span className="text-[#888888]">Method</span>
                        <span className="text-white">{config.method}</span>
                      </p>
                      <p className="flex justify-between gap-3">
                        <span className="shrink-0 text-[#888888]">Details</span>
                        <span className="truncate text-white">{config.account_details}</span>
                      </p>
                      <div className="pt-2">
                        <p className="text-[#888888]">Routing rules</p>
                        <ul className="mt-1.5 space-y-1">
                          {(
                            [
                              { label: 'Streaming', value: config.routing_streaming },
                              { label: 'Off-Platform', value: config.routing_off_platform },
                              { label: 'Subscription', value: config.routing_subscription },
                            ] as const
                          ).map((rule) => (
                            <li key={rule.label} className="flex justify-between gap-3">
                              <span className="text-[#666666]">{rule.label}</span>
                              <span className="truncate text-[#888888]">{rule.value || 'Not set'}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 flex min-h-[80px] items-center justify-center rounded-xl border border-white/5 bg-[#111111]">
                      <p className="text-xs text-[#666666]">No payment details saved yet</p>
                    </div>
                  )}

                  <button
                    onClick={() => setEditConfigTarget(creator)}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                  >
                    {config ? <PencilLine size={12} /> : <Plus size={12} />}
                    {config ? 'Edit Payment Details' : 'Add Payment Details'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {issueTarget && (
        <IssuePaymentModal
          open
          creatorName={issueTarget.creator.display_name}
          platform={issueTarget.row.platform}
          amount={issueTarget.row.net}
          onClose={() => setIssueTarget(null)}
          onConfirm={async (proof) => {
            const saved = await savePayout(issueTarget.row, issueTarget.creator.id, {
              status: 'Payment Issued',
              proof_type: proof.type,
              proof_ref: proof.ref,
              proof_note: proof.note,
              paid_at: new Date().toISOString(),
            });
            return saved !== null;
          }}
        />
      )}

      {editConfigTarget && (
        <PaymentConfigModal
          open
          creatorId={editConfigTarget.id}
          creatorName={editConfigTarget.display_name}
          existing={configs.find((c) => c.creator_id === editConfigTarget.id) ?? null}
          onClose={() => setEditConfigTarget(null)}
          onSave={handleSaveConfig}
        />
      )}

      {proofView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setProofView(null)} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Payment proof"
            className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-white">Payment Proof</h3>
                <p className="mt-1 text-xs text-[#888888]">{proofView.platform}</p>
              </div>
              <button
                onClick={() => setProofView(null)}
                aria-label="Close"
                className="rounded-lg p-2 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <div className="mt-5 space-y-2 rounded-xl border border-white/10 bg-[#111111] p-4 text-sm">
              <p className="flex justify-between gap-3">
                <span className="text-[#888888]">Type</span>
                <span className="text-white">{proofView.proofType}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="shrink-0 text-[#888888]">Reference</span>
                <span className="break-all text-right text-white">{proofView.proofRef}</span>
              </p>
              {proofView.proofNote && (
                <p className="flex justify-between gap-3">
                  <span className="shrink-0 text-[#888888]">Note</span>
                  <span className="text-right text-white">{proofView.proofNote}</span>
                </p>
              )}
              <p className="flex justify-between gap-3 border-t border-white/5 pt-2">
                <span className="text-[#888888]">Amount</span>
                <span className="text-[#FF1493]">{fmtUsd(proofView.net)}</span>
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
