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
  // Prefer the token's own expiry: a fresh UI login now costs an SMS code for accounts with 2FA.
  const exp = storedTokenExpiry(f);
  if (exp) return exp - Date.now() > 10 * 60_000 ? f : undefined;
  const age = Date.now() - fs.statSync(f).mtimeMs;
  return age < ENV.authCacheMinutes * 60_000 ? f : undefined;
}

/** `exp` (ms) of the JWT the app keeps in localStorage (access_token / auth_tokens). */
function storedTokenExpiry(file: string): number | undefined {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const origin of state.origins ?? []) {
      for (const item of origin.localStorage ?? []) {
        const jwt = String(item.value).match(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/);
        if (!jwt) continue;
        const exp = JSON.parse(Buffer.from(jwt[1], 'base64url').toString()).exp;
        if (exp) return exp * 1000;
      }
    }
  } catch {
    /* fall back to file age */
  }
  return undefined;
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
