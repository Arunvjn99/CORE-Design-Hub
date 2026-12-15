import { APP_NAMES, type Integrations, type Session, type TestResult } from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  Sparkles,
  Workflow,
  XCircle,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  FigmaIcon,
  Input,
  PageHeader,
  Spinner,
  Textarea,
} from '../components/ui';
import { api, errorText } from '../lib/api';
import { timeAgo } from '../lib/format';
import { keys, useIntegrations } from '../lib/queries';

export function SettingsPage({ session }: { session: Session }) {
  const q = useIntegrations(true);
  const isAdmin = session.user.role === 'admin';
  return (
    <div className="fade-in">
      <PageHeader
        title="Settings"
        subtitle="Connect Azure DevOps and Figma. Tokens are encrypted and never shown again."
      />
      {!isAdmin && (
        <div className="mb-4">
          <Alert tone="info">
            Only an admin can change these settings. Design heads can run a sync.
          </Alert>
        </div>
      )}
      {q.isPending && <Spinner />}
      {q.isError && <Alert>{errorText(q.error)}</Alert>}
      {q.data && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <AzureCard data={q.data} isAdmin={isAdmin} />
          <div className="space-y-6">
            <FigmaCard data={q.data} isAdmin={isAdmin} />
            <AppsCard data={q.data} isAdmin={isAdmin} />
            {isAdmin && <GroqCard data={q.data} />}
            <AnalyticsCard data={q.data} isAdmin={isAdmin} />
          </div>
        </div>
      )}
    </div>
  );
}

function Status({
  configured,
  lastSyncAt,
  lastError,
  count,
  unit,
}: {
  configured: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  count: number | null;
  unit: string;
}) {
  if (!configured) return <Badge>Not connected</Badge>;
  if (lastError)
    return (
      <Badge tone="danger">
        <XCircle className="size-3" aria-hidden /> Last sync failed
      </Badge>
    );
  return (
    <Badge tone="success">
      <CheckCircle2 className="size-3" aria-hidden />
      {lastSyncAt
        ? `${String(count ?? 0)} ${unit} · ${timeAgo(lastSyncAt)}`
        : 'Connected · not synced yet'}
    </Badge>
  );
}

function Header({
  icon,
  title,
  text,
  status,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  status: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start gap-4">
      <span className="bg-brand rounded-2xl p-3 text-white shadow-lg">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{title}</h2>
          {status}
        </div>
        <p className="mt-0.5 text-sm text-text-muted">{text}</p>
      </div>
    </div>
  );
}

function ResultLine({ result }: { result: TestResult | undefined }) {
  if (!result) return null;
  return <Alert tone={result.ok ? 'success' : 'danger'}>{result.message}</Alert>;
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.integrations });
    void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: keys.session });
  };
}

