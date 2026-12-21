import type { ShowcaseSeedDefinition, StarterTemplate } from './types.js';

export const SAAS_ROI_TEMPLATE_TSX = `import React, { useMemo, useState } from 'react';
import { TrendingUp, DollarSign, Clock, Sparkles, SlidersHorizontal } from 'lucide-react';

type ScenarioKey = 'conservative' | 'base' | 'aggressive';

interface ScenarioPreset {
  label: string;
  description: string;
  seats: number;
  acvPerSeat: number;
  churnPct: number;
  implCost: number;
  efficiencyMultiplier: number;
}

const SCENARIOS: Record<ScenarioKey, ScenarioPreset> = {
  conservative: {
    label: 'Conservative',
    description: 'Cautious adoption ramp, higher churn',
    seats: 60,
    acvPerSeat: 680,
    churnPct: 14,
    implCost: 28000,
    efficiencyMultiplier: 0.85,
  },
  base: {
    label: 'Base Case',
    description: 'Expected enterprise rollout',
    seats: 120,
    acvPerSeat: 960,
    churnPct: 8,
    implCost: 24000,
    efficiencyMultiplier: 1.0,
  },
  aggressive: {
    label: 'Aggressive',
    description: 'Fast expansion & strong retention',
    seats: 240,
    acvPerSeat: 1200,
    churnPct: 5,
    implCost: 32000,
    efficiencyMultiplier: 1.2,
  },
};

const formatCurrency = (value: number): string => {
  const abs = Math.abs(value);
  const formatted =
    abs >= 1_000_000
      ? \`$\${(abs / 1_000_000).toFixed(2)}M\`
      : abs >= 1000
        ? \`$\${Math.round(abs).toLocaleString('en-US')}\`
        : \`$\${Math.round(abs)}\`;
  return value < 0 ? \`-\${formatted}\` : formatted;
};

export default function SaasRoiPaybackModeler(): React.ReactElement {
  const [scenario, setScenario] = useState<ScenarioKey>('base');
  const [seats, setSeats] = useState<number>(SCENARIOS.base.seats);
  const [acvPerSeat, setAcvPerSeat] = useState<number>(SCENARIOS.base.acvPerSeat);
  const [churnPct, setChurnPct] = useState<number>(SCENARIOS.base.churnPct);
  const [implCost, setImplCost] = useState<number>(SCENARIOS.base.implCost);

  const applyScenario = (key: ScenarioKey): void => {
    const preset = SCENARIOS[key];
    setScenario(key);
    setSeats(preset.seats);
    setAcvPerSeat(preset.acvPerSeat);
    setChurnPct(preset.churnPct);
    setImplCost(preset.implCost);
  };

  const model = useMemo(() => {
    const multiplier = SCENARIOS[scenario].efficiencyMultiplier;
    const monthlyChurnRate = 1 - Math.pow(1 - churnPct / 100, 1 / 12);
    const monthlyGrossPerSeat = (acvPerSeat / 12) * multiplier;
    const monthlyPlatformCost = seats * 14 + 450;

    const points: Array<{ month: number; cumulative: number; monthlyNet: number }> = [];
    let cumulative = -implCost;
    let activeSeats = seats;
    let paybackMonth: number | null = null;

    points.push({ month: 0, cumulative, monthlyNet: -implCost });

    for (let month = 1; month <= 36; month += 1) {
      const rampFactor = month <= 3 ? 0.55 + month * 0.15 : 1;
      const monthlyValue = activeSeats * monthlyGrossPerSeat * rampFactor;
      const monthlyNet = monthlyValue - monthlyPlatformCost;
      cumulative += monthlyNet;
      if (paybackMonth === null && cumulative >= 0) {
        paybackMonth = month;
      }
      points.push({ month, cumulative, monthlyNet });
      activeSeats = Math.max(1, activeSeats * (1 - monthlyChurnRate));
    }

    const year1Net = points[12]?.cumulative ?? 0;
    const year3Net = points[36]?.cumulative ?? 0;
    const totalCost3Yr = implCost + monthlyPlatformCost * 36;
    const roi3Yr = totalCost3Yr > 0 ? Math.round((year3Net / totalCost3Yr) * 100) : 0;

    return {
      points,
      paybackMonth,
      year1Net,
      year3Net,
      roi3Yr,
      annualRunRate: seats * acvPerSeat * multiplier,
    };
  }, [seats, acvPerSeat, churnPct, implCost, scenario]);

  const svgWidth = 640;
  const svgHeight = 220;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 30;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;

  const minVal = Math.min(...model.points.map((p) => p.cumulative), -implCost, -10000);
  const maxVal = Math.max(...model.points.map((p) => p.cumulative), 25000);
  const span = Math.max(1, maxVal - minVal);

  const toX = (month: number): number => padLeft + (month / 36) * chartW;
  const toY = (val: number): number => padTop + ((maxVal - val) / span) * chartH;

  const zeroY = toY(0);
  const linePath = model.points
    .map((p, idx) => \`\${idx === 0 ? 'M' : 'L'} \${toX(p.month).toFixed(1)} \${toY(p.cumulative).toFixed(1)}\`)
    .join(' ');
  const areaPath = \`\${linePath} L \${toX(36).toFixed(1)} \${zeroY.toFixed(1)} L \${toX(0).toFixed(1)} \${zeroY.toFixed(1)} Z\`;

  return (
    <div className="min-h-screen bg-[#faf9f7] text-stone-900 p-6 md:p-8 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500 mb-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Interactive Financial Model
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
              SaaS ROI &amp; Payback Modeler
            </h1>
            <p className="text-sm text-stone-500 mt-1">
              Stress-test seat volume, per-seat value, churn, and implementation outlay across a 36-month horizon.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1 shadow-xs" role="group" aria-label="Scenario presets">
            {(['conservative', 'base', 'aggressive'] as ScenarioKey[]).map((key) => {
              const active = scenario === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyScenario(key)}
                  className={\`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer \${
                    active
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-950 hover:bg-stone-100'
                  }\`}
                >
                  {SCENARIOS[key].label}
                </button>
              );
            })}
          </div>
        </header>

        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>Payback Period</span>
              <Clock className="w-3.5 h-3.5 text-stone-400" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums text-stone-950" data-testid="payback-metric">
              {model.paybackMonth !== null ? \`\${model.paybackMonth} mo\` : '> 36 mo'}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              {model.paybackMonth !== null ? \`Breaks even in month \${model.paybackMonth}\` : 'Adjust levers to break even'}
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>Year 1 Net Value</span>
              <DollarSign className="w-3.5 h-3.5 text-stone-400" />
            </div>
            <div className={\`mt-2 text-2xl font-semibold tabular-nums \${model.year1Net >= 0 ? 'text-emerald-700' : 'text-amber-700'}\`}>
              {formatCurrency(model.year1Net)}
            </div>
            <div className="text-xs text-stone-500 mt-1">Cumulative at month 12</div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>3-Year Net Return</span>
              <TrendingUp className="w-3.5 h-3.5 text-stone-400" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums text-stone-950" data-testid="year3-metric">
              {formatCurrency(model.year3Net)}
            </div>
            <div className="text-xs text-stone-500 mt-1">After implementation &amp; seat fees</div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>3-Year ROI</span>
              <SlidersHorizontal className="w-3.5 h-3.5 text-stone-400" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums text-stone-950">
              {model.roi3Yr}%
            </div>
            <div className="text-xs text-stone-500 mt-1">
              Run-rate: {formatCurrency(model.annualRunRate)}/yr
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-xl border border-stone-200 bg-white p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900">Assumptions</h2>
              <span className="text-xs text-stone-500">{SCENARIOS[scenario].description}</span>
            </div>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-stone-700">Licensed Seats</span>
                <span className="font-mono font-semibold text-stone-950">{seats}</span>
              </div>
              <input
                type="range"
                min={10}
                max={500}
                step={5}
                value={seats}
                onChange={(e) => setSeats(Number(e.target.value))}
                className="w-full accent-stone-900 cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-stone-700">Annual Value per Seat (ACV)</span>
                <span className="font-mono font-semibold text-stone-950">{formatCurrency(acvPerSeat)}</span>
              </div>
              <input
                type="range"
                min={180}
                max={2400}
                step={20}
                value={acvPerSeat}
                onChange={(e) => setAcvPerSeat(Number(e.target.value))}
                className="w-full accent-stone-900 cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-stone-700">Annual Logo / Seat Churn</span>
                <span className="font-mono font-semibold text-stone-950">{churnPct}%</span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                step={1}
                value={churnPct}
                onChange={(e) => setChurnPct(Number(e.target.value))}
                className="w-full accent-stone-900 cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-stone-700">Implementation Cost</span>
                <span className="font-mono font-semibold text-stone-950">{formatCurrency(implCost)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={120000}
                step={2000}
                value={implCost}
                onChange={(e) => setImplCost(Number(e.target.value))}
                className="w-full accent-stone-900 cursor-pointer"
              />
            </label>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-stone-200 bg-white p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-stone-900">36-Month Cumulative Net Value</h2>
                <p className="text-xs text-stone-500">Dashed line indicates cash break-even ($0)</p>
              </div>
              {model.paybackMonth !== null && (
                <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  Break-even: Month {model.paybackMonth}
                </span>
              )}
            </div>

            <svg viewBox={\`0 0 \${svgWidth} \${svgHeight}\`} className="w-full h-auto overflow-visible" role="img" aria-label="36-month cumulative payback curve">
              <defs>
                <linearGradient id="roiFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1c1917" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#1c1917" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padTop + t * chartH;
                const val = maxVal - t * span;
                return (
                  <g key={t}>
                    <line x1={padLeft} y1={y} x2={svgWidth - padRight} y2={y} stroke="#e7e5e4" strokeWidth={1} />
                    <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#78716c">
                      {formatCurrency(val)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padLeft}
                y1={zeroY}
                x2={svgWidth - padRight}
                y2={zeroY}
                stroke="#78716c"
                strokeWidth={1.25}
                strokeDasharray="4 4"
              />

              <path d={areaPath} fill="url(#roiFill)" />
              <path d={linePath} fill="none" stroke="#1c1917" strokeWidth={2.5} strokeLinejoin="round" />

              {model.paybackMonth !== null && (
                <g>
                  <line
                    x1={toX(model.paybackMonth)}
                    y1={padTop}
                    x2={toX(model.paybackMonth)}
                    y2={svgHeight - padBottom}
                    stroke="#047857"
                    strokeWidth={1.25}
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={toX(model.paybackMonth)}
                    cy={toY(model.points[model.paybackMonth]?.cumulative ?? 0)}
                    r={5}
                    fill="#047857"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                </g>
              )}

              {[0, 6, 12, 18, 24, 30, 36].map((m) => (
                <text key={m} x={toX(m)} y={svgHeight - 8} textAnchor="middle" fontSize={10} fill="#78716c">
                  M{m}
                </text>
              ))}
            </svg>
          </div>
        </section>
      </div>
    </div>
  );
}
`;

