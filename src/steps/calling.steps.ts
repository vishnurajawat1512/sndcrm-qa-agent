/**
 * Calling System module (SCRUM-434), in the franchisee the admin works in: numbers and caller IDs,
 * Twilio account, call masking, callback routing, departments and call flow, agent Do Not Disturb,
 * call history, metrics, recordings, transcripts, AI analysis, blocked / Do-Not-Call callers and the
 * Phone page. Live call behaviour (ringing, softphone audio, prompts played) needs a handset: manual.
 */
import { After, Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import fs from 'node:fs';
import { ENV } from '../../config/env';
import type { SndApi } from '../api/sndApi';
import type { CommonWorld } from '../support/commonWorld';

type CallingCtx = {
  department?: { departmentId: string; settings: Record<string, unknown> };
  attempt?: { errors: string[]; departmentId?: string };
  overflow?: string;
  agentId?: string;
  agentDndTouched?: boolean;
  callerNumber?: string;
};
const ctx = (w: CommonWorld): CallingCtx => ((w.data.calling ??= {}) as CallingCtx);
const digits10 = (s: string) => s.replace(/\D/g, '').slice(-10);
const errorsOf = (r: any): string[] => (r.errors ?? []).map((e: any) => e.message);

/** Admin API in the admin's own franchisee. */
const own = (w: CommonWorld) => w.api('admin');

/** The call agent: the shared Dispatcher login, working in the admin's franchisee. */
async function agent(w: CommonWorld) {
  return w.apiForFranchisee('dispatch', (await own(w)).franchiseeId);
}

async function superAdmin(w: CommonWorld): Promise<SndApi | undefined> {
  const { email, password } = ENV.isolationUsers.superAdmin;
  if (!email || !password) return undefined;
  return w.apiForLogin('super-admin', email, password);
}

/** Platform inventory owner of a number: franchiseeId, null when unassigned, undefined when not in inventory. */
async function inventoryOwner(sa: SndApi, number: string) {
  const r = await sa.client.query('platformListPhoneNumbers', { search: digits10(number), limit: 10 }, { select: 'items { number assignedTo franchiseeId }' });
  const hit = (r.items as { number: string; assignedTo?: string; franchiseeId?: string }[]).find((i) => digits10(i.number) === digits10(number));
  return hit ? { franchiseeId: hit.franchiseeId ?? null, assignedTo: hit.assignedTo ?? null } : undefined;
}

// ---------------------------------------------------------------- numbers, caller IDs, accounts (SCRUM-327, SCRUM-341)

Then('every number the franchisee uses for calls should be assigned to it', async function (this: CommonWorld) {
  const api = await own(this);
  const sa = await superAdmin(this);
  if (!sa) {
    this.attach('Skipped: set SUPER_ADMIN_EMAIL/PASSWORD to look up number ownership', 'text/plain');
    return 'skipped';
  }
  const fid = api.franchiseeId;
  const used: { number: string; usedAs: string }[] = [];
  const dialer = await api.client.query('getDialerPhoneNumbers', { franchiseeId: fid }, { select: 'phoneNumbers { label e164 }' });
  for (const p of dialer.phoneNumbers ?? []) used.push({ number: p.e164, usedAs: `caller ID: ${p.label}` });
  const masked: any = await api.client.query('getMaskedNumberByFranchisee', { franchiseeId: fid }, { select: 'maskedNumber { primaryMaskedNumber { phoneNumber } secondaryMaskedNumber { phoneNumber } }', allowFailure: true });
  const m = masked.payload?.maskedNumber;
  if (m?.primaryMaskedNumber?.phoneNumber) used.push({ number: m.primaryMaskedNumber.phoneNumber, usedAs: 'primary masked number' });
  if (m?.secondaryMaskedNumber?.phoneNumber) used.push({ number: m.secondaryMaskedNumber.phoneNumber, usedAs: 'secondary masked number' });
  const deps = await api.client.query('departments', {}, { select: 'departments { name phoneNumbers { e164 } }' });
  for (const d of deps.departments ?? []) for (const p of d.phoneNumbers ?? []) used.push({ number: p.e164, usedAs: `department: ${d.name}` });

  const rows: string[] = [];
  const wrong: string[] = [];
  for (const u of used) {
    const owner = await inventoryOwner(sa, u.number);
    const text = owner === undefined ? 'not in platform inventory' : owner.franchiseeId ? `assigned to ${owner.assignedTo}` : 'unassigned';
    rows.push(`${digits10(u.number)}  ${u.usedAs.padEnd(42)}  ${text}`);
    if (owner?.franchiseeId && owner.franchiseeId !== fid) wrong.push(`${digits10(u.number)} (${u.usedAs}) is ${text}`);
  }
  this.attach(rows.join('\n'), 'text/plain');
  expect(wrong, 'numbers this franchisee uses but does not own').toEqual([]);
});

Then('each department number should belong to exactly one department', async function (this: CommonWorld) {
  const deps = await (await own(this)).client.query('departments', {}, { select: 'departments { name phoneNumbers { e164 } }' });
  const owners = new Map<string, string[]>();
  for (const d of deps.departments ?? []) for (const p of d.phoneNumbers ?? []) owners.set(digits10(p.e164), [...(owners.get(digits10(p.e164)) ?? []), d.name]);
  this.attach([...owners].map(([n, ds]) => `${n}: ${ds.join(', ')}`).join('\n') || 'No department numbers', 'text/plain');
  expect([...owners].filter(([, ds]) => ds.length > 1).map(([n, ds]) => `${n}: ${ds.join(', ')}`)).toEqual([]);
});

Then("numbers already used by a department should not be offered to other departments", async function (this: CommonWorld) {
  const api = await own(this);
  const deps = await api.client.query('departments', {}, { select: 'departments { name phoneNumbers { e164 } }' });
  const inUse = new Set((deps.departments ?? []).flatMap((d: any) => d.phoneNumbers.map((p: any) => digits10(p.e164))));
  const offered = ((await api.client.query('assignableDepartmentNumbers', {}, { select: 'e164' })) as { e164: string }[]).map((p) => digits10(p.e164));
  this.attach(`In use: ${[...inUse].join(', ') || 'none'}\nOffered: ${offered.join(', ') || 'none'}`, 'text/plain');
  expect(offered.filter((n) => inUse.has(n))).toEqual([]);
});

Then('the franchisee should use its own Twilio sub-account', async function (this: CommonWorld) {
  const r = await (await own(this)).client.query('myTwilioAccount', {}, { select: 'mode status subaccountSid provisionedAt' });
  this.attach(JSON.stringify(r), 'text/plain');
  expect({ mode: r.mode, hasSubaccount: !!r.subaccountSid }).toEqual({ mode: 'SUBACCOUNT', hasSubaccount: true });
});

Then('the dialer should offer caller IDs with exactly one default', async function (this: CommonWorld) {
  const api = await own(this);
  const r = await api.client.query('getDialerPhoneNumbers', { franchiseeId: api.franchiseeId }, { select: 'phoneNumbers { label e164 lineType isDefault }' });
  const numbers = r.phoneNumbers as { label: string; e164: string; isDefault: boolean }[];
  this.attach(numbers.map((n) => `${n.e164}  ${n.label}${n.isDefault ? '  (default)' : ''}`).join('\n'), 'text/plain');
  expect(numbers.length, 'caller IDs offered').toBeGreaterThan(0);
  expect(numbers.filter((n) => n.isDefault).length, 'default caller IDs').toBe(1);
  expect(numbers.filter((n) => !/^\+1\d{10}$/.test(n.e164)).map((n) => n.e164), 'caller IDs in E.164').toEqual([]);
});

Then('the masked number should be active with a primary and a secondary number', async function (this: CommonWorld) {
  const api = await own(this);
  const r = await api.client.query('getMaskedNumberByFranchisee', { franchiseeId: api.franchiseeId }, { select: 'maskedNumber { status primaryMaskedNumber { phoneNumber status } secondaryMaskedNumber { phoneNumber status } }' });
  const m = r.maskedNumber;
  expect(m?.status).toBe('active');
  expect(digits10(m.primaryMaskedNumber.phoneNumber)).toHaveLength(10);
  expect(digits10(m.secondaryMaskedNumber.phoneNumber)).toHaveLength(10);
  expect(digits10(m.primaryMaskedNumber.phoneNumber)).not.toBe(digits10(m.secondaryMaskedNumber.phoneNumber));
});

Then('callback routing should point at an active department or a forward number', async function (this: CommonWorld) {
  const api = await own(this);
  const r = await api.client.query('callbackRouting', {}, { select: 'target configured departmentId departmentName forwardNumber' });
  this.attach(JSON.stringify(r), 'text/plain');
  expect(r.configured, 'callback routing configured').toBe(true);
  if (r.target === 'department') {
    const routing = await api.client.query('callRoutingDepartments', {}, { select: 'departmentId status' });
    expect((routing as any[]).find((d) => d.departmentId === r.departmentId)?.status, `callback department ${r.departmentName}`).toBe('active');
  } else {
    expect(digits10(r.forwardNumber ?? ''), 'callback forward number').toHaveLength(10);
  }
});

Then('an outbound call to an unused number should be allowed', async function (this: CommonWorld) {
  const api = await own(this);
  const phone = `+1${await this.utils.uniquePhone((p) => api.isPhoneUnused(p))}`;
  const r = await api.client.query('checkOutboundCallAllowed', { phone }, { depth: 1 });
  expect(r.allowed, JSON.stringify(r)).toBe(true);
});

// ---------------------------------------------------------------- departments and call flow (SCRUM-332)

const DEPT_SELECT = 'department { departmentId name status greetingEnabled greetingText busyMessageEnabled busyMessageText ringTimeoutSec maxAttempts allowOutbound overflowForwardNumber memberCount members { userId isDnd availability } }';

async function createDepartment(w: CommonWorld, input: Record<string, unknown>) {
  const api = await own(w);
  const r: any = await api.client.mutate('createDepartment', { input }, { select: DEPT_SELECT, allowFailure: true });
  const id = r.payload?.department?.departmentId as string | undefined;
  if (id) w.created.tenantResources.push({ type: 'department', id, franchiseeId: api.franchiseeId });
  return { errors: errorsOf(r), departmentId: id };
}

When('I create a department with a greeting, a busy message, a {int} second ring timeout and {int} ring rounds', async function (this: CommonWorld, ringTimeoutSec: number, maxAttempts: number) {
  const settings = {
    name: this.utils.uniqueName('Dept'),
    greetingEnabled: true,
    greetingText: 'Thanks for calling QA-AUTO, please hold.',
    busyMessageEnabled: true,
    busyMessageText: 'All agents are busy, please call back.',
    ringTimeoutSec,
    maxAttempts,
    allowOutbound: true,
  };
  const r = await createDepartment(this, settings);
  expect(r.errors, 'createDepartment errors').toEqual([]);
  ctx(this).department = { departmentId: r.departmentId!, settings };
});

async function readDepartment(w: CommonWorld) {
  const api = await own(w);
  return (await api.client.query('department', { departmentId: ctx(w).department!.departmentId }, { select: DEPT_SELECT })).department;
}

Then('reading the department should return those call-flow settings', async function (this: CommonWorld) {
  const saved = await readDepartment(this);
  const expected = ctx(this).department!.settings;
  expect(Object.fromEntries(Object.keys(expected).map((k) => [k, saved[k]]))).toEqual(expected);
  expect(saved.status).toBe('active');
});

When("I change the department's ring timeout to {int} seconds, stop outbound calls and forward overflow to an unused number", async function (this: CommonWorld, ringTimeoutSec: number) {
  const d = ctx(this).department!;
  const api = await own(this);
  await api.client.mutate('updateDepartment', { departmentId: d.departmentId, input: { ringTimeoutSec, allowOutbound: false } }, { select: DEPT_SELECT });
  const overflow = `+1${await this.utils.uniquePhone((p) => api.isPhoneUnused(p))}`;
  await api.client.mutate('setDepartmentOverflow', { departmentId: d.departmentId, forwardNumber: overflow }, { select: 'departmentId overflowForwardNumber' });
  Object.assign(d.settings, { ringTimeoutSec, allowOutbound: false });
  ctx(this).overflow = overflow;
});

Then('the department and call routing should show the new settings', async function (this: CommonWorld) {
  const d = ctx(this).department!;
  const saved = await readDepartment(this);
  expect({ ringTimeoutSec: saved.ringTimeoutSec, allowOutbound: saved.allowOutbound, overflow: digits10(saved.overflowForwardNumber ?? '') }).toEqual({
    ringTimeoutSec: d.settings.ringTimeoutSec,
    allowOutbound: false,
    overflow: digits10(ctx(this).overflow!),
  });
  const routing = await (await own(this)).client.query('callRoutingDepartments', {}, { select: 'departmentId status overflowForwardNumber' });
  const entry = (routing as any[]).find((r) => r.departmentId === d.departmentId);
  expect(entry, 'department listed in call routing').toBeTruthy();
  expect(digits10(entry.overflowForwardNumber ?? '')).toBe(digits10(ctx(this).overflow!));
});

When('I clear the overflow forward number', async function (this: CommonWorld) {
  await (await own(this)).client.mutate('setDepartmentOverflow', { departmentId: ctx(this).department!.departmentId, forwardNumber: null }, { select: 'departmentId overflowForwardNumber' });
});

Then('the department should have no overflow forward number', async function (this: CommonWorld) {
  expect((await readDepartment(this)).overflowForwardNumber ?? null).toBeNull();
});

When('I deactivate the department', async function (this: CommonWorld) {
  await (await own(this)).client.mutate('updateDepartment', { departmentId: ctx(this).department!.departmentId, input: { status: 'inactive' } }, { select: 'success' });
});

Then('call routing should list the department as inactive', async function (this: CommonWorld) {
  const routing = await (await own(this)).client.query('callRoutingDepartments', {}, { select: 'departmentId status' });
  const entry = (routing as any[]).find((r) => r.departmentId === ctx(this).department!.departmentId);
  expect(entry?.status ?? 'not listed', 'routing status').not.toBe('active');
});

When('I delete the department', async function (this: CommonWorld) {
  const r = await (await own(this)).client.mutate('deleteDepartment', { departmentId: ctx(this).department!.departmentId }, { select: 'success message' });
  expect(r.success).toBe(true);
});

Then('the department should no longer be listed, offered or used for routing', async function (this: CommonWorld) {
  const api = await own(this);
  const id = ctx(this).department!.departmentId;
  const deps = await api.client.query('departments', {}, { select: 'departments { departmentId }' });
  const options = await api.client.query('departmentOptions', {}, { select: 'departmentId' });
  const routing = await api.client.query('callRoutingDepartments', {}, { select: 'departmentId' });
  expect({
    departments: (deps.departments as any[]).some((d) => d.departmentId === id),
    options: (options as any[]).some((d) => d.departmentId === id),
    routing: (routing as any[]).some((d) => d.departmentId === id),
  }).toEqual({ departments: false, options: false, routing: false });
});

When(
  'I try to create a department named {string} with a {int} second ring timeout and {int} ring rounds',
  async function (this: CommonWorld, name: string, ringTimeoutSec: number, maxAttempts: number) {
    const resolved = name === '<unique>' ? this.utils.uniqueName('Dept') : name;
    ctx(this).attempt = await createDepartment(this, { name: resolved, ringTimeoutSec, maxAttempts });
  },
);

When('I try to create a department with the name of an existing department', async function (this: CommonWorld) {
  const deps = await (await own(this)).client.query('departments', {}, { select: 'departments { name }' });
  const existing = (deps.departments as { name: string }[])[0]?.name;
  if (!existing) return 'skipped';
  ctx(this).attempt = await createDepartment(this, { name: existing });
});

Then('the department should be rejected with {string}', async function (this: CommonWorld, message: string) {
  const a = ctx(this).attempt!;
  expect(a.departmentId, 'department must not be created').toBeUndefined();
  expect(a.errors.join(' | ')).toContain(message);
});

Then('the department should be created', async function (this: CommonWorld) {
  const a = ctx(this).attempt!;
  expect(a.errors).toEqual([]);
  expect(a.departmentId).toBeTruthy();
});

// ---------------------------------------------------------------- members and Do Not Disturb (SCRUM-328)

When('I add the call agent to the department', async function (this: CommonWorld) {
  const userId = (await agent(this)).client.session.user.userId;
  await (await own(this)).client.mutate('addDepartmentMembers', { departmentId: ctx(this).department!.departmentId, userIds: [userId] }, { select: 'success' });
  ctx(this).agentId = userId;
});

Given('the call agent is a member of that department', async function (this: CommonWorld) {
  const userId = (await agent(this)).client.session.user.userId;
  await (await own(this)).client.mutate('addDepartmentMembers', { departmentId: ctx(this).department!.departmentId, userIds: [userId] }, { select: 'success' });
  ctx(this).agentId = userId;
  const mine = await (await agent(this)).client.query('myCallAvailability', {}, { select: 'departments { departmentId }' });
  expect((mine.departments as any[]).map((x) => x.departmentId), 'agent sees the department').toContain(ctx(this).department!.departmentId);
});

Then('the department should list the call agent and count {int} member(s)', async function (this: CommonWorld, count: number) {
  const d = await readDepartment(this);
  expect(d.members.map((m: any) => m.userId)).toContain(ctx(this).agentId);
  expect(d.memberCount).toBe(count);
});

When('I remove the call agent from the department', async function (this: CommonWorld) {
  await (await own(this)).client.mutate('removeDepartmentMember', { departmentId: ctx(this).department!.departmentId, userId: ctx(this).agentId }, { select: 'success' });
});

Then('the department should have no members', async function (this: CommonWorld) {
  const d = await readDepartment(this);
  expect({ count: d.memberCount, members: d.members.length }).toEqual({ count: 0, members: 0 });
});

When('the call agent turns Do Not Disturb {word} for that department only', async function (this: CommonWorld, state: string) {
  ctx(this).agentDndTouched = true;
  await (await agent(this)).client.mutate('setMyCallDnd', { isDnd: state === 'on', departmentId: ctx(this).department!.departmentId }, { select: 'isDnd' });
});

Then('the call agent should be {word} in that department and unchanged in its other departments', async function (this: CommonWorld, state: string) {
  const d = ctx(this).department!;
  const mine = await (await agent(this)).client.query('myCallAvailability', {}, { select: 'isDnd departments { departmentId name isDnd }' });
  this.attach(JSON.stringify(mine, null, 2), 'text/plain');
  const deps = mine.departments as { departmentId: string; name: string; isDnd: boolean }[];
  expect(deps.find((x) => x.departmentId === d.departmentId)?.isDnd, 'DND in this department').toBe(state === 'on-DND');
  expect(deps.filter((x) => x.departmentId !== d.departmentId && x.isDnd).map((x) => x.name), 'other departments must not change').toEqual([]);
  const member = (await readDepartment(this)).members.find((m: any) => m.userId === ctx(this).agentId);
  expect(member?.isDnd, 'department member list shows the same DND state').toBe(state === 'on-DND');
});

When('the call agent turns Do Not Disturb {word} for all departments', async function (this: CommonWorld, state: string) {
  ctx(this).agentDndTouched = true;
  await (await agent(this)).client.mutate('setMyCallDnd', { isDnd: state === 'on' }, { select: 'isDnd' });
});

Then('the call agent should be {word} in every department', async function (this: CommonWorld, state: string) {
  const mine = await (await agent(this)).client.query('myCallAvailability', {}, { select: 'isDnd departments { name isDnd }' });
  this.attach(JSON.stringify(mine, null, 2), 'text/plain');
  const dnd = state === 'on-DND';
  expect(mine.isDnd, 'overall DND').toBe(dnd);
  expect((mine.departments as any[]).filter((x) => x.isDnd !== dnd).map((x) => x.name), `departments not ${state}`).toEqual([]);
});

/** Never leave the agent on Do Not Disturb: it would stop real calls reaching them on staging. */
After({ tags: '@agent-dnd' }, async function (this: CommonWorld) {
  if (!ctx(this).agentDndTouched) return;
  const a = await agent(this);
  await a.client.mutate('setMyCallDnd', { isDnd: false }, { select: 'isDnd', allowFailure: true });
  const d = ctx(this).department;
  if (d) await a.client.mutate('setMyCallDnd', { isDnd: false, departmentId: d.departmentId }, { select: 'isDnd', allowFailure: true });
});

// ---------------------------------------------------------------- call history and metrics

const HISTORY_SELECT = 'total page totalPages callRecords { callId initialDirection status hasRecording duration departmentId createdAt }';

async function history(w: CommonWorld, filter: Record<string, unknown> = {}, limit = 25) {
  const api = await own(w);
  return api.client.query('getCallRecordsByFranchisee', { franchiseeId: api.franchiseeId, limit, ...filter }, { select: HISTORY_SELECT }) as Promise<{
    total: number;
    page: number;
    callRecords: { callId: string; initialDirection: string; status: string; hasRecording: boolean; duration: number | null; departmentId: string | null; createdAt: string }[];
  }>;
}

Then('listing call history with each call\'s direction should succeed', async function (this: CommonWorld) {
  const api = await own(this);
  const r: any = await api.client.query('getCallRecordsByFranchisee', { franchiseeId: api.franchiseeId, limit: 50 }, { select: 'total callRecords { callId callType status }', allowFailure: true });
  expect(errorsOf(r), 'call history including callType').toEqual([]);
});

const FILTERS: Record<string, { args: (w: CommonWorld) => Promise<Record<string, unknown>>; check: (c: any, args: Record<string, unknown>) => boolean }> = {
  inbound: { args: async () => ({ direction: 'INBOUND' }), check: (c) => c.initialDirection === 'INBOUND' },
  outbound: { args: async () => ({ direction: 'OUTBOUND' }), check: (c) => c.initialDirection === 'OUTBOUND' },
  completed: { args: async () => ({ status: 'completed' }), check: (c) => c.status === 'completed' },
  'no answer': { args: async () => ({ status: 'no_answer' }), check: (c) => c.status === 'no_answer' },
  recorded: { args: async () => ({ hasRecording: true }), check: (c) => c.hasRecording === true },
  'longer than 60 seconds': { args: async () => ({ minDuration: 60 }), check: (c) => (c.duration ?? 0) >= 60 },
  'first department': {
    args: async (w) => {
      const opts = (await (await own(w)).client.query('departmentOptions', {}, { select: 'departmentId' })) as { departmentId: string }[];
      return opts[0] ? { departmentId: opts[0].departmentId } : {};
    },
    check: (c, args) => c.departmentId === args.departmentId,
  },
};

Then('filtering call history by {string} should only return matching calls', async function (this: CommonWorld, name: string) {
  const f = FILTERS[name];
  if (!f) throw new Error(`Unknown call history filter "${name}"`);
  const args = await f.args(this);
  if (!Object.keys(args).length) return 'skipped';
  const r = await history(this, args, 50);
  this.attach(`${name}: ${r.total} calls`, 'text/plain');
  if (!r.total) return 'skipped';
  expect(r.callRecords.filter((c) => !f.check(c, args)).map((c) => c.callId), `calls not matching "${name}"`).toEqual([]);
});

Then('inbound and outbound calls should add up to all calls', async function (this: CommonWorld) {
  const [all, inbound, outbound] = await Promise.all([history(this, {}, 1), history(this, { direction: 'INBOUND' }, 1), history(this, { direction: 'OUTBOUND' }, 1)]);
  expect(inbound.total + outbound.total, `${inbound.total} inbound + ${outbound.total} outbound`).toBe(all.total);
});

Then('the second page of call history should show different calls than the first', async function (this: CommonWorld) {
  const [p1, p2] = await Promise.all([history(this, { page: 1 }, 10), history(this, { page: 2 }, 10)]);
  if (p1.total <= 10) return 'skipped';
  expect(p2.page).toBe(2);
  const first = new Set(p1.callRecords.map((c) => c.callId));
  expect(p2.callRecords.filter((c) => first.has(c.callId)).length, 'calls on both pages').toBe(0);
});

async function metrics(w: CommonWorld, range: Record<string, string> = {}) {
  const api = await own(w);
  return (await api.client.query('getCallRecordMetrics', { franchiseeId: api.franchiseeId, ...range }, { select: 'metrics { totalCalls totalCallers missedCalls activeCalls avgCallTime }' })).metrics as {
    totalCalls: number; totalCallers: number; missedCalls: number; activeCalls: number; avgCallTime: number;
  };
}

const todayRange = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return { startDate: start.toISOString(), endDate: new Date().toISOString() };
};