function AzureCard({ data, isAdmin }: { data: Integrations; isAdmin: boolean }) {
  const a = data.azure;
  const refresh = useRefresh();
  const [orgUrl, setOrgUrl] = useState(a.orgUrl ?? '');
  const [project, setProject] = useState(a.project ?? '');
  const [areas, setAreas] = useState(a.areaPaths.join('\n'));
  const [team, setTeam] = useState('');
  const [token, setToken] = useState('');
  const [hook, setHook] = useState<{ username: string; password: string } | null>(null);
  const body = () => ({
    orgUrl: orgUrl.trim(),
    project: project.trim(),
    areaPaths: areas
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    ...(team.trim() ? { team: team.trim() } : {}),
    ...(token.trim() ? { token: token.trim() } : {}),
  });
  const save = useMutation({
    mutationFn: () => api<Integrations>('PUT', '/api/v1/integrations/azure', body()),
    onSuccess: (saved) => {
      // Show what the Hub worked out from the link (organization, project, team area paths).
      setOrgUrl(saved.azure.orgUrl ?? '');
      setProject(saved.azure.project ?? '');
      setAreas(saved.azure.areaPaths.join('\n'));
      setTeam('');
      setToken('');
      refresh();
    },
  });
  const test = useMutation({
    mutationFn: () => api<TestResult>('POST', '/api/v1/integrations/azure/test', body()),
  });
  const sync = useMutation({
    mutationFn: () => api<TestResult>('POST', '/api/v1/integrations/azure/sync'),
    onSettled: refresh,
  });
  const showHook = useMutation({
    mutationFn: () =>
      api<{ username: string; password: string }>(
        'GET',
        '/api/v1/integrations/azure/webhook-secret',
      ),
    onSuccess: setHook,
  });

  return (
    <Card>
      <Header
        icon={<Workflow className="size-5" aria-hidden />}
        title="Azure DevOps"
        text="Tickets under the design team’s area paths sync into the Hub."
        status={
          <Status
            configured={a.configured}
            lastSyncAt={a.lastSyncAt}
            lastError={a.lastError}
            count={a.lastSyncCount}
            unit="tickets"
          />
        }
      />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {a.lastError && <Alert>Last sync: {a.lastError}</Alert>}
        {(save.error ?? test.error ?? sync.error) && (
          <Alert>{errorText(save.error ?? test.error ?? sync.error)}</Alert>
        )}
        <Field
          label="Organization or board link"
          hint="Easiest: paste your team board link from the browser. The Hub reads the organization, project and team from it."
        >
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              required
              disabled={!isAdmin}
              value={orgUrl}
              onChange={(e) => setOrgUrl(e.target.value)}
              placeholder="https://dev.azure.com/…/_boards/board/t/…"
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project" hint="Optional with a board link">
            {(id, d) => (
              <Input
                id={id}
                aria-describedby={d}
                disabled={!isAdmin}
                value={project}
                onChange={(e) => setProject(e.target.value)}
                placeholder="e.g. CORE 2.0"
              />
            )}
          </Field>
          <Field label="Team" hint="Its area paths are used">
            {(id, d) => (
              <Input
                id={id}
                aria-describedby={d}
                disabled={!isAdmin}
                value={team}
                onChange={(e) => setTeam(e.target.value)}
                placeholder="e.g. UX Team"
              />
            )}
          </Field>
        </div>
        <Field
          label="Design team area paths"
          hint="Optional. One per line, e.g. CORE 2.0\\UX. Leave empty to use the team’s own area paths. Sub-areas are included."
        >
          {(id, d) => (
            <Textarea
              id={id}
              aria-describedby={d}
              disabled={!isAdmin}
              value={areas}
              onChange={(e) => setAreas(e.target.value)}
              className="min-h-20 font-mono text-xs"
            />
          )}
        </Field>
        <SecretField
          label="Personal access token"
          hint="Azure DevOps → User settings → Personal access tokens, with “Work Items (Read)”."
          saved={a.hasToken}
          value={token}
          onChange={setToken}
          disabled={!isAdmin}
          removePath="/api/v1/integrations/azure/token"
          onRemoved={refresh}
        />
        <ResultLine result={test.data} />
        <ResultLine result={sync.data} />
        <div className="flex flex-wrap gap-2 pt-1">
          {isAdmin && (
            <>
              <Button type="submit" variant="primary" loading={save.isPending}>
                Save
              </Button>
              <Button onClick={() => test.mutate()} loading={test.isPending} disabled={!orgUrl}>
                Test connection
              </Button>
            </>
          )}
          <Button onClick={() => sync.mutate()} loading={sync.isPending} disabled={!a.configured}>
            <RefreshCw className="size-4" aria-hidden /> Sync now
          </Button>
        </div>
      </form>
      {a.configured && isAdmin && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="size-4" aria-hidden /> Live updates (optional)
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            In Azure DevOps → Project settings → Service hooks, add a <b>Web Hooks</b> subscription
            for “Work item updated” and “Work item created” with this URL and basic authentication.
          </p>
          <CopyRow label="URL" value={a.webhookUrl} />
          {hook ? (
            <>
              <CopyRow label="Username" value={hook.username} />
              <CopyRow label="Password" value={hook.password} />
            </>
          ) : (
            <Button
              size="sm"
              className="mt-2"
              onClick={() => showHook.mutate()}
              loading={showHook.isPending}
            >
              Show username & password
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="w-20 text-xs text-text-faint">{label}</span>
      <code className="flex-1 truncate rounded-lg bg-black/20 px-2 py-1.5 font-mono text-xs">
        {value}
      </code>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Copy ${label}`}
        onClick={() => {
          void (navigator.clipboard as Clipboard | undefined)?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? (
          <CheckCircle2 className="size-3.5 text-success" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </Button>
    </div>
  );
}

function FigmaCard({ data, isAdmin }: { data: Integrations; isAdmin: boolean }) {
  const f = data.figma;
  const refresh = useRefresh();
  const [teams, setTeams] = useState(
    f.teamIds
      .map((v) => (v.startsWith('file:') ? `https://www.figma.com/design/${v.slice(5)}` : v))
      .join(', '),
  );
  const [token, setToken] = useState('');
  const teamIds = () =>
    teams
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const save = useMutation({
    mutationFn: () =>
      api('PUT', '/api/v1/integrations/figma', {
        teamIds: teamIds(),
        ...(token.trim() ? { token: token.trim() } : {}),
      }),
    onSuccess: () => {
      setToken('');
      refresh();
    },
  });
  const test = useMutation({
    mutationFn: () =>
      api<TestResult>('POST', '/api/v1/integrations/figma/test', {
        teamIds: teamIds(),
        ...(token.trim() ? { token: token.trim() } : {}),
      }),
  });
  const sync = useMutation({
    mutationFn: () => api<TestResult>('POST', '/api/v1/integrations/figma/sync'),
    onSettled: refresh,
  });
  return (
    <Card>
      <Header
        icon={<FigmaIcon className="size-5" aria-hidden />}
        title="Figma"
        text="Index the team’s files, pages and frames so search can find them."
        status={
          <Status
            configured={f.configured}
            lastSyncAt={f.lastSyncAt}
            lastError={f.lastError}
            count={f.fileCount}
            unit="files"
          />
        }
      />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {f.lastError && <Alert>Last sync: {f.lastError}</Alert>}
        {(save.error ?? test.error ?? sync.error) && (
          <Alert>{errorText(save.error ?? test.error ?? sync.error)}</Alert>
        )}
        <Field
          label="Teams or files"
          hint="Paste a team link (or its number), or links to Figma files. Separate several with commas or spaces. File links work even if your token has no “Projects” access."
        >
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              required
              disabled={!isAdmin}
              value={teams}
              onChange={(e) => setTeams(e.target.value)}
            />
          )}
        </Field>
        <SecretField
          label="Personal access token"
          hint="Figma → Settings → Security → Personal access tokens, with read access to File content, File metadata and Projects."
          saved={f.hasToken}
          value={token}
          onChange={setToken}
          disabled={!isAdmin}
          removePath="/api/v1/integrations/figma/token"
          onRemoved={refresh}
        />
        <ResultLine result={test.data} />
        <ResultLine result={sync.data} />
        <div className="flex flex-wrap gap-2 pt-1">
          {isAdmin && (
            <>
              <Button type="submit" variant="primary" loading={save.isPending}>
                Save
              </Button>
              <Button
                onClick={() => test.mutate()}
                loading={test.isPending}
                disabled={!f.hasToken && !token}
              >
                Test connection
              </Button>
            </>
          )}
          <Button onClick={() => sync.mutate()} loading={sync.isPending} disabled={!f.configured}>
            <RefreshCw className="size-4" aria-hidden /> Sync now
          </Button>
        </div>
      </form>
    </Card>
  );
}

function AppsCard({ data, isAdmin }: { data: Integrations; isAdmin: boolean }) {
  const refresh = useRefresh();
  const [studio, setStudio] = useState(data.apps.aiStudioUrl ?? '');
  const [pixel, setPixel] = useState(data.apps.pixelUrl ?? '');
  const save = useMutation({
    mutationFn: () =>
      api('PUT', '/api/v1/integrations/apps', {
        aiStudioUrl: studio.trim() || null,
        pixelUrl: pixel.trim() || null,
      }),
    onSuccess: refresh,
  });
  return (
    <Card>
      <Header
        icon={<Link2 className="size-5" aria-hidden />}
        title="App links"
        text="Where the launcher sends people. Each app keeps its own sign-in and data."
        status={null}
      />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && <Alert tone="success">Saved.</Alert>}
        <Field label="CORE AI Studio">
          {(id) => (
            <Input
              id={id}
              type="url"
              disabled={!isAdmin}
              value={studio}
              onChange={(e) => setStudio(e.target.value)}
              placeholder="https://…"
            />
          )}
        </Field>
        <Field label="Core Pixel">
          {(id) => (
            <Input
              id={id}
              type="url"
              disabled={!isAdmin}
              value={pixel}
              onChange={(e) => setPixel(e.target.value)}
              placeholder="https://…"
            />
          )}
        </Field>
        {isAdmin && (
          <Button type="submit" variant="primary" loading={save.isPending}>
            Save links
          </Button>
        )}
      </form>
    </Card>
  );
}