export const Q4_LAUNCH_BOARD_TEMPLATE_TSX = `import React, { useMemo, useState } from 'react';
import { CheckCircle2, CircleDot, AlertTriangle, Plus, Filter, Rocket } from 'lucide-react';

type Track = 'Engineering' | 'Security' | 'GTM' | 'Docs';
type ItemStatus = 'ready' | 'in_progress' | 'blocked';

interface LaunchItem {
  id: string;
  title: string;
  owner: string;
  track: Track;
  status: ItemStatus;
  due: string;
}

const INITIAL_ITEMS: LaunchItem[] = [
  { id: '1', title: 'Production bearer verification load test (2k RPS)', owner: 'Devon', track: 'Engineering', status: 'ready', due: 'Nov 12' },
  { id: '2', title: 'Sandbox iframe CSP & origin isolation audit', owner: 'Priya', track: 'Security', status: 'ready', due: 'Nov 14' },
  { id: '3', title: 'Zero-downtime SQLite backup & restore drill', owner: 'Devon', track: 'Engineering', status: 'in_progress', due: 'Nov 18' },
  { id: '4', title: 'External client invite magic-link UX sign-off', owner: 'Maya', track: 'GTM', status: 'ready', due: 'Nov 15' },
  { id: '5', title: 'Verify secret-key scoping & fail-closed 503 alerts', owner: 'Priya', track: 'Security', status: 'in_progress', due: 'Nov 19' },
  { id: '6', title: 'Publish 60-second onboarding guide & demo script', owner: 'Sam', track: 'Docs', status: 'ready', due: 'Nov 16' },
  { id: '7', title: 'Partner design-review walkthrough deck', owner: 'Maya', track: 'GTM', status: 'blocked', due: 'Nov 20' },
  { id: '8', title: 'API error catalog & troubleshooting matrix', owner: 'Sam', track: 'Docs', status: 'in_progress', due: 'Nov 21' },
];

const NEXT_STATUS: Record<ItemStatus, ItemStatus> = {
  blocked: 'in_progress',
  in_progress: 'ready',
  ready: 'blocked',
};

const STATUS_META: Record<ItemStatus, { label: string; pill: string }> = {
  ready: { label: 'Ready', pill: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  in_progress: { label: 'In Progress', pill: 'bg-amber-50 text-amber-800 border-amber-200' },
  blocked: { label: 'Blocked', pill: 'bg-rose-50 text-rose-800 border-rose-200' },
};

const TRACKS: Array<'All' | Track> = ['All', 'Engineering', 'Security', 'GTM', 'Docs'];

export default function Q4LaunchReadinessBoard(): React.ReactElement {
  const [items, setItems] = useState<LaunchItem[]>(INITIAL_ITEMS);
  const [trackFilter, setTrackFilter] = useState<'All' | Track>('All');
  const [newTitle, setNewTitle] = useState('');
  const [newTrack, setNewTrack] = useState<Track>('Engineering');

  const cycleStatus = (id: string): void => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: NEXT_STATUS[item.status] } : item,
      ),
    );
  };

  const addItem = (e: React.FormEvent): void => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setItems((prev) => [
      {
        id: String(Date.now()),
        title: trimmed,
        owner: 'Team',
        track: newTrack,
        status: 'in_progress',
        due: 'Q4',
      },
      ...prev,
    ]);
    setNewTitle('');
  };

  const stats = useMemo(() => {
    const ready = items.filter((i) => i.status === 'ready').length;
    const inProgress = items.filter((i) => i.status === 'in_progress').length;
    const blocked = items.filter((i) => i.status === 'blocked').length;
    const pct = items.length > 0 ? Math.round((ready / items.length) * 100) : 0;
    return { ready, inProgress, blocked, pct };
  }, [items]);

  const visibleItems = useMemo(
    () => (trackFilter === 'All' ? items : items.filter((i) => i.track === trackFilter)),
    [items, trackFilter],
  );

  return (
    <div className="min-h-screen bg-[#faf9f7] text-stone-900 p-6 md:p-8 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500 mb-1">
              <Rocket className="w-3.5 h-3.5" />
              Internal Release Tracker
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
              Q4 Launch Readiness Board
            </h1>
            <p className="text-sm text-stone-500 mt-1">
              Click any checklist item status pill to cycle Blocked → In Progress → Ready.
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 min-w-[230px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-stone-600">Launch Readiness</span>
              <span className="font-mono font-semibold text-stone-950">{stats.pct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full bg-stone-900 transition-all duration-300"
                style={{ width: \`\${stats.pct}%\` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-stone-500">
              <span>{stats.ready} ready</span>
              <span>{stats.inProgress} active</span>
              <span className={stats.blocked > 0 ? 'text-rose-700 font-medium' : ''}>
                {stats.blocked} blocked
              </span>
            </div>
          </div>
        </header>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Filter className="w-3.5 h-3.5 text-stone-400 mr-1" />
            {TRACKS.map((track) => (
              <button
                key={track}
                type="button"
                onClick={() => setTrackFilter(track)}
                className={\`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer \${
                  trackFilter === track
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                }\`}
              >
                {track}
              </button>
            ))}
          </div>

          <form onSubmit={addItem} className="flex items-center gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Add launch check..."
              className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 w-48"
            />
            <select
              value={newTrack}
              onChange={(e) => setNewTrack(e.target.value as Track)}
              className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-700 focus:outline-none"
            >
              <option value="Engineering">Engineering</option>
              <option value="Security">Security</option>
              <option value="GTM">GTM</option>
              <option value="Docs">Docs</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white divide-y divide-stone-100 overflow-hidden">
          {visibleItems.map((item) => {
            const meta = STATUS_META[item.status];
            return (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-stone-50/70 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => cycleStatus(item.id)}
                    className="mt-0.5 text-stone-700 hover:text-stone-950 cursor-pointer"
                    title="Cycle status"
                  >
                    {item.status === 'ready' && <CheckCircle2 className="w-4 h-4 text-emerald-700" />}
                    {item.status === 'in_progress' && <CircleDot className="w-4 h-4 text-amber-600" />}
                    {item.status === 'blocked' && <AlertTriangle className="w-4 h-4 text-rose-600" />}
                  </button>
                  <div>
                    <div className="text-sm font-medium text-stone-900">{item.title}</div>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-stone-500">
                      <span>{item.track}</span>
                      <span>·</span>
                      <span>Owner: {item.owner}</span>
                      <span>·</span>
                      <span>Due {item.due}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => cycleStatus(item.id)}
                  className={\`self-start sm:self-auto px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-opacity hover:opacity-85 \${meta.pill}\`}
                >
                  {meta.label}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
`;