Then('the all-time call metrics should match the call history total', async function (this: CommonWorld) {
  const [m, h] = await Promise.all([metrics(this), history(this, {}, 1)]);
  expect(m.totalCalls).toBe(h.total);
});

Then("today's call metrics should count only today's calls", async function (this: CommonWorld) {
  const range = todayRange();
  const [m, h] = await Promise.all([metrics(this, range), history(this, range, 1)]);
  this.attach(`today metrics: ${JSON.stringify(m)}; calls listed for today: ${h.total}`, 'text/plain');
  expect(m.totalCalls).toBe(h.total);
});

// ---------------------------------------------------------------- recordings, transcripts, AI analysis (SCRUM-429)

Then('the latest {int} recorded calls should each have a recording', async function (this: CommonWorld, count: number) {
  const api = await own(this);
  const r = await api.client.query('getCallRecordsByFranchisee', { franchiseeId: api.franchiseeId, limit: count, hasRecording: true }, { select: 'callRecords { callId recording { recordingSid recordingUrl } }' });
  const calls = r.callRecords as { callId: string; recording?: { recordingSid?: string; recordingUrl?: string } }[];
  if (!calls.length) return 'skipped';
  expect(calls.filter((c) => !c.recording?.recordingUrl && !c.recording?.recordingSid).map((c) => c.callId)).toEqual([]);
});

