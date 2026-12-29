import {
  BadRequestException,
  HttpException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from './database/prisma.service.js';
import { isStorageRefusal } from './database/quota-errors.js';
import { decryptGithubPat, encryptGithubPat } from './crypto/secret-envelope.util.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadOrgGithubConfig(
  prisma: PrismaService,
  logger: Logger,
  orgId: string,
): Promise<any> {
  if (!orgId || !UUID_RE.test(orgId)) return null;
  try {
    const rows: any[] = await prisma.withTenantContext(
      orgId,
      (tx) => tx.$queryRaw`SELECT * FROM bbt_core.organization_github_configs WHERE organization_id = ${orgId}::uuid LIMIT 1;`,
    );
    if (rows.length > 0) {
      const base = rows[0].raw_config && typeof rows[0].raw_config === 'object' ? { ...rows[0].raw_config } : null;
      if (base) {
        delete base.token;
        return { ...base, hasToken: Boolean(rows[0].token_cipher) };
      }
      return {
        connected: true,
        hasToken: Boolean(rows[0].token_cipher),
        selectedRepo: rows[0].selected_repo,
        selectedBranch: rows[0].selected_branch,
        user: { name: rows[0].username, login: rows[0].login, avatarUrl: rows[0].avatar_url },
      };
    }
    return null;
  } catch (err: unknown) {
    if (err instanceof HttpException) throw err;
    logger.warn(`Could not load org github config: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function persistOrgGithubConfig(
  prisma: PrismaService,
  logger: Logger,
  orgId: string,
  body: any,
): Promise<{ success: boolean; config: any }> {
  if (!UUID_RE.test(orgId || '')) {
    throw new BadRequestException('A valid organization id is required.');
  }
  try {
    if (!body) {
      await prisma.withTenantContext(
        orgId,
        (tx) => tx.$executeRaw`DELETE FROM bbt_core.organization_github_configs WHERE organization_id = ${orgId}::uuid;`,
      );
      return { success: true, config: null };
    }
    const sanitizedConfig = { ...body };
    delete sanitizedConfig.token;
    const tokenCipher = body.token ? encryptGithubPat(String(body.token)) : '';
    const [username, login, avatarUrl, selectedRepo, selectedBranch] = [
      body.user?.name || '',
      body.user?.login || '',
      body.user?.avatarUrl || '',
      body.selectedRepo || '',
      body.selectedBranch || 'main',
    ];
    const rawJson = JSON.stringify(sanitizedConfig);
    await prisma.withTenantContext(
      orgId,
      (tx) => tx.$executeRaw`
        INSERT INTO bbt_core.organization_github_configs (organization_id, token_cipher, username, login, avatar_url, selected_repo, selected_branch, raw_config, updated_at)
        VALUES (${orgId}::uuid, ${tokenCipher}, ${username}, ${login}, ${avatarUrl}, ${selectedRepo}, ${selectedBranch}, ${rawJson}::jsonb, NOW())
        ON CONFLICT (organization_id) DO UPDATE SET
          token_cipher = CASE WHEN EXCLUDED.token_cipher <> '' THEN EXCLUDED.token_cipher ELSE bbt_core.organization_github_configs.token_cipher END,
          username = EXCLUDED.username, login = EXCLUDED.login, avatar_url = EXCLUDED.avatar_url,
          selected_repo = EXCLUDED.selected_repo, selected_branch = EXCLUDED.selected_branch, raw_config = EXCLUDED.raw_config, updated_at = NOW();
      `,
    );
    logger.log(`Saved persistent GitHub integration for organization [${orgId}]`);
    return { success: true, config: sanitizedConfig };
  } catch (err: unknown) {
    if (err instanceof HttpException || isStorageRefusal(err)) throw err;
    logger.warn(`Could not save org github config: ${err instanceof Error ? err.message : String(err)}`);
    throw new InternalServerErrorException('Failed to persist organization GitHub configuration.');
  }
}

export async function decryptStoredGithubPat(
  prisma: PrismaService,
  orgId: string,
): Promise<string | null> {
  const rows: Array<{ token_cipher?: string }> = await prisma.withTenantContext(
    orgId,
    (tx) => tx.$queryRaw`SELECT token_cipher FROM bbt_core.organization_github_configs WHERE organization_id = ${orgId}::uuid LIMIT 1;`,
  );
  const cipher = rows?.[0]?.token_cipher;
  return cipher && cipher.startsWith('v1.') ? decryptGithubPat(cipher) : null;
}
