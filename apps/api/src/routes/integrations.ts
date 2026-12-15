import {
  appLinksSchema,
  azureSettingsInputSchema,
  figmaSettingsInputSchema,
  type Integrations,
  type TestResult,
} from '@hub/contracts';
import { count, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireRole, tx } from '../context';
import { figmaItems, integrationSettings } from '../db/schema';
import { AzureError, testAzure } from '../integrations/azure';
import { FigmaError, testFigma } from '../integrations/figma';
import { decryptSecret, encryptSecret, randomToken } from '../lib/crypto';
import { badRequest } from '../lib/errors';
import { syncAzure, syncFigma } from '../services/sync';

export function integrationRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const key = deps.config.HUB_ENCRYPTION_KEY;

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
    };
  };

  app.get('/', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    return c.json(await tx(deps, auth, (t) => view(auth.orgId, t)));
  });

  app.put('/azure', async (c) => {
    const auth = requireRole(c, 'admin');
    const body = azureSettingsInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw badRequest(body.error.issues[0]?.message ?? 'Check the Azure settings.');
    const { orgUrl, project, areaPaths, token } = body.data;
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
            azureOrgUrl: orgUrl.replace(/\/+$/, ''),
            azureProject: project,
            azureAreaPaths: areaPaths,
            ...(token ? { azureTokenEnc: encryptSecret(token, key) } : {}),
            ...(current?.azureWebhookSecretEnc
              ? {}
              : { azureWebhookSecretEnc: encryptSecret(randomToken(24), key) }),
            updatedAt: sql`now()`,
          })
          .where(eq(integrationSettings.orgId, auth.orgId));
        await audit(t, auth, 'settings.azure_saved', project, {
          areaPaths,
          tokenChanged: Boolean(token),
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
    const body = azureSettingsInputSchema
      .partial({ areaPaths: true })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw badRequest(body.error.issues[0]?.message ?? 'Check the Azure settings.');
    const token =
      body.data.token ??
      (await tx(deps, auth, async (t) => {
        const [s] = await t
          .select()
          .from(integrationSettings)
          .where(eq(integrationSettings.orgId, auth.orgId))
          .limit(1);
        return s?.azureTokenEnc ? decryptSecret(s.azureTokenEnc, key) : null;
      }));
    if (!token) throw badRequest('Paste an Azure personal access token.');
    let result: TestResult;
    try {
      result = {
        ok: true,
        message: await testAzure(
          { orgUrl: body.data.orgUrl, project: body.data.project, token },
          deps.fetchFn,
        ),
      };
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
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown };
    const token =
      (typeof body.token === 'string' && body.token.trim()) ||
      (await tx(deps, auth, async (t) => {
        const [s] = await t
          .select()
          .from(integrationSettings)
          .where(eq(integrationSettings.orgId, auth.orgId))
          .limit(1);
        return s?.figmaTokenEnc ? decryptSecret(s.figmaTokenEnc, key) : null;
      }));
    if (!token) throw badRequest('Paste a Figma personal access token.');
    try {
      return c.json({
        ok: true,
        message: await testFigma(token, deps.fetchFn),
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
