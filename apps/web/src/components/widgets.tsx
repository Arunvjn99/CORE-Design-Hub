import { type ReactNode, useId, useState } from 'react';
import { cx } from './ui';

/* Visual dashboard widgets: soft glass cards, gradient rings, capsule bars, a gap-separated donut and
   sparklines. Text always uses text tokens; colour only marks identity or progress. */

export type Hue = 'violet' | 'cyan' | 'orange' | 'pink' | 'green' | 'amber' | 'blue';

/** Gradient stops per hue (from → to). Mid-tones that read on both the dark and light surfaces. */
const HUES: Record<Hue, [string, string]> = {
  violet: ['#a78bfa', '#7c3aed'],
  cyan: ['#67e8f9', '#0891b2'],
  orange: ['#fdba74', '#ea580c'],
  pink: ['#f9a8d4', '#db2777'],
  green: ['#86efac', '#16a34a'],
  amber: ['#fcd34d', '#d97706'],
  blue: ['#93c5fd', '#2563eb'],
};
export const hueSolid = (h: Hue) => HUES[h][1];

/** Soft card with a faint coloured wash and wave, like a health-app tile. */
export function WidgetCard({
  hue = 'violet',
  className,
  children,
  wave = true,
}: {
  hue?: Hue;
  className?: string;
  children: ReactNode;
  wave?: boolean;
}) {
  const id = useId();
  const [a, b] = HUES[hue];
  return (
    <section
      className={cx(
        'glass relative isolate overflow-hidden !rounded-[1.75rem] p-5 transition hover:-translate-y-0.5',
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-16 -right-16 -z-10 size-48 rounded-full opacity-[0.14] blur-2xl"
        style={{ background: `radial-gradient(circle, ${a}, transparent 70%)` }}
      />
      {wave && (
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-16 w-full"
          viewBox="0 0 400 60"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`${id}w`} x1="0" x2="1">
              <stop offset="0" stopColor={a} stopOpacity="0.16" />
              <stop offset="1" stopColor={b} stopOpacity="0.06" />
            </linearGradient>
          </defs>
          <path
            d="M0 38 C 60 18, 120 52, 200 34 S 330 14, 400 32 L 400 60 L 0 60 Z"
            fill={`url(#${id}w)`}
          />
        </svg>
      )}
      {children}
    </section>
  );
}

/** Round icon bubble with a soft gradient. */
export function IconBubble({ hue, children }: { hue: Hue; children: ReactNode }) {
  const [a, b] = HUES[hue];
  return (
    <span
      className="grid size-11 shrink-0 place-items-center rounded-full text-white shadow-lg"
      style={{
        background: `linear-gradient(140deg, ${a}, ${b})`,
        boxShadow: `0 10px 24px -12px ${b}`,
      }}
      aria-hidden
    >
      {children}
    </span>
  );
}

/** Small status pill: icon + label, never colour alone. */
export function StatusPill({
  tone,
  icon,
  children,
}: {
  tone: 'good' | 'warn' | 'bad' | 'info';
  icon?: ReactNode;
  children: ReactNode;
}) {
  const cls = {
    good: 'bg-success/12 text-success ring-success/25',
    warn: 'bg-warning/12 text-warning ring-warning/25',
    bad: 'bg-danger/12 text-danger ring-danger/25',
    info: 'bg-info/12 text-info ring-info/25',
  }[tone];
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ring-1',
        cls,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/** Gradient progress ring with rounded caps; children sit in the centre. */
export function Ring({
  value,
  max = 100,
  size = 120,
  stroke = 12,
  hue = 'violet',
  label,
  children,
}: {
  value: number;
  max?: number;
  size?: number;
  stroke?: number;
  hue?: Hue;
  label: string;
  children?: ReactNode;
}) {
  const id = useId();
  const [a, b] = HUES[hue];
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={label}
        className="-rotate-90"
      >
        <defs>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={a} />
            <stop offset="1" stopColor={b} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-line"
        />
        {pct > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`url(#${id}g)`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${String(c * pct)} ${String(c)}`}
            style={{
              transition: 'stroke-dasharray 0.8s ease',
              filter: `drop-shadow(0 4px 10px ${b}55)`,
            }}
          />
        )}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** Capsule bars (one per day). The highlighted bar gets a value bubble; hover shows any bar. */
export function PillBars({
  data,
  hue = 'violet',
  highlight,
  height = 132,
  unit,
}: {
  data: { label: string; sub?: string; value: number }[];
  hue?: Hue;
  /** Index to highlight; defaults to the largest value. */
  highlight?: number;
  height?: number;
  unit: string;
}) {
  const [a, b] = HUES[hue];
  const max = Math.max(1, ...data.map((d) => d.value));
  const best =
    highlight ?? data.reduce((bi, d, i, arr) => (d.value > (arr[bi]?.value ?? 0) ? i : bi), 0);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? best;
  return (
    <div className="w-full">
      <div className="flex items-end gap-1.5 sm:gap-2" style={{ height }}>
        {data.map((d, i) => {
          const on = i === shown;
          const h = Math.max(10, (d.value / max) * (height - 34));
          return (
            <div
              key={d.label + String(i)}
              className="relative flex h-full flex-1 cursor-default flex-col items-center justify-end"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              aria-label={`${d.sub ?? d.label}: ${String(d.value)} ${unit}`}
            >
              {on && (
                <div className="absolute z-10 flex flex-col items-center" style={{ bottom: h + 6 }}>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white shadow-md"
                    style={{ background: b }}
                  >
                    {d.value} {unit}
                  </span>
                  <span className="mt-0.5 size-1.5 rounded-full" style={{ background: b }} />
                </div>
              )}
              <div
                className="w-full max-w-9 rounded-full transition-all duration-500"
                style={{
                  height: h,
                  background: on
                    ? `linear-gradient(180deg, ${a}, ${b})`
                    : `linear-gradient(180deg, ${a}55, ${b}22)`,
                  boxShadow: on ? `0 10px 22px -10px ${b}` : undefined,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-1.5 sm:gap-2">
        {data.map((d, i) => (
          <span
            key={d.label + String(i)}
            className={cx(
              'flex-1 text-center text-[11px] tabular-nums',
              i === shown ? 'font-semibold text-text' : 'text-text-faint',
            )}
          >
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Donut with a gap between segments and the total in the middle. */
export function Donut({
  data,
  size = 150,
  stroke = 18,
  center,
  label,
}: {
  data: { label: string; value: number; color: string }[];
  size?: number;
  stroke?: number;
  center: ReactNode;
  label: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = data.reduce((s, d) => s + d.value, 0);
  const gap = data.filter((d) => d.value > 0).length > 1 ? 6 : 0;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} role="img" aria-label={label} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-line"
        />
        {total > 0 &&
          data.map((d) => {
            const len = (d.value / total) * c;
            const seg = Math.max(0, len - gap);
            const el =
              seg > 0 ? (
                <circle
                  key={d.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={d.color}
                  strokeWidth={stroke}
                  strokeLinecap="round"
                  strokeDasharray={`${String(Math.max(0.1, seg - stroke * 0.6))} ${String(c)}`}
                  strokeDashoffset={-(offset + stroke * 0.3)}
                >
                  <title>{`${d.label}: ${String(d.value)}`}</title>
                </circle>
              ) : null;
            offset += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
    </div>
  );
}

/** Smooth sparkline with a soft area and an end dot. Null points are skipped. */
export function Sparkline({
  values,
  hue = 'green',
  width = 160,
  height = 56,
  label,
}: {
  values: (number | null)[];
  hue?: Hue;
  width?: number;
  height?: number;
  label: string;
}) {
  const id = useId();
  const [a, b] = HUES[hue];
  const pts = values
    .map((v, i) => (v === null ? null : { i, v }))
    .filter((p): p is { i: number; v: number } => p !== null);
  if (pts.length < 2)
    return (
      <div style={{ width, height }} className="grid place-items-center text-xs text-text-faint">
        Not enough data yet
      </div>
    );
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const x = (i: number) => 4 + (i / Math.max(1, values.length - 1)) * (width - 8);
  const y = (v: number) => height - 6 - ((v - min) / Math.max(0.0001, max - min)) * (height - 14);
  const xy = pts.map((p) => [x(p.i), y(p.v)] as const);
  let d = `M ${String(xy[0]?.[0])} ${String(xy[0]?.[1])}`;
  for (let k = 1; k < xy.length; k++) {
    const [x0, y0] = xy[k - 1] ?? [0, 0];
    const [x1, y1] = xy[k] ?? [0, 0];
    const mx = (x0 + x1) / 2;
    d += ` C ${String(mx)} ${String(y0)}, ${String(mx)} ${String(y1)}, ${String(x1)} ${String(y1)}`;
  }
  const last = xy[xy.length - 1] ?? [0, 0];
  const first = xy[0] ?? [0, 0];
  return (
    <svg width={width} height={height} role="img" aria-label={label} className="overflow-visible">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={a} stopOpacity="0.35" />
          <stop offset="1" stopColor={a} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={`${d} L ${String(last[0])} ${String(height)} L ${String(first[0])} ${String(height)} Z`}
        fill={`url(#${id}a)`}
      />
      <path d={d} fill="none" stroke={b} strokeWidth="2" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="4.5" fill="var(--color-bg)" stroke={b} strokeWidth="2" />
    </svg>
  );
}

/** Thin gradient progress bar. */
export function Progress({
  value,
  max,
  hue = 'violet',
}: {
  value: number;
  max: number;
  hue?: Hue;
}) {
  const [a, b] = HUES[hue];
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-line"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
    >
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{ width: `${String(pct)}%`, background: `linear-gradient(90deg, ${a}, ${b})` }}
      />
    </div>
  );
}

/** Overlapping initials avatars, with a +N chip. */
export function AvatarStack({ names, max = 5 }: { names: string[]; max?: number }) {
  const hues: Hue[] = ['violet', 'cyan', 'pink', 'orange', 'green', 'blue', 'amber'];
  return (
    <div className="flex -space-x-2">
      {names.slice(0, max).map((n, i) => {
        const [a, b] = HUES[hues[i % hues.length] ?? 'violet'];
        const initials = n
          .split(/\s+/)
          .map((p) => p[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase();
        return (
          <span
            key={n + String(i)}
            title={n}
            className="grid size-8 place-items-center rounded-full text-[11px] font-semibold text-white ring-2 ring-[var(--color-bg)]"
            style={{ background: `linear-gradient(140deg, ${a}, ${b})` }}
          >
            {initials}
          </span>
        );
      })}
      {names.length > max && (
        <span className="grid size-8 place-items-center rounded-full bg-line text-[11px] font-semibold text-text-muted ring-2 ring-[var(--color-bg)]">
          +{names.length - max}
        </span>
      )}
    </div>
  );
}
