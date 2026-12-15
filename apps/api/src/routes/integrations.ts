import {
  appLinksSchema,
  azureSettingsInputSchema,
  groqSettingsInputSchema,
  type AzureSettingsInput,
  parseAzureLink,
  figmaSettingsInputSchema,
  parseFigmaSource,
  type Integrations,
  type TestResult,
} from '@hub/contracts';
import { count, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireRole, tx } from '../context';
import { figmaItems, integrationSettings } from '../db/schema';
import { AzureError, fetchTeamAreaPaths, testAzure } from '../integrations/azure';
import { GroqError, detectGroqModel, groqChat } from '../integrations/groq';
import { sourceUrls } from '../services/analytics';
import { FigmaError, testFigma } from '../integrations/figma';
import { decryptSecret, encryptSecret, randomToken } from '../lib/crypto';
import { badRequest } from '../lib/errors';
import { syncAzure, syncFigma } from '../services/sync';

/**
 * Accepts what people actually paste: the organization link or a board / backlog link in any field.
 * Links are read for organization, project and team; plain lines are area paths.
 */
export function normalizeAzureInput(input: AzureSettingsInput): {
  orgUrl: string;
  project: string;
  team: string | null;
  areaPaths: string[];
} {
  const org = parseAzureLink(input.orgUrl);
  if (!org)
    throw badRequest('Paste your Azure DevOps link, e.g. https://dev.azure.com/<organization>');
  const links = [org, parseAzureLink(input.project), ...input.areaPaths.map(parseAzureLink)];
  const linkProject = links.find((l) => l?.project)?.project ?? null;
  const linkTeam = links.find((l) => l?.team)?.team ?? null;
  const typedProject = parseAzureLink(input.project) ? '' : input.project;
  const project = linkProject ?? typedProject;
  if (!project)
    throw badRequest('Add the project name (for example CORE 2.0), or paste a board link.');
  const areaPaths = input.areaPaths.filter((a) => !parseAzureLink(a) && !/^https?:/i.test(a));
  const team = input.team?.trim() || linkTeam;
  if (areaPaths.length === 0 && !team)
    throw badRequest('Add an area path, or paste your team’s board link so the Hub can find them.');
  return { orgUrl: org.orgUrl, project, team, areaPaths };
}