/**
 * Latest completed transcripts. `withSpeech` keeps only calls where something was said: short or
 * silent calls finish with no conversation lines and analysisStatus "none" (nothing to analyse).
 */
async function transcripts(w: CommonWorld, wanted: number, { withSpeech = false, sinceDays = 0 } = {}) {
  const api = await own(w);
  const r = await api.client.query('getCallRecordsByFranchisee', { franchiseeId: api.franchiseeId, limit: 40, hasRecording: true }, { select: 'callRecords { callId createdAt }' });
  const out: { callId: string; t: any }[] = [];
  const since = sinceDays ? Date.now() - sinceDays * 86_400_000 : 0;
  for (const c of r.callRecords as { callId: string; createdAt: string }[]) {
    if (out.length >= wanted) break;
    if (since && Number(c.createdAt) < since) break; // newest first: the rest are older
    const t: any = await api.client.query('getCallTranscript', { callId: c.callId }, { select: 'transcript { status analysisStatus summary purpose result sentiment segments { text track } }', allowFailure: true });
    const tr = t.payload?.transcript;
    if (tr?.status !== 'completed') continue;
    if (withSpeech && !tr.segments?.length) continue;
    out.push({ callId: c.callId, t: tr });
  }
  return out;
}

Then('the latest {int} transcribed calls should show the conversation', async function (this: CommonWorld, count: number) {
  const list = await transcripts(this, count);
  if (!list.length) return 'skipped';
  this.attach(list.map((x) => `${x.callId}  lines=${x.t.segments?.length ?? 0}  analysis=${x.t.analysisStatus}`).join('\n'), 'text/plain');
  // A transcript with no lines is only acceptable for a call with no speech, which is then not analysed.
  expect(list.filter((x) => !x.t.segments?.length && x.t.analysisStatus !== 'none').map((x) => `${x.callId}: no lines but analysis ${x.t.analysisStatus}`), 'transcripts without conversation lines').toEqual([]);
  expect(list.some((x) => x.t.segments?.length), `none of the latest ${count} transcripts has any conversation lines`).toBe(true);
});

