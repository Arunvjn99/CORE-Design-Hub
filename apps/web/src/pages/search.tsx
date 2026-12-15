import { HUB_STATE_LABEL } from '@hub/contracts';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowUpRight,
  FileText,
  Frame,
  Inbox,
  Layers,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardTitle,
  Empty,
  FigmaIcon,
  Input,
  PageHeader,
  Spinner,
} from '../components/ui';
import { errorText } from '../lib/api';
import { timeAgo } from '../lib/format';
import { askHub, useSearch } from '../lib/queries';

const KIND_ICON = { file: FileText, page: Layers, frame: Frame };

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const result = useSearch(q);
  const r = result.data;
  const total = r ? r.tickets.length + r.people.length + r.figma.length + r.apps.length : 0;

  return (
    <div className="fade-in">
      <PageHeader
        title="Search"
        subtitle="Tickets, people and every frame in the team’s Figma files. Ask a question for an AI answer."
      />
      <form
        role="search"
        className="relative mb-6"
        onSubmit={(e) => {
          e.preventDefault();
          setParams(text.trim() ? { q: text.trim() } : {}, { replace: true });
        }}
      >
        <Search
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-faint"
          aria-hidden
        />
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Try “plan details”, “#41234” or a teammate’s name"
          aria-label="Search"
          className="glass h-14 !rounded-2xl pl-12 text-base"
        />
      </form>

      {q.length < 2 && (
        <div className="glass">
          <Empty
            icon={<FigmaIcon className="size-5" />}
            title="Find the Figma file behind any ticket"
          >
            Search by screen or frame name. Results open Figma at the exact frame.
          </Empty>
        </div>
      )}
      {q.length >= 2 && <AskAi key={q} question={q} />}
      {q.length >= 2 && result.isPending && <Spinner label="Searching" />}
      {result.isError && <Alert>{errorText(result.error)}</Alert>}
      {r && total === 0 && (
        <div className="glass">
          <Empty icon={<Search className="size-5" />} title={`Nothing found for “${q}”`}>
            If Figma results are missing, an admin can run a Figma sync in Settings.
          </Empty>
        </div>
      )}

      {r && total > 0 && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
          <Card>
            <CardTitle icon={<FigmaIcon className="size-4 text-accent-3" />}>
              Figma ({r.figma.length})
            </CardTitle>
            {r.figma.length === 0 ? (
              <p className="text-sm text-text-faint">No matching files or frames.</p>
            ) : (
              <ul className="space-y-2">
                {r.figma.map((f) => {
                  const Icon = KIND_ICON[f.kind];
                  return (
                    <li key={f.url}>
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="glass group flex items-center gap-3 !rounded-xl p-3 transition hover:border-line-strong"
                      >
                        {f.thumbnailUrl ? (
                          <img
                            src={f.thumbnailUrl}
                            alt=""
                            className="size-12 rounded-lg object-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="grid size-12 place-items-center rounded-lg bg-gradient-to-br from-accent/30 to-accent-3/30">
                            <Icon className="size-5" aria-hidden />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">{f.name}</span>
                            <Badge className="capitalize">{f.kind}</Badge>
                          </span>
                          <span className="block truncate text-xs text-text-faint">{f.path}</span>
                          {f.lastModified && (
                            <span className="block text-[11px] text-text-faint">
                              Edited {timeAgo(f.lastModified)}
                            </span>
                          )}
                        </span>
                        <ArrowUpRight
                          className="size-4 text-text-faint group-hover:text-accent"
                          aria-hidden
                        />
                        <span className="sr-only">(opens Figma in a new tab)</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <div className="space-y-6">
            <Card>
              <CardTitle icon={<Inbox className="size-4 text-accent" />}>
                Tickets ({r.tickets.length})
              </CardTitle>
              {r.tickets.length === 0 ? (
                <p className="text-sm text-text-faint">No matching tickets.</p>
              ) : (
                <ul className="space-y-1">
                  {r.tickets.map((t) => (
                    <li key={t.id}>
                      <Link
                        to={`/tickets?q=${encodeURIComponent(t.adoId ? String(t.adoId) : t.title)}`}
                        className="flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-white/6"
                      >
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        <Badge>{HUB_STATE_LABEL[t.hubState]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardTitle icon={<Users className="size-4 text-accent-2" />}>
                People ({r.people.length})
              </CardTitle>
              {r.people.length === 0 ? (
                <p className="text-sm text-text-faint">No matching people.</p>
              ) : (
                <ul className="space-y-1">
                  {r.people.map((p) => (
                    <li key={p.id}>
                      <Link
                        to={`/tickets?assignee=${p.id}`}
                        className="flex items-center gap-3 rounded-lg p-2 hover:bg-white/6"
                      >
                        <Avatar id={p.id} name={p.name} size={28} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{p.name}</span>
                          <span className="block truncate text-xs text-text-faint">
                            {p.title ?? p.role}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {r.apps.length > 0 && (
              <Card>
                <CardTitle>Apps</CardTitle>
                {r.apps.map((a) => (
                  <a
                    key={a.url}
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-white/6"
                  >
                    {a.name} <ArrowUpRight className="size-3.5" aria-hidden />
                  </a>
                ))}
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** AI answer from Hub data (Groq). Runs only when asked, so plain searches stay instant and free. */
function AskAi({ question }: { question: string }) {
  const ask = useMutation({ mutationFn: () => askHub(question) });
  const looksLikeQuestion = /\?$|^(who|what|which|when|how|is|are|can|show|list)\b/i.test(question);
  return (
    <Card className="mb-6 border-accent/25">
      <div className="flex flex-wrap items-center gap-3">
        <Sparkles className="size-4 text-accent" aria-hidden />
        <span className="flex-1 text-sm text-text-muted">
          {looksLikeQuestion ? 'Want an AI answer to this question?' : `Ask AI about “${question}”`}
        </span>
        <Button
          size="sm"
          variant={looksLikeQuestion ? 'primary' : 'secondary'}
          onClick={() => ask.mutate()}
          loading={ask.isPending}
        >
          {ask.data ? 'Ask again' : 'Ask AI'}
        </Button>
      </div>
      {ask.error && (
        <p className="mt-3 text-sm text-warning" role="status">
          {errorText(ask.error)}
        </p>
      )}
      {ask.data && (
        <div className="mt-3" aria-live="polite">
          <p className="text-sm whitespace-pre-wrap">{ask.data.answer}</p>
          {ask.data.sources.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {ask.data.sources.map((src) =>
                src.kind === 'ticket' ? (
                  <Link key={src.id} to={`/tickets?q=${encodeURIComponent(src.label)}`}>
                    <Badge tone="info">{src.label}</Badge>
                  </Link>
                ) : (
                  <Badge key={src.id}>{src.label}</Badge>
                ),
              )}
            </div>
          )}
          <p className="mt-2 text-[10px] text-text-faint">
            AI answers come only from Hub data and can be wrong.
          </p>
        </div>
      )}
    </Card>
  );
}
