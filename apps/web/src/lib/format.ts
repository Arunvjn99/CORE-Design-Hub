import type { HubState } from '@hub/contracts';

export const todayIso = () => {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const shortDate = (iso: string | null) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
      })
    : '—';

export const weekday = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short' });

export function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${String(Math.floor(s / 60))}m ago`;
  if (s < 86_400) return `${String(Math.floor(s / 3600))}h ago`;
  return `${String(Math.floor(s / 86_400))}d ago`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

/** Stable gradient per person, so avatars are recognisable. */
const HUES = [262, 190, 330, 150, 25, 215, 290, 170];
export function avatarStyle(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = HUES[h % HUES.length] ?? 262;
  return {
    background: `linear-gradient(135deg, hsl(${String(hue)} 80% 62%), hsl(${String((hue + 40) % 360)} 80% 52%))`,
  };
}

export const STATE_TONE: Record<
  HubState,
  'neutral' | 'info' | 'accent' | 'warning' | 'danger' | 'success'
> = {
  new: 'neutral',
  triage: 'info',
  in_progress: 'accent',
  review: 'warning',
  blocked: 'danger',
  done: 'success',
};

export const bytes = (n: number) =>
  n < 1024 * 1024 ? `${String(Math.ceil(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