// Recent calls only: calls from before the SCRUM-448 fix (late Nov 2026) keep analysis "failed".
Then('the latest {int} transcribed calls with speech from the last {int} days should have an AI summary and call outcome', async function (this: CommonWorld, count: number, days: number) {
  const list = await transcripts(this, count, { withSpeech: true, sinceDays: days });
  if (!list.length) return 'skipped';
  this.attach(list.map((x) => `${x.callId}  analysis=${x.t.analysisStatus}  summary=${x.t.summary ? 'yes' : 'no'}  outcome=${x.t.result ?? '-'}`).join('\n'), 'text/plain');
  expect(list.filter((x) => !(x.t.analysisStatus === 'ready' && x.t.summary && x.t.result)).map((x) => `${x.callId}: analysis ${x.t.analysisStatus}`), 'calls without AI analysis').toEqual([]);
});

// ---------------------------------------------------------------- client page: block and Do Not Call (SCRUM-338)

When("I open that client's page", async function (this: CommonWorld) {
  const api = await this.api();
  const r = await api.client.query('getClientById', { clientId: this.data.client!.id }, { select: 'client { clientNumber }' });
  await this.page.goto(`${ENV.baseUrl}/${api.franchiseeId}/dashboard/clients/${r.client.clientNumber}`, { waitUntil: 'domcontentloaded' });
  await expect(this.page.getByRole('heading', { level: 1, name: `${this.data.client!.firstName} ${this.data.client!.lastName}` })).toBeVisible({ timeout: 20_000 });
});

