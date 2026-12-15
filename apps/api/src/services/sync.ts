import { eq, sql } from 'drizzle-orm';
import type { AppDeps } from '../context';
import { audit } from '../context';
import { withOrg } from '../db/client';
import type { Tx } from '../db/client';
import { figmaItems, integrationSettings, tickets, users } from '../db/schema';
import {
  type AzureConfig,
  type AzureParent,
  type AzureWorkItem,
  fetchParents,
  fetchWorkItemIds,
  fetchWorkItems,
  hubStateFromAzure,
} from '../integrations/azure';
import { indexFigmaTeams } from '../integrations/figma';
import { decryptSecret } from '../lib/crypto';

const running = new Set<string>();

export async function azureConfigFor(
  deps: AppDeps,
  t: Tx,
  orgId: string,
): Promise<AzureConfig | null> {
  const [s] = await t
    .select()
    .from(integrationSettings)
    .where(eq(integrationSettings.orgId, orgId))
    .limit(1);
  if (!s?.azureOrgUrl || !s.azureProject || !s.azureTokenEnc || s.azureAreaPaths.length === 0)
    return null;
  return {
    orgUrl: s.azureOrgUrl,
    project: s.azureProject,
    areaPaths: s.azureAreaPaths,
    token: decryptSecret(s.azureTokenEnc, deps.config.HUB_ENCRYPTION_KEY),
  };
}

/** Inserts new work items and refreshes Azure-owned fields; the Hub's own state is kept. */
export async function upsertWorkItems(
  t: Tx,
  orgId: string,
  items: AzureWorkItem[],
  parents: AzureParent[] = [],
): Promise<number> {
  if (items.length === 0) return 0;
  const people = await t
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.active, true));
  const byEmail = new Map(people.map((p) => [p.email.toLowerCase(), p.id]));
  // Label each child with its parent's title/type: from this batch, else the fetched parents.
  const parentInfo = new Map<number, { title: string; type: string | null }>();
  for (const p of parents) parentInfo.set(p.adoId, { title: p.title, type: p.workItemType });
  for (const i of items) parentInfo.set(i.adoId, { title: i.title, type: i.workItemType });
  for (const item of items) {
    const parent = item.parentAdoId ? parentInfo.get(item.parentAdoId) : undefined;
    const azure = {
      parentAdoId: item.parentAdoId,
      parentTitle: parent?.title ?? null,
      parentType: parent?.type ?? null,
      iterationPath: item.iterationPath,
      tags: item.tags,
      boardColumn: item.boardColumn,
      severity: item.severity,
      effort: item.effort === null ? null : String(item.effort),
      commentCount: item.commentCount,
      adoCreatedAt: item.createdAt,
      activatedAt: item.activatedAt,
      closedAt: item.closedAt,
      adoChangedAt: item.changedAt,
    };
    const derived = hubStateFromAzure(item.adoState);
    const assigneeId = item.assigneeEmail ? (byEmail.get(item.assigneeEmail) ?? null) : null;
    await t
      .insert(tickets)
      .values({
        orgId,
        source: 'azure',
        adoId: item.adoId,
        title: item.title,
        description: item.description,
        workItemType: item.workItemType,
        adoState: item.adoState,
        hubState: derived,
        priority: item.priority,
        assigneeId,
        adoAssignee: item.assigneeName,
        adoAssigneeEmail: item.assigneeEmail,
        areaPath: item.areaPath,
        dueDate: item.dueDate,
        url: item.url,
        ...azure,
        startedAt: item.activatedAt,
        doneAt: derived === 'done' ? (item.closedAt ?? sql`now()`) : null,
      })
      .onConflictDoUpdate({
        target: [tickets.orgId, tickets.adoId],
        set: {
          title: item.title,
          description: item.description,
          workItemType: item.workItemType,
          adoState: item.adoState,
          priority: item.priority,
          adoAssignee: item.assigneeName,
          adoAssigneeEmail: item.assigneeEmail,
          areaPath: item.areaPath,
          dueDate: sql`coalesce(${item.dueDate}::date, ${tickets.dueDate})`,
          url: item.url,
          ...azure,
          // Assign from Azure only when the Hub has no assignee yet.
          assigneeId: sql`coalesce(${tickets.assigneeId}, ${assigneeId}::uuid)`,
          // Azure closing a ticket closes it here too; other Azure states don't override the Hub.
          hubState: derived === 'done' ? 'done' : sql`${tickets.hubState}`,
          doneAt:
            derived === 'done'
              ? sql`coalesce(${item.closedAt}::timestamptz, ${tickets.doneAt}, now())`
              : sql`${tickets.doneAt}`,
          startedAt: sql`coalesce(${tickets.startedAt}, ${item.activatedAt}::timestamptz)`,
          updatedAt: sql`now()`,
        },
      });
  }
  return items.length;
}