/** Groq powers AI summaries and search answers. Admin only: heads do not even see this card. */
function GroqCard({ data }: { data: Integrations }) {
  const refresh = useRefresh();
  const [apiKey, setApiKey] = useState('');
  const body = () => (apiKey.trim() ? { apiKey: apiKey.trim() } : {});
  const save = useMutation({
    mutationFn: () => api<Integrations>('PUT', '/api/v1/integrations/groq', body()),
    onSuccess: () => {
      setApiKey('');
      refresh();
    },
  });
  const removeKey = useMutation({
    mutationFn: () => api<Integrations>('PUT', '/api/v1/integrations/groq', { apiKey: null }),
    onSuccess: refresh,
  });
  const test = useMutation({
    mutationFn: () => api<TestResult>('POST', '/api/v1/integrations/groq/test', body()),
  });
  return (
    <Card>
      <Header
        icon={<Sparkles className="size-5" />}
        title="AI (Groq)"
        text="Summarises tasks and answers questions in Search. Only admins can see or change this key."
        status={
          data.groq.configured ? (
            <Badge tone="success">
              <CheckCircle2 className="size-3" aria-hidden /> Key saved
            </Badge>
          ) : (
            <Badge>Not set up</Badge>
          )
        }
      />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <SecretField
          label="Groq API key"
          hint="Create one at console.groq.com → API Keys, then paste it here."
          saved={data.groq.configured}
          value={apiKey}
          onChange={setApiKey}
          placeholder="gsk_…"
          onRemove={() => removeKey.mutateAsync()}
        />
        {data.groq.configured && (
          <p className="flex items-center gap-2 text-sm text-text-muted">
            <Sparkles className="size-4 text-accent" aria-hidden />
            {data.groq.model ? (
              <span>
                Model <b className="text-text">{data.groq.model}</b>, picked automatically from the
                models your key can use. It switches by itself if Groq retires it.
              </span>
            ) : (
              <span>The best model for your key is picked automatically on first use.</span>
            )}
          </p>
        )}
        {(save.error ?? removeKey.error) && (
          <Alert>{errorText(save.error ?? removeKey.error)}</Alert>
        )}
        <ResultLine result={test.data} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" loading={save.isPending}>
            Save
          </Button>
          <Button
            onClick={() => test.mutate()}
            loading={test.isPending}
            disabled={!apiKey.trim() && !data.groq.configured}
          >
            Test
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Usage synced from CORE AI Studio and Core Pixel (read-only database access set up on the server). */
function AnalyticsCard({ data, isAdmin }: { data: Integrations; isAdmin: boolean }) {
  const refresh = useRefresh();
  const sync = useMutation({
    mutationFn: () => api<TestResult>('POST', '/api/v1/analytics/sync'),
    onSettled: refresh,
  });
  const anyConnected = data.analytics.sources.some((s) => s.connected);
  return (
    <Card>
      <Header
        icon={<BarChart3 className="size-5" />}
        title="App analytics"
        text="Designs, AI runs and token use from CORE AI Studio and Core Pixel. Syncs every 30 minutes."
        status={
          anyConnected ? <Badge tone="success">Connected</Badge> : <Badge>Not connected</Badge>
        }
      />
      <ul className="space-y-2">
        {data.analytics.sources.map((s) => (
          <li key={s.app} className="glass flex items-center gap-3 !rounded-xl p-3 text-sm">
            <span className="flex-1 font-medium">{APP_NAMES[s.app]}</span>
            {!s.connected ? (
              <Badge>Not connected</Badge>
            ) : s.lastError ? (
              <Badge tone="danger">{s.lastError}</Badge>
            ) : (
              <Badge tone="success">
                {s.lastSyncAt
                  ? `${String(s.rows)} rows · ${timeAgo(s.lastSyncAt)}`
                  : 'Waiting for first sync'}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      <ResultLine result={sync.data} />
      {sync.error && <Alert>{errorText(sync.error)}</Alert>}
      {isAdmin && anyConnected && (
        <Button className="mt-4" onClick={() => sync.mutate()} loading={sync.isPending}>
          <RefreshCw className="size-4" aria-hidden /> Sync now
        </Button>
      )}
    </Card>
  );
}

/**
 * A saved secret shows as "saved" with Replace and Remove; Replace opens an empty, visible-on-demand box
 * for the new value (saved with the card's Save button). Secrets are never sent back to the browser.
 */
function SecretField({
  label,
  hint,
  saved,
  value,
  onChange,
  disabled = false,
  placeholder = 'Paste token',
  removePath,
  onRemoved,
  onRemove,
}: {
  label: string;
  hint: string;
  saved: boolean;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  removePath?: string;
  onRemoved?: () => void;
  onRemove?: () => Promise<unknown>;
}) {
  const [replacing, setReplacing] = useState(false);
  const [show, setShow] = useState(false);
  const remove = useMutation({
    mutationFn: () => (onRemove ? onRemove() : api('DELETE', removePath ?? '')),
    onSuccess: () => {
      setReplacing(false);
      onChange('');
      onRemoved?.();
    },
  });
  const editing = !saved || replacing || value !== '';
  return (
    <Field label={label} hint={editing ? hint : 'Saved and encrypted. It is never shown again.'}>
      {(id, d) =>
        editing ? (
          <div className="space-y-2">
            <div className="relative">
              <Input
                id={id}
                aria-describedby={d}
                type={show ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                autoFocus={replacing}
                disabled={disabled}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={saved ? 'Paste the new token' : placeholder}
                className="pr-10 font-mono"
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-text-faint hover:text-text"
                aria-label={show ? 'Hide' : 'Show'}
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {saved && (
              <div className="flex items-center gap-2 text-xs text-text-faint">
                {value
                  ? 'Press Save to replace the saved token.'
                  : 'The saved token stays until you save a new one.'}
                <button
                  type="button"
                  className="ml-auto text-text-muted hover:text-text"
                  onClick={() => {
                    onChange('');
                    setReplacing(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            id={id}
            aria-describedby={d}
            className="glass flex flex-wrap items-center gap-2 !rounded-xl p-2 pl-3"
          >
            <KeyRound className="size-4 text-success" aria-hidden />
            <span className="flex-1 text-sm">Token saved</span>
            {!disabled && (
              <>
                <Button size="sm" onClick={() => setReplacing(true)}>
                  Replace
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={remove.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove the saved ${label.toLowerCase()}? Syncing stops until a new one is saved.`,
                      )
                    )
                      remove.mutate();
                  }}
                >
                  Remove
                </Button>
              </>
            )}
            {remove.error && (
              <p className="w-full text-xs text-danger">{errorText(remove.error)}</p>
            )}
          </div>
        )
      }
    </Field>
  );
}