export const CLIENT_PROPOSAL_TEMPLATE_TSX = `import React, { useMemo, useState } from 'react';
import { Briefcase, Calendar, Check, ShieldCheck, Layers } from 'lucide-react';

interface Deliverable {
  id: string;
  phase: string;
  name: string;
  summary: string;
  weeks: number;
  baseCost: number;
  required?: boolean;
}

const DELIVERABLES: Deliverable[] = [
  {
    id: 'discovery',
    phase: 'Phase 1',
    name: 'Architecture & Identity Discovery',
    summary: 'Threat model, SPAPS entitlement mapping, and migration blueprint.',
    weeks: 2,
    baseCost: 8500,
    required: true,
  },
  {
    id: 'auth-bff',
    phase: 'Phase 2',
    name: 'Server-Enforced BFF & Entitlements',
    summary: 'Per-request token verification, role gating, and fail-closed API guards.',
    weeks: 3,
    baseCost: 16500,
  },
  {
    id: 'interactive-ui',
    phase: 'Phase 3',
    name: 'Client Portal & Interactive Sandbox',
    summary: 'Isolated interactive artifact viewer, editor, and external invite flows.',
    weeks: 3,
    baseCost: 18000,
  },
  {
    id: 'security-audit',
    phase: 'Phase 4',
    name: 'Security Verification & E2E Hardening',
    summary: 'IDOR test matrix, CSP verification, and automated Playwright release gates.',
    weeks: 2,
    baseCost: 9500,
  },
  {
    id: 'launch-enablement',
    phase: 'Phase 5',
    name: 'Launch Runbook & Team Handover',
    summary: 'Production deployment checklist, observability hooks, and engineering workshop.',
    weeks: 1,
    baseCost: 5500,
  },
];

const formatUsd = (amount: number): string =>
  \`$\${Math.round(amount).toLocaleString('en-US')}\`;

export default function ClientProposalEstimator(): React.ReactElement {
  const [selectedIds, setSelectedIds] = useState<string[]>([
    'discovery',
    'auth-bff',
    'interactive-ui',
    'security-audit',
  ]);
  const [expedited, setExpedited] = useState<boolean>(false);
  const [includeRetainer, setIncludeRetainer] = useState<boolean>(false);

  const toggleDeliverable = (item: Deliverable): void => {
    if (item.required) return;
    setSelectedIds((prev) =>
      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
    );
  };

  const summary = useMemo(() => {
    const active = DELIVERABLES.filter((d) => selectedIds.includes(d.id));
    let cursorWeek = 0;
    const timeline = active.map((d) => {
      const duration = expedited ? Math.max(1, Math.ceil(d.weeks * 0.75)) : d.weeks;
      const start = cursorWeek;
      cursorWeek += duration;
      return { ...d, start, duration };
    });

    const subtotal = active.reduce((acc, d) => acc + d.baseCost, 0);
    const expediteFee = expedited ? Math.round(subtotal * 0.15) : 0;
    const retainerCost = includeRetainer ? 6000 : 0;
    const total = subtotal + expediteFee + retainerCost;

    return {
      timeline,
      totalWeeks: Math.max(1, cursorWeek),
      subtotal,
      expediteFee,
      retainerCost,
      total,
    };
  }, [selectedIds, expedited, includeRetainer]);

  return (
    <div className="min-h-screen bg-[#faf9f7] text-stone-900 p-6 md:p-8 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500 mb-1">
              <Briefcase className="w-3.5 h-3.5" />
              Confidential Client Proposal
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
              Platform Modernization &amp; Milestone Estimator
            </h1>
            <p className="text-sm text-stone-500 mt-1">
              Toggle deliverables below to review live milestone scheduling and total investment.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExpedited((v) => !v)}
              className={\`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer \${
                expedited
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
              }\`}
            >
              {expedited ? 'Expedited Pace (+15%)' : 'Standard Pace'}
            </button>
            <button
              type="button"
              onClick={() => setIncludeRetainer((v) => !v)}
              className={\`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer \${
                includeRetainer
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
              }\`}
            >
              {includeRetainer ? '+30-Day Support Included' : '+ Add 30-Day Support'}
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 px-1">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                Scope Deliverables
              </span>
              <span>{selectedIds.length} of {DELIVERABLES.length} selected</span>
            </div>
            {DELIVERABLES.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleDeliverable(item)}
                  className={\`w-full text-left rounded-xl border p-4 transition-all cursor-pointer \${
                    checked
                      ? 'bg-white border-stone-900 shadow-xs'
                      : 'bg-stone-50/70 border-stone-200 opacity-75 hover:opacity-100'
                  }\`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <span
                        className={\`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 \${
                          checked
                            ? 'bg-stone-900 border-stone-900 text-white'
                            : 'bg-white border-stone-300'
                        }\`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono uppercase text-stone-500">{item.phase}</span>
                          <span className="text-sm font-semibold text-stone-950">{item.name}</span>
                          {item.required && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 font-medium">
                              Core
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 mt-1">{item.summary}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold font-mono text-stone-950">
                        {formatUsd(item.baseCost)}
                      </div>
                      <div className="text-[11px] text-stone-500">{item.weeks} wk{item.weeks > 1 ? 's' : ''}</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </section>

          <aside className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-950 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-stone-500" />
                  Delivery Timeline
                </h2>
                <span className="text-xs font-mono text-stone-600">{summary.totalWeeks} weeks total</span>
              </div>
              <div className="space-y-3">
                {summary.timeline.map((bar) => {
                  const leftPct = (bar.start / summary.totalWeeks) * 100;
                  const widthPct = (bar.duration / summary.totalWeeks) * 100;
                  return (
                    <div key={bar.id} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-stone-700 font-medium truncate pr-2">{bar.name}</span>
                        <span className="text-stone-500 font-mono shrink-0">
                          W{bar.start + 1}–W{bar.start + bar.duration}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-stone-100 relative overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 rounded-full bg-stone-900 transition-all duration-300"
                          style={{ left: \`\${leftPct}%\`, width: \`\${Math.max(widthPct, 6)}%\` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-stone-900 bg-stone-950 text-white p-5 space-y-3">
              <div className="flex items-center justify-between text-xs text-stone-400">
                <span>Selected Scope</span>
                <span className="font-mono text-stone-200">{formatUsd(summary.subtotal)}</span>
              </div>
              {summary.expediteFee > 0 && (
                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>Expedited Delivery (+15%)</span>
                  <span className="font-mono text-stone-200">{formatUsd(summary.expediteFee)}</span>
                </div>
              )}
              {summary.retainerCost > 0 && (
                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>30-Day Launch Support</span>
                  <span className="font-mono text-stone-200">{formatUsd(summary.retainerCost)}</span>
                </div>
              )}
              <div className="border-t border-stone-800 pt-3 flex items-baseline justify-between">
                <span className="text-xs uppercase tracking-wider text-stone-400">Estimated Total</span>
                <span className="text-2xl font-semibold font-mono" data-testid="proposal-total">
                  {formatUsd(summary.total)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] text-stone-300 border-t border-stone-800">
                <div>
                  <div className="text-stone-500">Kickoff (40%)</div>
                  <div className="font-mono">{formatUsd(summary.total * 0.4)}</div>
                </div>
                <div>
                  <div className="text-stone-500">Midpoint (30%)</div>
                  <div className="font-mono">{formatUsd(summary.total * 0.3)}</div>
                </div>
                <div>
                  <div className="text-stone-500">Handover (30%)</div>
                  <div className="font-mono">{formatUsd(summary.total * 0.3)}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-stone-400 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Private client estimate gated by Sweet Potato (SPAPS)
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
`;