export async function syncAzure(
  deps: AppDeps,
  orgId: string,
  actorId: string | null,
  onlyIds?: number[],
): Promise<number> {
  const key = `azure:${orgId}`;
  if (running.has(key) && !onlyIds) throw new Error('A sync is already running.');
  running.add(key);
  try {
    const cfg = await withOrg(deps.db, orgId, (t) => azureConfigFor(deps, t, orgId));
    if (!cfg) throw new Error('Azure DevOps is not set up yet.');
    try {
      const ids = onlyIds ?? (await fetchWorkItemIds(cfg, deps.fetchFn));
      const items = await fetchWorkItems(cfg, ids, deps.fetchFn);
      const have = new Set(items.map((i) => i.adoId));
      const missing = [
        ...new Set(items.map((i) => i.parentAdoId).filter((p): p is number => !!p && !have.has(p))),
      ];
      const parents = missing.length
        ? await fetchParents(cfg, missing, deps.fetchFn).catch(() => [])
        : [];
      // A single-item (webhook) refresh only keeps items still under the design area paths.
      const kept = onlyIds
        ? items.filter((i) =>
            cfg.areaPaths.some((a) => (i.areaPath ?? '').toLowerCase().startsWith(a.toLowerCase())),
          )
        : items;
      return await withOrg(deps.db, orgId, async (t) => {
        const count = await upsertWorkItems(t, orgId, kept, parents);
        if (!onlyIds) {
          await t
            .update(integrationSettings)
            .set({
              azureLastSyncAt: sql`now()`,
              azureLastCount: count,
              azureLastError: null,
              updatedAt: sql`now()`,
            })
            .where(eq(integrationSettings.orgId, orgId));
        }
        await audit(t, { orgId, userId: actorId }, 'azure.synced', null, {
          count,
          webhook: Boolean(onlyIds),
        });
        return count;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync failed';
      await withOrg(deps.db, orgId, (t) =>
        t
          .update(integrationSettings)
          .set({ azureLastError: message.slice(0, 500) })
          .where(eq(integrationSettings.orgId, orgId)),
      );
      throw error;
    }
  } finally {
    running.delete(key);
  }
}

export async function syncFigma(
  deps: AppDeps,
  orgId: string,
  actorId: string | null,
): Promise<number> {
  const key = `figma:${orgId}`;
  if (running.has(key)) throw new Error('A Figma sync is already running.');
  running.add(key);
  try {
    const settings = await withOrg(deps.db, orgId, async (t) => {
      const [s] = await t
        .select()
        .from(integrationSettings)
        .where(eq(integrationSettings.orgId, orgId))
        .limit(1);
      return s;
    });
    if (!settings?.figmaTokenEnc || settings.figmaTeamIds.length === 0)
      throw new Error('Figma is not set up yet.');
    const token = decryptSecret(settings.figmaTokenEnc, deps.config.HUB_ENCRYPTION_KEY);
    try {
      const items = await indexFigmaTeams(token, settings.figmaTeamIds, deps.fetchFn);
      return await withOrg(deps.db, orgId, async (t) => {
        await t.delete(figmaItems).where(eq(figmaItems.orgId, orgId));
        for (let i = 0; i < items.length; i += 500) {
          await t
            .insert(figmaItems)
            .values(items.slice(i, i + 500).map((it) => ({ ...it, orgId })));
        }
        const files = items.filter((i) => i.kind === 'file').length;
        await t
          .update(integrationSettings)
          .set({
            figmaLastSyncAt: sql`now()`,
            figmaLastCount: files,
            figmaLastError: null,
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, orgId));
        await audit(t, { orgId, userId: actorId }, 'figma.synced', null, {
          files,
          items: items.length,
        });
        return files;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync failed';
      await withOrg(deps.db, orgId, (t) =>
        t
          .update(integrationSettings)
          .set({ figmaLastError: message.slice(0, 500) })
          .where(eq(integrationSettings.orgId, orgId)),
      );
      throw error;
    }
  } finally {
    running.delete(key);
  }
}