export function integrationRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const key = deps.config.HUB_ENCRYPTION_KEY;
  const savedToken = (orgId: string, auth: Parameters<typeof tx>[1]) =>
    tx(deps, auth, async (t) => {
      const [s] = await t
        .select()
        .from(integrationSettings)
        .where(eq(integrationSettings.orgId, orgId))
        .limit(1);
      return s?.azureTokenEnc ? decryptSecret(s.azureTokenEnc, key) : null;
    });

  const view = async (
    orgId: string,
    t: Parameters<Parameters<typeof tx>[2]>[0],
  ): Promise<Integrations> => {
    await t.insert(integrationSettings).values({ orgId }).onConflictDoNothing();
    const [s] = await t
      .select()
      .from(integrationSettings)
      .where(eq(integrationSettings.orgId, orgId))
      .limit(1);
    const [files] = await t
      .select({ n: count() })
      .from(figmaItems)
      .where(eq(figmaItems.kind, 'file'));
    if (!s) throw new Error('Settings row missing');
    return {
      azure: {
        configured: Boolean(
          s.azureOrgUrl && s.azureProject && s.azureTokenEnc && s.azureAreaPaths.length,
        ),
        orgUrl: s.azureOrgUrl,
        project: s.azureProject,
        areaPaths: s.azureAreaPaths,
        hasToken: Boolean(s.azureTokenEnc),
        webhookUrl: `${deps.config.APP_ORIGIN.replace(/\/+$/, '')}/api/v1/hooks/azure/${orgId}`,
        webhookSecretSet: Boolean(s.azureWebhookSecretEnc),
        lastSyncAt: s.azureLastSyncAt,
        lastSyncCount: s.azureLastCount,
        lastError: s.azureLastError,
      },
      figma: {
        configured: Boolean(s.figmaTokenEnc && s.figmaTeamIds.length),
        teamIds: s.figmaTeamIds,
        hasToken: Boolean(s.figmaTokenEnc),
        fileCount: Number(files?.n ?? 0),
        lastSyncAt: s.figmaLastSyncAt,
        lastSyncCount: s.figmaLastCount,
        lastError: s.figmaLastError,
      },
      apps: { aiStudioUrl: s.aiStudioUrl, pixelUrl: s.pixelUrl },
      groq: { configured: Boolean(s.groqKeyEnc), model: s.groqKeyEnc ? s.groqModel : null },
      analytics: {
        sources: (['ai_studio', 'pixel'] as const).map((app) => ({
          app,
          connected: Boolean(sourceUrls(deps)[app]),
          lastSyncAt: s.analyticsStatus[app]?.at ?? null,
          rows: s.analyticsStatus[app]?.rows ?? 0,
          lastError: s.analyticsStatus[app]?.error ?? null,
        })),
      },
    };
  };

  /** Removes a saved Azure or Figma token (so a new one can be pasted, or to disconnect). */
  app.delete('/:kind{azure|figma}/token', async (c) => {
    const auth = requireRole(c, 'admin');
    const kind = c.req.param('kind') as 'azure' | 'figma';
    return c.json(
      await tx(deps, auth, async (t) => {
        await t.insert(integrationSettings).values({ orgId: auth.orgId }).onConflictDoNothing();
        await t
          .update(integrationSettings)
          .set(
            kind === 'azure'
              ? { azureTokenEnc: null, azureLastError: null, updatedAt: sql`now()` }
              : { figmaTokenEnc: null, figmaLastError: null, updatedAt: sql`now()` },
          )
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, `settings.${kind}_token_removed`, null);
        return view(auth.orgId, t);
      }),
    );
  });

  /** Groq key for AI summaries and search answers. Only admins can see that one is set or change it. */
  app.put('/groq', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = groqSettingsInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the Groq key.');
    // A new key: check it with Groq and pick the best model it can use, before saving anything.
    let model: string | null = null;
    if (body.data.apiKey) {
      try {
        model = await detectGroqModel(body.data.apiKey, deps.fetchFn);
      } catch (error) {
        throw badRequest(error instanceof GroqError ? error.message : 'Could not reach Groq.');
      }
    }
    return c.json(
      await tx(deps, auth, async (t) => {
        await t.insert(integrationSettings).values({ orgId: auth.orgId }).onConflictDoNothing();
        await t
          .update(integrationSettings)
          .set({
            ...(body.data.apiKey !== undefined
              ? {
                  groqKeyEnc: body.data.apiKey ? encryptSecret(body.data.apiKey, key) : null,
                  groqModel: model,
                }
              : {}),
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, 'settings.groq_saved', null, {
          keyChanged: body.data.apiKey !== undefined,
          keyRemoved: body.data.apiKey === null,
          model,
        });
        return view(auth.orgId, t);
      }),
    );
  });

  /** Checks the key, picks the best model again (saving it) and sends one short message. */
  app.post('/groq/test', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = groqSettingsInputSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success)
      return c.json({
        ok: false,
        message: body.error.issues[0]?.message ?? 'Check the Groq key.',
      } satisfies TestResult);
    const savedKey = await tx(deps, auth, async (t) => {
      const [s] = await t.select().from(integrationSettings).limit(1);
      return s?.groqKeyEnc ? decryptSecret(s.groqKeyEnc, key) : null;
    });
    const apiKey = body.data.apiKey ?? savedKey;
    if (!apiKey)
      return c.json({ ok: false, message: 'Paste a Groq API key first.' } satisfies TestResult);
    try {
      const model = await detectGroqModel(apiKey, deps.fetchFn);
      await groqChat(
        apiKey,
        model,
        [{ role: 'user', content: 'Reply with the word OK.' }],
        deps.fetchFn,
        5,
      );
      if (!body.data.apiKey)
        await tx(deps, auth, async (t) => {
          await t
            .update(integrationSettings)
            .set({ groqModel: model, updatedAt: sql`now()` })
            .where(eq(integrationSettings.orgId, auth.orgId));
          await audit(t, auth, 'settings.groq_model_picked', null, { model });
        });
      return c.json({
        ok: true,
        message: `Groq works. Using ${model}, picked automatically for your key.`,
      } satisfies TestResult);
    } catch (error) {
      return c.json({
        ok: false,
        message: error instanceof GroqError ? error.message : 'Could not reach Groq.',
      } satisfies TestResult);
    }
  });

  app.get('/', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    return c.json(await tx(deps, auth, (t) => view(auth.orgId, t)));
  });

  app.put('/azure', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = azureSettingsInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw badRequest(body.error.issues[0]?.message ?? 'Check the Azure settings.');
    const { orgUrl, project, team, areaPaths: typed } = normalizeAzureInput(body.data);
    const token = body.data.token ?? (await savedToken(auth.orgId, auth));
    if (!token) throw badRequest('Paste an Azure personal access token.');
    let areaPaths = typed;
    if (areaPaths.length === 0 && team) {
      try {
        areaPaths = await fetchTeamAreaPaths({ orgUrl, project, token }, team, deps.fetchFn);
      } catch (error) {
        if (error instanceof AzureError) throw badRequest(error.message);
        throw badRequest('Could not reach Azure DevOps to read the team’s area paths.');
      }
    }
    return c.json(
      await tx(deps, auth, async (t) => {
        await t.insert(integrationSettings).values({ orgId: auth.orgId }).onConflictDoNothing();
        const [current] = await t
          .select()
          .from(integrationSettings)
          .where(eq(integrationSettings.orgId, auth.orgId))
          .limit(1);
        await t
          .update(integrationSettings)
          .set({
            azureOrgUrl: orgUrl,
            azureProject: project,
            azureAreaPaths: areaPaths,
            ...(body.data.token ? { azureTokenEnc: encryptSecret(body.data.token, key) } : {}),
            ...(current?.azureWebhookSecretEnc
              ? {}
              : { azureWebhookSecretEnc: encryptSecret(randomToken(24), key) }),
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, 'settings.azure_saved', project, {
          areaPaths,
          team,
          tokenChanged: Boolean(body.data.token),
        });
        return view(auth.orgId, t);
      }),
    );
  });

  /** Shows the webhook password once to an admin, for pasting into the Azure service hook. */
  app.get('/azure/webhook-secret', async (c) => {
    const auth = requireRole(c, 'admin');
    const secret = await tx(deps, auth, async (t) => {
      const [s] = await t
        .select()
        .from(integrationSettings)
        .where(eq(integrationSettings.orgId, auth.orgId))
        .limit(1);
      await audit(t, auth, 'settings.webhook_secret_viewed', null);
      return s?.azureWebhookSecretEnc ? decryptSecret(s.azureWebhookSecretEnc, key) : null;
    });
    if (!secret) throw badRequest('Save the Azure settings first.');
    return c.json({ username: 'hub', password: secret });
  });

  app.post('/azure/test', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = azureSettingsInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw badRequest(body.error.issues[0]?.message ?? 'Check the Azure settings.');
    const org = parseAzureLink(body.data.orgUrl);
    if (!org)
      throw badRequest('Paste your Azure DevOps link, e.g. https://dev.azure.com/<organization>');
    const links = [
      org,
      parseAzureLink(body.data.project),
      ...body.data.areaPaths.map(parseAzureLink),
    ];
    const project =
      links.find((l) => l?.project)?.project ??
      (parseAzureLink(body.data.project) ? '' : body.data.project);
    if (!project)
      throw badRequest('Add the project name (for example CORE 2.0), or paste a board link.');
    const team = body.data.team?.trim() || links.find((l) => l?.team)?.team || null;
    const token = body.data.token ?? (await savedToken(auth.orgId, auth));
    if (!token) throw badRequest('Paste an Azure personal access token.');
    let result: TestResult;
    try {
      let message = await testAzure({ orgUrl: org.orgUrl, project, token }, deps.fetchFn);
      if (team) {
        const paths = await fetchTeamAreaPaths(
          { orgUrl: org.orgUrl, project, token },
          team,
          deps.fetchFn,
        );
        message += ` Team “${team}” covers: ${paths.join(', ')}.`;
      }
      result = { ok: true, message };
    } catch (error) {
      result = {
        ok: false,
        message: error instanceof AzureError ? error.message : 'Could not reach Azure DevOps.',
      };
    }
    return c.json(result);
  });

  app.post('/azure/sync', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    try {
      const n = await syncAzure(deps, auth.orgId, auth.userId);
      return c.json({
        ok: true,
        message: `Synced ${n} tickets from Azure DevOps.`,
      } satisfies TestResult);
    } catch (error) {
      return c.json({
        ok: false,
        message: error instanceof Error ? error.message : 'Sync failed.',
      } satisfies TestResult);
    }
  });

  app.put('/figma', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = figmaSettingsInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw badRequest(body.error.issues[0]?.message ?? 'Check the Figma settings.');
    return c.json(
      await tx(deps, auth, async (t) => {
        await t.insert(integrationSettings).values({ orgId: auth.orgId }).onConflictDoNothing();
        await t
          .update(integrationSettings)
          .set({
            figmaTeamIds: body.data.teamIds,
            ...(body.data.token ? { figmaTokenEnc: encryptSecret(body.data.token, key) } : {}),
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, 'settings.figma_saved', null, {
          teams: body.data.teamIds.length,
          tokenChanged: Boolean(body.data.token),
        });
        return view(auth.orgId, t);
      }),
    );
  });

  app.post('/figma/test', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown; teamIds?: unknown };
    const saved = await tx(deps, auth, async (t) => {
      const [s] = await t
        .select()
        .from(integrationSettings)
        .where(eq(integrationSettings.orgId, auth.orgId))
        .limit(1);
      return {
        token: s?.figmaTokenEnc ? decryptSecret(s.figmaTokenEnc, key) : null,
        teamIds: s?.figmaTeamIds ?? [],
      };
    });
    const token = (typeof body.token === 'string' && body.token.trim()) || saved.token;
    const typed = Array.isArray(body.teamIds)
      ? body.teamIds
          .map((v) => (typeof v === 'string' ? parseFigmaSource(v) : null))
          .filter((v): v is string => v !== null)
          .slice(0, 30)
      : [];
    const teamIds = typed.length ? typed : saved.teamIds;
    if (!token) throw badRequest('Paste a Figma personal access token.');
    try {
      return c.json({
        ok: true,
        message: await testFigma(token, deps.fetchFn, teamIds),
      } satisfies TestResult);
    } catch (error) {
      return c.json({
        ok: false,
        message: error instanceof FigmaError ? error.message : 'Could not reach Figma.',
      } satisfies TestResult);
    }
  });

  app.post('/figma/sync', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    try {
      const n = await syncFigma(deps, auth.orgId, auth.userId);
      return c.json({ ok: true, message: `Indexed ${n} Figma files.` } satisfies TestResult);
    } catch (error) {
      return c.json({
        ok: false,
        message: error instanceof Error ? error.message : 'Sync failed.',
      } satisfies TestResult);
    }
  });

  app.put('/apps', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = appLinksSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Use full https:// links.');
    for (const url of [body.data.aiStudioUrl, body.data.pixelUrl])
      if (url && !url.startsWith('https://')) throw badRequest('Use https:// links.');
    return c.json(
      await tx(deps, auth, async (t) => {
        await t.insert(integrationSettings).values({ orgId: auth.orgId }).onConflictDoNothing();
        await t
          .update(integrationSettings)
          .set({
            aiStudioUrl: body.data.aiStudioUrl,
            pixelUrl: body.data.pixelUrl,
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, 'settings.apps_saved', null, body.data);
        return view(auth.orgId, t);
      }),
    );
  });

  return app;
}
