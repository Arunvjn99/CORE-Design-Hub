import { APP_NAMES, type Analytics, type UsageTotals } from '@hub/contracts';
import { BarChart3, Coins, Crown, Layers, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Avatar, Card, CardTitle, Empty, PageHeader, Spinner, cx } from '../components/ui';
import { errorText } from '../lib/api';
import { shortDate, timeAgo } from '../lib/format';
import { useAnalytics } from '../lib/queries';

/** Validated pair (dark: #8b5cf6/#0891b2 on the dark surface; light: #7c3aed/#0891b2 on white). */
const SERIES = {
  ai_studio: 'bg-[#8b5cf6] light:bg-[#7c3aed]',
  pixel: 'bg-[#0891b2]',
} as const;
const APPS = ['ai_studio', 'pixel'] as const;

const compact = (n: number) =>
  new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const usd = (n: number) =>
  new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: n < 10 ? 2 : 0,
  }).format(n);
const tokens = (t: UsageTotals) => t.inputTokens + t.outputTokens;
const UNRECORDED = 'not-recorded@core-pixel.local';
const who = (p: Analytics['people'][number]) =>
  p.user?.name ?? (p.email === UNRECORDED ? 'Not recorded (older Core Pixel runs)' : p.email);

export function AnalyticsPage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const q = useAnalytics(days);
  const a = q.data;
  return (
    <div className="fade-in">
      <PageHeader
        title="Analytics"
        subtitle={
          a?.lastSyncAt
            ? `Designs and AI use across CORE AI Studio and Core Pixel · synced ${timeAgo(a.lastSyncAt)}`
            : 'Designs and AI use across CORE AI Studio and Core Pixel'
        }
        actions={
          <div className="glass flex gap-1 !rounded-xl p-1" role="tablist" aria-label="Period">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={days === d}
                onClick={() => setDays(d)}
                className={cx(
                  'rounded-lg px-3 py-1 text-xs font-semibold',
                  days === d ? 'bg-accent/20 text-accent' : 'text-text-muted hover:text-text',
                )}
              >
                {d} days
              </button>
            ))}
          </div>
        }
      />
      {q.isPending && <Spinner />}
      {q.isError && <Alert>{errorText(q.error)}</Alert>}
      {a && a.people.length === 0 && (
        <div className="glass">
          <Empty icon={<BarChart3 className="size-5" />} title="No app activity yet">
            Numbers appear after the first sync from CORE AI Studio and Core Pixel (every 30
            minutes, or “Sync now” in Settings).
          </Empty>
        </div>
      )}
      {a && a.people.length > 0 && <Body a={a} />}
    </div>
  );
}

function Tile({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <Card>
      <div className="flex items-center gap-2 text-xs font-medium text-text-muted">
        {icon}
        {label}
      </div>
      <div className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-text-faint">{sub}</div>
    </Card>
  );
}

function Body({ a }: { a: Analytics }) {
  const empty: UsageTotals = { designs: 0, runs: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const byApp: Record<(typeof APPS)[number], UsageTotals> = {
    ai_studio: a.byApp.find((b) => b.app === 'ai_studio') ?? empty,
    pixel: a.byApp.find((b) => b.app === 'pixel') ?? empty,
  };
  const split = (f: (t: UsageTotals) => number, fmt: (n: number) => string) =>
    APPS.map((k) => `${k === 'ai_studio' ? 'Studio' : 'Pixel'} ${fmt(f(byApp[k]))}`).join(' · ');
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile
          icon={<Layers className="size-4" aria-hidden />}
          label="Designs made"
          value={compact(a.totals.designs)}
          sub={split((t) => t.designs, compact)}
        />
        <Tile
          icon={<Sparkles className="size-4" aria-hidden />}
          label="AI runs"
          value={compact(a.totals.runs)}
          sub={split((t) => t.runs, compact)}
        />
        <Tile
          icon={<Wand2 className="size-4" aria-hidden />}
          label="AI tokens"
          value={compact(tokens(a.totals))}
          sub={`${compact(a.totals.inputTokens)} in · ${compact(a.totals.outputTokens)} out`}
        />
        <Tile
          icon={<Coins className="size-4" aria-hidden />}
          label="AI cost"
          value={usd(a.totals.costUsd)}
          sub={split((t) => t.costUsd, usd)}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.3fr_1fr]">
        <DailyChart a={a} />
        <Leaders a={a} />
      </div>
      <PeopleTable a={a} />
    </div>
  );
}

function Legend() {
  return (
    <div className="flex gap-4 text-xs text-text-muted">
      {APPS.map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className={cx('size-2.5 rounded-sm', SERIES[k])} aria-hidden />
          {APP_NAMES[k]}
        </span>
      ))}
    </div>
  );
}

