import { credentials, ENV, type IsolationTenantKey, type Role } from '../../config/env';

const STAGING_BASE_URL = (process.env.STAGING_BASE_URL ?? '').replace(/\/$/, '');
const STAGING_API_URL = (process.env.STAGING_API_URL ?? '').replace(/\/$/, '');

export interface IsolationTenantConfig {
  id: string;
  name: string;
  role: Role;
}

export function isolationTenant(key: IsolationTenantKey): IsolationTenantConfig {
  return ENV.isolationTenants[key];
}

export function isolationRoleLabel(role: Role) {
  return ({ admin: 'Admin', dispatch: 'Dispatcher', manager: 'Manager' } as const)[role];
}

export function validateIsolationEnvironment() {
  if (!STAGING_BASE_URL || !STAGING_API_URL) throw new Error('Set STAGING_BASE_URL and STAGING_API_URL in .env');
  if (ENV.name.toLowerCase() !== 'staging' || ENV.baseUrl !== STAGING_BASE_URL || ENV.apiUrl !== STAGING_API_URL) {
    throw new Error(`Cross-franchisee isolation tests are staging-only (${STAGING_BASE_URL}); current target is "${ENV.name}" at ${ENV.baseUrl}`);
  }

  const a = isolationTenant('A');
  const b = isolationTenant('B');
  for (const [key, tenant] of [['A', a], ['B', b]] as const) {
    if (!tenant.id || !tenant.name) throw new Error(`Set ISOLATION_TENANT_${key}_ID and ISOLATION_TENANT_${key}_NAME in .env`);
  }
  if (a.id === b.id) throw new Error('ISOLATION_TENANT_A_ID and ISOLATION_TENANT_B_ID must be different');
  if (a.role === b.role) throw new Error('The shared isolation user must have different roles in A and B');

  const dispatch = credentials('dispatch');
  const manager = credentials('manager');
  if (dispatch.email.toLowerCase() !== manager.email.toLowerCase()) {
    throw new Error('DISPATCH_EMAIL and MANAGER_EMAIL must identify the same shared user for this isolation test');
  }
  return { A: a, B: b };
}

/** Coordinates from a ServiceArea's output `polygons` field (`geofencePolygons` exists only on the input type). */
export function polygonCoordinates(area: Record<string, unknown>) {
  const polygons = area.polygons;
  if (!Array.isArray(polygons)) return [];
  return polygons.flatMap((polygon) => {
    if (!polygon || typeof polygon !== 'object') return [];
    const coordinates = (polygon as { coordinates?: unknown[] }).coordinates;
    if (!Array.isArray(coordinates)) return [];
    return coordinates.filter(
      (point): point is { lat: number; lng: number } =>
        !!point &&
        typeof point === 'object' &&
        Number.isFinite((point as { lat?: unknown }).lat) &&
        Number.isFinite((point as { lng?: unknown }).lng),
    );
  });
}

/** Recursively drops `message` fields: an error text that quotes an ID is not a data leak. */
function withoutMessages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMessages);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'message').map(([k, v]) => [k, withoutMessages(v)]));
  }
  return value;
}

/** Foreign identifiers/markers found in a response payload (ignoring human-readable messages). */
export function foreignHits(payload: unknown, needles: string[]): string[] {
  const text = JSON.stringify(withoutMessages(payload) ?? null);
  return [...new Set(needles.filter((n) => n && text.includes(n)))];
}

/** True when a GraphQL result carries no usable data: errors, success=false, null, or empty lists. */
export function isDenied(result: { errors?: unknown[]; payload?: unknown }) {
  if (result.errors?.length) return true;
  const p = result.payload as any;
  if (p === null || p === undefined) return true;
  if (typeof p === 'object' && p.success === false) return true;
  return false;
}
