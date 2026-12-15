import { History } from 'lucide-react';
import { Alert, Avatar, Empty, PageHeader, Spinner } from '../components/ui';
import { errorText } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useAudit } from '../lib/queries';

const LABEL: Record<string, string> = {
  'auth.sign_in': 'signed in',
  'auth.sign_out': 'signed out',
  'user.joined': 'joined the Hub',
  'member.updated': 'updated a member',
  'ticket.created': 'created a ticket',
  'ticket.updated': 'updated a ticket',
  'ticket.note_added': 'added a note',
  'attachment.uploaded': 'attached a file',
  'attachment.deleted': 'deleted a file',
  'leave.requested': 'requested leave',
  'leave.approved': 'approved leave',
  'leave.rejected': 'rejected leave',
  'leave.cancelled': 'cancelled leave',
  'settings.azure_saved': 'saved Azure settings',
  'settings.figma_saved': 'saved Figma settings',
  'settings.apps_saved': 'saved app links',
  'settings.webhook_secret_viewed': 'viewed the webhook password',
  'azure.synced': 'synced Azure DevOps',
  'figma.synced': 'synced Figma',
};

export function AuditPage() {
  const q = useAudit();
  return (
    <div className="fade-in">
      <PageHeader title="Audit log" subtitle="Every change in the Hub, newest first (last 200)" />
      {q.isPending && <Spinner />}
      {q.isError && <Alert>{errorText(q.error)}</Alert>}
      {q.data?.length === 0 && (
        <div className="glass">
          <Empty icon={<History className="size-5" />} title="No activity yet" />
        </div>
      )}
      {q.data && q.data.length > 0 && (
        <ol className="glass divide-y divide-line !rounded-2xl">
          {q.data.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              {e.actor ? (
                <Avatar id={e.actor.id} name={e.actor.name} size={28} />
              ) : (
                <span className="grid size-7 place-items-center rounded-full bg-white/8 text-[10px]">
                  SYS
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="font-medium">{e.actor?.name ?? 'System'}</span>{' '}
                <span className="text-text-muted">{LABEL[e.action] ?? e.action}</span>
                {typeof e.details['count'] === 'number' && (
                  <span className="text-text-faint"> · {String(e.details['count'])} items</span>
                )}
              </span>
              <time
                dateTime={e.createdAt}
                className="text-xs text-text-faint"
                title={new Date(e.createdAt).toLocaleString()}
              >
                {timeAgo(e.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