export const BLANK_TEMPLATE_TSX = `import React, { useState } from 'react';
import { Sparkles, Plus, RotateCcw } from 'lucide-react';

export default function InteractiveArtifact(): React.ReactElement {
  const [count, setCount] = useState<number>(0);

  return (
    <div className="min-h-screen bg-[#faf9f7] text-stone-900 flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xs space-y-5">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-stone-500">
          <Sparkles className="w-3.5 h-3.5" />
          TypeScript Artifact
        </div>
        <div>
          <h1 className="text-xl font-semibold text-stone-950">Hello from SPAPS Artifacts</h1>
          <p className="text-sm text-stone-500 mt-1">
            Edit this React + TypeScript component on the left to see instant live compilation inside an isolated sandbox.
          </p>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
          <span className="text-sm text-stone-600">Interactive counter</span>
          <span className="text-2xl font-mono font-semibold text-stone-950">{count}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCount((c) => c + 1)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Increment
          </button>
          <button
            type="button"
            onClick={() => setCount(0)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
`;

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'saas-roi',
    name: 'SaaS ROI & Payback Modeler',
    description: 'Interactive sliders, scenario presets, and 36-month SVG payback curve.',
    defaultTitle: 'SaaS ROI & Payback Modeler',
    defaultVisibility: 'public',
    sourceTsx: SAAS_ROI_TEMPLATE_TSX,
  },
  {
    id: 'launch-board',
    name: 'Q4 Launch Readiness Board',
    description: 'Track-filtered launch checklist with status cycling and live readiness bar.',
    defaultTitle: 'Q4 Launch Readiness Board',
    defaultVisibility: 'team',
    sourceTsx: Q4_LAUNCH_BOARD_TEMPLATE_TSX,
  },
  {
    id: 'client-proposal',
    name: 'Client Proposal & Milestone Estimator',
    description: 'Toggleable client scope builder with timeline bars and live pricing.',
    defaultTitle: 'Client Proposal & Milestone Estimator',
    defaultVisibility: 'private',
    sourceTsx: CLIENT_PROPOSAL_TEMPLATE_TSX,
  },
  {
    id: 'blank',
    name: 'Blank TypeScript Component',
    description: 'Minimal interactive React + TypeScript starter ready to customize.',
    defaultTitle: 'Untitled TypeScript Artifact',
    defaultVisibility: 'private',
    sourceTsx: BLANK_TEMPLATE_TSX,
  },
];