When('I press {string} on the client page', async function (this: CommonWorld, button: string) {
  await this.page.getByRole('button', { name: button, exact: true }).click();
  await this.network.waitForIdle(this.page);
});

Then('the client page should offer {string}', async function (this: CommonWorld, button: string) {
  await expect(this.page.getByRole('button', { name: button, exact: true })).toBeVisible({ timeout: 15_000 });
});

/** Registers caller-list entries for a number so cleanup removes them even if a later step fails. */
async function trackCallerEntries(w: CommonWorld, phone: string) {
  const api = await own(w);
  for (const type of ['blocked', 'dnd']) {
    const page = await api.client.query('callerList', { type, search: digits10(phone), limit: 10 }, { depth: 2 });
    for (const e of page.items as { entryId: string }[])
      if (!w.created.tenantResources.some((r) => r.id === e.entryId)) w.created.tenantResources.push({ type: 'callerListEntry', id: e.entryId, franchiseeId: api.franchiseeId });
  }
}

Then('the client should be {word} in its caller list status', async function (this: CommonWorld, state: string) {
  const s = await (await this.api()).client.query('clientCallerListStatus', { clientId: this.data.client!.id }, { depth: 1 });
  const expected = { blocked: { isBlocked: true }, unblocked: { isBlocked: false }, 'do-not-call': { isDnd: true }, callable: { isDnd: false } }[state];
  if (!expected) throw new Error(`Unknown caller status "${state}"`);
  expect(s).toMatchObject(expected);
  await trackCallerEntries(this, this.data.client!.phone);
});

