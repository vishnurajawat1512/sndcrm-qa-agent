import fs from 'fs';
import path from 'path';
import type { BrowserContext } from 'playwright';
import { ENV, type Role } from '../../config/env';

/**
 * Browser storage-state cache per role. The app keeps its JWT in localStorage
 * (auth_tokens / access_token), so a saved storage state skips the rate-limited login API.
 */
export const storageFile = (role: Role) => path.join(ENV.paths.auth, `${role}.storage.json`);

export function authStorageFor(role: Role): string | undefined {
  const f = storageFile(role);
  if (!fs.existsSync(f)) return undefined;
  const age = Date.now() - fs.statSync(f).mtimeMs;
  return age < ENV.authCacheMinutes * 60_000 ? f : undefined;
}

export async function saveAuthStorage(context: BrowserContext, role: Role) {
  fs.mkdirSync(ENV.paths.auth, { recursive: true });
  await context.storageState({ path: storageFile(role) });
}

/** Drops the cached browser session (the API token cache is independent and left alone). */
export function invalidateAuth(role: Role) {
  if (fs.existsSync(storageFile(role))) fs.unlinkSync(storageFile(role));
}

const fidFile = (role: Role) => path.join(ENV.paths.auth, `${role}.franchisee`);

/** Franchisee id for the role – from a previous UI login or the cached API session. */
export function cachedFranchiseeId(role: Role): string | undefined {
  if (!authStorageFor(role)) return undefined;
  if (fs.existsSync(fidFile(role))) return fs.readFileSync(fidFile(role), 'utf8').trim();
  const api = path.join(ENV.paths.auth, `${role}.session.json`);
  return fs.existsSync(api) ? JSON.parse(fs.readFileSync(api, 'utf8')).franchiseeId : undefined;
}

export function saveFranchiseeId(role: Role, fid: string) {
  if (fid) fs.writeFileSync(fidFile(role), fid);
}