export const SHOWCASE_SEEDS: ShowcaseSeedDefinition[] = [
  {
    id: 'seed-saas-roi',
    slug: 'saas-roi-payback-modeler',
    ownerUserId: 'demo_author_maya',
    ownerEmail: 'maya@demo.example',
    ownerName: 'Maya Lin',
    title: 'SaaS ROI & Payback Modeler',
    visibility: 'public',
    sourceTsx: SAAS_ROI_TEMPLATE_TSX,
  },
  {
    id: 'seed-launch-board',
    slug: 'q4-launch-readiness-board',
    ownerUserId: 'demo_author_devon',
    ownerEmail: 'devon@demo.example',
    ownerName: 'Devon Brooks',
    title: 'Q4 Launch Readiness Board',
    visibility: 'team',
    sourceTsx: Q4_LAUNCH_BOARD_TEMPLATE_TSX,
  },
  {
    id: 'seed-client-proposal',
    slug: 'client-proposal-milestone-estimator',
    ownerUserId: 'demo_author_maya',
    ownerEmail: 'maya@demo.example',
    ownerName: 'Maya Lin',
    title: 'Client Proposal & Milestone Estimator',
    visibility: 'private',
    sourceTsx: CLIENT_PROPOSAL_TEMPLATE_TSX,
  },
];