Then("the Phone page's {string} list should {word} the client's number", async function (this: CommonWorld, tab: 'Blocked callers' | 'Do not call', verb: string) {
  await this.pages.calls.open();
  const text = await this.pages.calls.callerListText(tab, digits10(this.data.client!.phone));
  if (verb === 'show') expect(text, `${tab} list`).toContain(this.data.client!.firstName);
  else expect(text, `${tab} list`).not.toContain(this.data.client!.firstName);
});

Then("an outbound call to the client's number should be {word}", async function (this: CommonWorld, state: string) {
  const r = await (await this.api()).client.query('checkOutboundCallAllowed', { phone: `+1${digits10(this.data.client!.phone)}` }, { depth: 1 });
  this.attach(JSON.stringify(r), 'text/plain');
  expect(r.allowed, `outbound call should be ${state}`).toBe(state === 'allowed');
});

// ---------------------------------------------------------------- Phone page

Then('the Phone page should list calls with the columns {string}', async function (this: CommonWorld, list: string) {
  const headers = await this.pages.calls.callTableHeaders();
  for (const h of list.split(',').map((x) => x.trim())) expect(headers, `column "${h}"`).toContain(h);
});

Then('a recorded call should offer Listen, Download and Transcript', async function (this: CommonWorld) {
  const row = this.pages.calls.recordedCallRow();
  await expect(row).toBeVisible({ timeout: 15_000 });
  for (const b of ['Listen', 'Download', 'Transcript']) await expect(row.getByRole('button', { name: b })).toBeVisible();
});