/** Designs per day, stacked by app; hover a day for its numbers. */
function DailyChart({ a }: { a: Analytics }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...a.daily.map((d) => d.ai_studio + d.pixel));
  const h = 180;
  const shown = hover !== null ? a.daily[hover] : undefined;
  return (
    <Card>
      <CardTitle action={<Legend />}>Designs per day</CardTitle>
      <div className="relative">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between text-[10px] text-text-faint"
          style={{ height: h }}
        >
          {[max, Math.round(max / 2), 0].map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 text-right tabular-nums">{v}</span>
              <span className="h-px flex-1 bg-white/6 light:bg-black/6" />
            </div>
          ))}
        </div>
        <div
          className="ml-8 flex items-end"
          style={{ height: h, gap: a.daily.length > 40 ? 1 : 3 }}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label={`Designs per day from ${a.from} to ${a.to}. The table below has the numbers.`}
        >
          {a.daily.map((d, i) => {
            const total = d.ai_studio + d.pixel;
            return (
              <div
                key={d.day}
                className={cx(
                  'flex h-full flex-1 flex-col justify-end rounded-t',
                  hover === i && 'bg-white/5 light:bg-black/5',
                )}
                onMouseEnter={() => setHover(i)}
              >
                {total > 0 && (
                  <div
                    className="flex flex-col gap-[2px] overflow-hidden rounded-t"
                    style={{ height: `${String((total / max) * 100)}%`, minHeight: 3 }}
                  >
                    {d.pixel > 0 && <div className={SERIES.pixel} style={{ flex: d.pixel }} />}
                    {d.ai_studio > 0 && (
                      <div className={SERIES.ai_studio} style={{ flex: d.ai_studio }} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {shown && (
          <div className="glass pointer-events-none absolute top-0 right-0 !rounded-xl px-3 py-2 text-xs shadow-lg">
            <div className="font-medium">{shortDate(shown.day)}</div>
            {APPS.map((k) => (
              <div key={k} className="flex items-center gap-2 text-text-muted">
                <span className={cx('size-2 rounded-sm', SERIES[k])} aria-hidden />
                {APP_NAMES[k]}: <span className="text-text tabular-nums">{shown[k]}</span>
              </div>
            ))}
            <div className="text-text-faint">{compact(shown.tokens)} tokens</div>
          </div>
        )}
        <div className="mt-1 ml-8 flex justify-between text-[10px] text-text-faint">
          <span>{shortDate(a.from)}</span>
          <span>{shortDate(a.to)}</span>
        </div>
      </div>
    </Card>
  );
}

function Leaders({ a }: { a: Analytics }) {
  const top = a.people.filter((p) => p.email !== UNRECORDED).slice(0, 5);
  const max = Math.max(1, ...top.map((p) => p.designs));
  return (
    <Card>
      <CardTitle icon={<Crown className="size-4 text-warning" />}>Top contributors</CardTitle>
      <ol className="space-y-3">
        {top.map((p, i) => (
          <li key={p.email} className="flex items-center gap-3">
            <span className="w-4 text-center text-xs font-semibold text-text-faint">{i + 1}</span>
            <Avatar id={p.user?.id ?? p.email} name={p.user?.name ?? p.email} size={30} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium">{who(p)}</span>
                <span className="text-xs text-text-muted tabular-nums">{p.designs} designs</span>
              </div>
              <div className="mt-1 flex h-1.5 gap-[2px] overflow-hidden rounded-full bg-white/6 light:bg-black/6">
                {APPS.map((k) =>
                  p.byApp[k]?.designs ? (
                    <div
                      key={k}
                      className={SERIES[k]}
                      style={{ width: `${String(((p.byApp[k]?.designs ?? 0) / max) * 100)}%` }}
                    />
                  ) : null,
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function PeopleTable({ a }: { a: Analytics }) {
  return (
    <Card>
      <CardTitle>Everyone</CardTitle>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-text-faint">
              <th className="px-2 py-2 font-medium">Person</th>
              <th className="px-2 py-2 text-right font-medium">AI Studio designs</th>
              <th className="px-2 py-2 text-right font-medium">Pixel designs</th>
              <th className="px-2 py-2 text-right font-medium">AI runs</th>
              <th className="px-2 py-2 text-right font-medium">Tokens</th>
              <th className="px-2 py-2 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {a.people.map((p) => (
              <tr key={p.email} className="border-t border-line">
                <td className="px-2 py-2">
                  <div className="font-medium">{who(p)}</div>
                  {!p.user && p.email !== UNRECORDED && (
                    <div className="text-[11px] text-text-faint">Not in the Hub team</div>
                  )}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {p.byApp['ai_studio']?.designs ?? 0}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {p.byApp['pixel']?.designs ?? 0}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{compact(p.runs)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{compact(tokens(p))}</td>
                <td className="px-2 py-2 text-right tabular-nums">{usd(p.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