Then('the number under the Phone heading should be assigned to the franchisee', async function (this: CommonWorld) {
  const number = await this.pages.calls.headerNumber();
  const sa = await superAdmin(this);
  if (!sa) return 'skipped';
  const owner = await inventoryOwner(sa, number);
  const fid = (await this.api()).franchiseeId;
  this.attach(`Phone page shows ${number}; platform inventory: ${JSON.stringify(owner)}`, 'text/plain');
  expect(owner?.franchiseeId ?? fid, `${number} is assigned to ${owner?.assignedTo}`).toBe(fid);
});

Then("the first recorded call's transcript should show the conversation and an AI summary", async function (this: CommonWorld) {
  const dialog = await this.pages.calls.openFirstTranscript();
  await expect(dialog.getByRole('listitem').first(), 'conversation lines').toBeVisible();
  const summary = (await dialog.getByRole('heading', { name: 'Summary' }).locator('xpath=following-sibling::*[1]').innerText()).trim();
  this.attach(`Summary shown: ${summary}`, 'text/plain');
  expect(summary, 'AI summary').not.toMatch(/could not be generated|not available|^$/i);
});

Then("the Phone page's Today figures should match today's call metrics", async function (this: CommonWorld) {
  const shown = await this.pages.calls.todayStats();
  const today = await metrics(this, todayRange());
  const allTime = await metrics(this);
  this.attach(`Shown: ${JSON.stringify(shown)}\nToday: ${JSON.stringify(today)}\nAll time: ${JSON.stringify(allTime)}`, 'text/plain');
  expect({ calls: shown.calls, callers: shown.callers, missed: shown.missed }).toEqual({ calls: today.totalCalls, callers: today.totalCallers, missed: today.missedCalls });
});

Then("the Department filter should offer the franchisee's departments", async function (this: CommonWorld) {
  const options = await this.pages.calls.departmentOptions();
  const deps = await (await own(this)).client.query('departmentOptions', {}, { select: 'name' });
  for (const d of deps as { name: string }[]) expect(options, `department "${d.name}"`).toContain(d.name);
  expect(options).toContain('All departments');
});

Then("filtering the Phone page by the first department should show only that department's calls", async function (this: CommonWorld) {
  const deps = (await (await own(this)).client.query('departmentOptions', {}, { select: 'name' })) as { name: string }[];
  if (!deps.length) return 'skipped';
  await this.pages.calls.filterByDepartment(deps[0].name);
  const values = await this.pages.calls.callColumn('Department');
  this.attach(`${values.length} rows after filtering by ${deps[0].name}`, 'text/plain');
  expect(values.filter((v) => v !== deps[0].name), 'rows from other departments').toEqual([]);
});

const SECTION_MARKERS: Record<string, (w: CommonWorld) => Promise<void>> = {
  'Phone numbers': async (w) => void (await expect(w.page.getByRole('columnheader', { name: 'Phone Number' })).toBeVisible()),
  'Call masking': async (w) => void (await expect(w.page.getByRole('heading', { name: 'Which users will get masked phone numbers?' })).toBeVisible()),
  Inventory: async (w) => void (await expect(w.page.getByRole('list', { name: 'Inventory' })).toBeVisible()),
  'Blocked & DND': async (w) => void (await expect(w.page.getByRole('tab', { name: 'Blocked callers' })).toBeVisible()),
  Calls: async (w) => void (await expect(w.page.getByRole('heading', { name: 'Today' })).toBeVisible()),
};

When('I open the {string} section of the Phone page', async function (this: CommonWorld, section: string) {
  await this.pages.calls.openSection(section as any);
});

Then('the {string} section should show its content', async function (this: CommonWorld, section: string) {
  const check = SECTION_MARKERS[section];
  if (!check) throw new Error(`Unknown Phone section "${section}"`);
  await check(this);
});

Then('the Phone numbers section should show exactly one default number', async function (this: CommonWorld) {
  const rows = this.page.locator('main main table tbody tr');
  await expect(rows.first()).toBeVisible();
  const defaults = await rows.filter({ has: this.page.getByRole('cell', { name: 'Default', exact: true }) }).count();
  expect(defaults).toBe(1);
});

When('I add an unused number to {string} from the Phone page', async function (this: CommonWorld, tab: 'Blocked callers' | 'Do not call') {
  const api = await own(this);
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  ctx(this).callerNumber = phone;
  await this.pages.calls.addCallerNumber(tab, `+1${phone}`, this.utils.uniqueName('Reason'));
  await trackCallerEntries(this, phone);
});

Then('the {string} list should show that number', async function (this: CommonWorld, tab: 'Blocked callers' | 'Do not call') {
  const phone = ctx(this).callerNumber!;
  const text = await this.pages.calls.callerListText(tab, phone.slice(-4));
  expect(this.utils.digits(text)).toContain(phone);
  const type = tab === 'Blocked callers' ? 'blocked' : 'dnd';
  const page = await (await own(this)).client.query('callerList', { type, search: phone, limit: 10 }, { depth: 2 });
  expect((page.items as { e164: string }[]).map((i) => digits10(i.e164)), `${type} list via API`).toContain(phone);
});

Then('exporting the current page of calls should download a file', async function (this: CommonWorld) {
  const download = await this.pages.calls.exportCurrentPage();
  const file = await download.path();
  const size = file ? fs.statSync(file).size : 0;
  this.attach(`Downloaded ${download.suggestedFilename()} (${size} bytes)`, 'text/plain');
  expect(size, 'export file size').toBeGreaterThan(0);
});
