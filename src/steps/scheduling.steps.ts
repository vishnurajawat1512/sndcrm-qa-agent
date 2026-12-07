/**
 * Job Scheduling and Dispatch module: booking, technician capacity (SCRUM-287), schedule views and
 * drag-and-drop, assigning / reassigning, status changes, live dashboard updates (SCRUM-300) and the
 * Jobs list sort / filters. Uses technicians created for the scenario (deactivated afterwards).
 */
import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { statusValue, type JobStatus } from '../api/sndApi';
import { TEXT } from '../support/constants';
import type { CommonWorld } from '../support/commonWorld';

type Tech = { userId: string; name: string; email: string };
type BookedJob = { jobId: string; jobNumber: number; clientId: string; techId: string; start: Date; end: Date };
type Ctx = {
  techs: Record<string, Tech>;
  lastJob?: BookedJob;
  attempt?: { errors: string[]; job?: BookedJob };
  startBefore?: string;
  dashboardBefore?: Record<string, number>;
  stats?: Record<string, number>;
  changedAt?: string;
};
const ctx = (w: CommonWorld): Ctx => ((w.data.scheduling ??= { techs: {} }) as Ctx);
const errorsOf = (r: any): string[] => (r.errors ?? []).map((e: any) => e.message);
const tech = (w: CommonWorld, label: string) => {
  const t = ctx(w).techs[label];
  if (!t) throw new Error(`Technician "${label}" was not set up in this scenario`);
  return t;
};
const LIMIT_FULL = /daily job assignment limit is full/i;

// ---------------------------------------------------------------- setup

Given('technician {string} can take {int} job(s) a day in the service area', async function (this: CommonWorld, label: string, capacity: number) {
  const api = await this.api();
  const jobType = (await api.jobTypes()).find((j) => j.name === 'Locksmith') ?? (await api.jobTypes())[0];
  const m = this.builder.teamMember().subcontractor().build();
  await api.createSubcontractor(m);
  const user = await api.userByEmailOrName(m.email);
  expect(user?.userId, `subcontractor ${m.email}`).toBeTruthy();
  this.created.userIds.push(user.userId);
  await api.updateMember(user.userId, {
    serviceAreaIds: [this.data.serviceArea!.id],
    jobTypeIds: [jobType.jobTypeId],
    preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: capacity },
  });
  const t = { userId: user.userId, name: m.fullName, email: m.email };
  ctx(this).techs[label] = t;
  this.data.technician = t;
});

/** Books a job through the API; returns errors instead of throwing so limits can be asserted. */
async function book(w: CommonWorld, label: string, daysAhead: number, hour: number, override?: boolean) {
  const api = await w.api();
  const t = tech(w, label);
  const [jobTypes, sources] = await Promise.all([api.jobTypes(), api.jobSources()]);
  const jobType = jobTypes.find((j) => j.name === 'Locksmith') ?? jobTypes[0];
  const phone = await w.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const client = w.builder.client().with({ phone }).build();
  const start = w.utils.futureSlot(daysAhead, hour);
  const end = w.utils.addHours(start, 2);
  const job = w.builder.job().with({ client, jobType: jobType.name, jobSource: sources[0].name, technician: t.name }).build();
  const input: Record<string, unknown> = {
    ...job.toApiInput(api.franchiseeId, { jobTypeId: jobType.jobTypeId, jobSourceId: sources[0].jobSourceId, techId: t.userId, serviceAreaId: w.data.serviceArea!.id }),
    schedule: { startTime: start.toISOString(), endTime: end.toISOString(), isAllDay: false, isScheduled: true },
  };
  if (override === undefined) delete input.overrideCapacity;
  else input.overrideCapacity = override;
  const r: any = await api.client.mutate('createJob', { input }, { select: 'success message job { jobId jobNumber clientId techId }', allowFailure: true });
  const created = r.payload?.job;
  if (created?.jobId) {
    w.created.jobIds.push(created.jobId);
    w.created.clientIds.push(created.clientId);
  }
  const booked = created?.jobId ? { jobId: created.jobId, jobNumber: created.jobNumber, clientId: created.clientId, techId: created.techId, start, end } : undefined;
  return { errors: errorsOf(r), job: booked, data: Object.assign(job, { id: created?.jobId, number: created?.jobNumber, start, end }) };
}

Given('technician {string} has {int} job(s) booked {int} day(s) from now', async function (this: CommonWorld, label: string, count: number, days: number) {
  for (let i = 0; i < count; i++) {
    const r = await book(this, label, days, 9 + i * 2);
    expect(r.errors, `booking job ${i + 1} for ${label}`).toEqual([]);
    ctx(this).lastJob = r.job;
    this.data.job = r.data;
  }
});

// ---------------------------------------------------------------- capacity (API)

async function forecastDay(w: CommonWorld, label: string, days: number) {
  const api = await w.api();
  const r = await api.client.query('getTechnicianDailyCapacityForecast', { franchiseeId: api.franchiseeId, techId: tech(w, label).userId, days: days + 2 }, { select: 'days { dayStart dayEnd capacity used remaining }' });
  const when = w.utils.futureSlot(days, 12).getTime();
  const day = (r.days as any[]).find((d) => new Date(d.dayStart).getTime() <= when && when < new Date(d.dayEnd).getTime());
  if (!day) throw new Error(`No capacity forecast for ${days} day(s) from now: ${JSON.stringify(r.days)}`);
  return day as { capacity: number; used: number; remaining: number };
}

Then('technician {string} should have used {int} of {int} job(s) {int} day(s) from now', async function (this: CommonWorld, label: string, used: number, capacity: number, days: number) {
  const d = await forecastDay(this, label, days);
  expect({ used: d.used, capacity: d.capacity, remaining: d.remaining }).toEqual({ used, capacity, remaining: capacity - used });
});

When(
  /^I book (?:another|a) job for technician "([^"]+)" (\d+) days? from now( with a capacity override)?$/,
  async function (this: CommonWorld, label: string, days: string, override?: string) {
    const r = await book(this, label, Number(days), 15, override ? true : undefined);
    ctx(this).attempt = { errors: r.errors, job: r.job };
    if (r.job) {
      ctx(this).lastJob = r.job;
      this.data.job = r.data;
    }
  },
);

Then('the booking should be refused because the daily limit is full', async function (this: CommonWorld) {
  const a = ctx(this).attempt!;
  expect(a.job, 'job must not be created').toBeUndefined();
  expect(a.errors.join(' | ')).toMatch(LIMIT_FULL);
});

Then('the booking should succeed', async function (this: CommonWorld) {
  const a = ctx(this).attempt!;
  expect(a.errors).toEqual([]);
  expect(a.job?.jobId).toBeTruthy();
});

When('I reassign the job to technician {string} via the API', async function (this: CommonWorld, label: string) {
  const api = await this.api();
  const r: any = await api.client.mutate('updateJob', { jobId: ctx(this).lastJob!.jobId, input: { franchiseeId: api.franchiseeId, techId: tech(this, label).userId } }, { select: 'success job { techId }', allowFailure: true });
  ctx(this).attempt = { errors: errorsOf(r) };
});

Then('the reassignment should be refused because the daily limit is full', async function (this: CommonWorld) {
  expect(ctx(this).attempt!.errors.join(' | ')).toMatch(LIMIT_FULL);
});

Then('the job should be assigned to technician {string}', async function (this: CommonWorld, label: string) {
  const api = await this.api();
  const id = ctx(this).lastJob?.jobId ?? this.data.job!.id;
  const r = await api.client.query('getJobByJobId', { jobId: id }, { select: 'job { techId }' });
  expect(r.job.techId).toBe(tech(this, label).userId);
});

// ---------------------------------------------------------------- reschedule and calendar (API)

When('I move the job to {int} days from now at {int}:00 via the API', async function (this: CommonWorld, days: number, hour: number) {
  const api = await this.api();
  const start = this.utils.futureSlot(days, hour);
  const end = this.utils.addHours(start, 2);
  await api.client.mutate('updateJob', { jobId: ctx(this).lastJob!.jobId, input: { franchiseeId: api.franchiseeId, schedule: { startTime: start.toISOString(), endTime: end.toISOString(), isAllDay: false, isScheduled: true } } }, { select: 'success' });
  Object.assign(ctx(this).lastJob!, { start, end });
});

Then("the calendar of technician {string} should show the job {int} days from now at {int}:00", async function (this: CommonWorld, label: string, days: number, hour: number) {
  const api = await this.api();
  const from = this.utils.futureSlot(0, 0);
  const to = this.utils.futureSlot(days + 1, 23);
  const r = await api.client.query('getCalendar', { franchiseeId: api.franchiseeId, filters: { startDate: from.toISOString(), endDate: to.toISOString(), techId: tech(this, label).userId } }, { select: 'events { jobId startTime techId }' });
  const event = (r.events as { jobId: string; startTime: string }[]).find((e) => e.jobId === ctx(this).lastJob!.jobId);
  expect(event, 'job on the technician calendar').toBeTruthy();
  expect(new Date(Number(event!.startTime) || event!.startTime).getTime()).toBe(this.utils.futureSlot(days, hour).getTime());
});

// ---------------------------------------------------------------- status changes, dashboard signals (API)

async function jobStats(w: CommonWorld) {
  const api = await w.api();
  const r = await api.client.query('getJobStatsByFranchisee', { franchiseeId: api.franchiseeId }, { select: 'stats { SUBMITTED IN_PROGRESS PENDING DONE_PENDING_APPROVAL ESTIMATE DONE CANCELLED }' });
  return r.stats as Record<string, number>;
}

Then('moving the job through {string} should update the job counts and the change marker each time', async function (this: CommonWorld, list: string) {
  const api = await this.api();
  const jobId = ctx(this).lastJob!.jobId;
  let previous = 'SUBMITTED';
  for (const label of list.split(',').map((s) => s.trim())) {
    const next = statusValue(label);
    const [before, markerBefore] = await Promise.all([jobStats(this), api.client.query('jobsLastChangedAt', { franchiseeId: api.franchiseeId })]);
    const r = await api.client.mutate('updateJob', { jobId, input: { franchiseeId: api.franchiseeId, jobStatus: next } }, { select: 'job { jobStatus }' });
    expect(r.job.jobStatus, `status after "${label}"`).toBe(next);
    const [after, markerAfter] = await Promise.all([jobStats(this), api.client.query('jobsLastChangedAt', { franchiseeId: api.franchiseeId })]);
    expect(after[next] - before[next], `${next} count`).toBeGreaterThanOrEqual(1);
    expect(before[previous] - after[previous], `${previous} count`).toBeGreaterThanOrEqual(1);
    expect(markerAfter, 'jobs last-changed marker').not.toBe(markerBefore);
    previous = next;
  }
});

// ---------------------------------------------------------------- jobs list (API)

async function listJobs(w: CommonWorld, args: Record<string, unknown>, select = 'total jobs { jobId jobNumber techId jobStatus createdAt schedule { startTime } }') {
  const api = await w.api();
  return api.client.query('listJobsByFranchisee', { franchiseeId: api.franchiseeId, limit: 50, ...args }, { select }) as Promise<{
    total: number;
    jobs: { jobId: string; jobNumber: number; techId: string; jobStatus: string; createdAt: string; schedule?: { startTime: string } }[];
  }>;
}

Then("listing jobs for technician {string} should return only that technician's jobs, including the new one", async function (this: CommonWorld, label: string) {
  const t = tech(this, label);
  const r = await listJobs(this, { techIds: [t.userId] });
  expect(r.jobs.map((j) => j.jobId)).toContain(ctx(this).lastJob!.jobId);
  expect(r.jobs.filter((j) => j.techId !== t.userId).map((j) => j.jobNumber)).toEqual([]);
});

Then('listing jobs scheduled {int} days from now should include the job and only jobs scheduled that day', async function (this: CommonWorld, days: number) {
  const day = this.utils.futureSlot(days, 12);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const r = await listJobs(this, { dateField: 'SCHEDULED', dateRange: { from: iso, to: iso } });
  expect(r.jobs.map((j) => j.jobId), `jobs scheduled ${iso}`).toContain(ctx(this).lastJob!.jobId);
  const outside = r.jobs.filter((j) => {
    const s = new Date(j.schedule?.startTime ?? 0);
    return s.toDateString() !== day.toDateString();
  });
  expect(outside.map((j) => `${j.jobNumber} @ ${j.schedule?.startTime}`), 'jobs outside the day').toEqual([]);
});

Then('listing jobs sorted by {string} {word} should return them in that order', async function (this: CommonWorld, field: string, direction: string) {
  const dir = direction.toUpperCase() as 'ASC' | 'DESC';
  const r = await listJobs(this, { sort: [{ field, direction: dir }] });
  const values = r.jobs.map((j: any) => Number(j[field]));
  const sorted = [...values].sort((a, b) => (dir === 'ASC' ? a - b : b - a));
  expect(values).toEqual(sorted);
});

Then("listing {string} jobs for technician {string} should return only that technician's jobs in that status", async function (this: CommonWorld, status: string, label: string) {
  const t = tech(this, label);
  const value = statusValue(status) as JobStatus;
  const r = await listJobs(this, { techIds: [t.userId], jobStatus: value });
  expect(r.total, `${status} jobs for ${label}`).toBeGreaterThan(0);
  expect(r.jobs.filter((j) => j.techId !== t.userId || j.jobStatus !== value).map((j) => j.jobNumber)).toEqual([]);
});

// ---------------------------------------------------------------- Book Job form (UI)

When('I choose the new service area and technician {string} on the job form', async function (this: CommonWorld, label: string) {
  const t = tech(this, label);
  await this.pages.jobForm.chooseServiceLocation(this.data.serviceArea!.name);
  await this.pages.jobForm.chooseTeamMember(new RegExp(`^${t.name}`));
  this.data.job!.technician = t.name;
  this.data.job!.serviceArea = this.data.serviceArea!.name;
});

When('I choose the new service area and leave Assign Team Member empty', async function (this: CommonWorld) {
  await this.pages.jobForm.chooseServiceLocation(this.data.serviceArea!.name);
  this.data.job!.serviceArea = this.data.serviceArea!.name;
  expect(await this.pages.jobForm.selectedTeamMember(), 'Assign Team Member').toMatch(/^(|Search and select a team member.*)$/);
});

When('I click Create Job', async function (this: CommonWorld) {
  await this.pages.jobForm.clickCreate();
  await this.page.waitForTimeout(3000);
  // If the app created the job anyway, register it so it is cleaned up after the scenario.
  const m = this.page.url().match(/\/jobs\/(\d+)(?:$|[/?#])/);
  if (m) {
    const job = await (await this.api()).jobByNumber(Number(m[1]));
    this.created.jobIds.push(job.jobId);
    if (job.clientId) this.created.clientIds.push(job.clientId);
    this.attach(`Job #${m[1]} was created with technician: ${job.techId || '(none)'}`, 'text/plain');
  }
});

When('I type a start date {int} days from now at {int}:00 AM', async function (this: CommonWorld, days: number, hour: number) {
  const start = this.utils.futureSlot(days, hour);
  this.data.job!.start = start;
  await this.pages.jobForm.setStart(start);
  await this.page.waitForTimeout(1000);
});

Then('the end date should follow the start date', async function (this: CommonWorld) {
  const s = await this.pages.jobForm.schedule();
  const minutes = await this.pages.jobForm.scheduleWindowMinutes();
  this.attach(`Start: ${s.startDate} ${s.startTime}\nEnd:   ${s.endDate} ${s.endTime}\nWindow: ${minutes} min`, 'text/plain');
  expect(s.endDate, 'End Date after typing the Start Date').toBe(s.startDate);
  expect(minutes, 'job window (end after start)').toBeGreaterThan(0);
});

Then('the job form should offer technician {string} with {int} job(s) left', async function (this: CommonWorld, label: string, left: number) {
  const t = tech(this, label);
  await this.pages.jobForm.chooseServiceLocation(this.data.serviceArea!.name);
  const options = await this.pages.jobForm.teamMemberOptions();
  const option = options.find((o) => o.startsWith(t.name));
  this.attach(`Option shown: ${option}`, 'text/plain');
  expect(option, `${t.name} offered`).toBeTruthy();
  expect(option!.match(TEXT.capacityHint)?.[1], `remaining jobs shown for ${t.name}`).toBe(String(left));
});

Then('the job form should warn that the daily limit is full and offer {string} and {string}', async function (this: CommonWorld, a: string, b: string) {
  const dialog = this.pages.jobForm.dailyLimitDialog;
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  for (const name of [a, b]) await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
});

Then('the daily limit warning should ask for a reason before assigning anyway', async function (this: CommonWorld) {
  const dialog = this.pages.jobForm.dailyLimitDialog;
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  const fields = await dialog.locator('textarea, input[type=text], [role=textbox]').count();
  this.attach(`Dialog text: ${(await dialog.innerText()).replace(/\s+/g, ' ')}`, 'text/plain');
  expect(fields, 'a reason field in the "Daily limit full" dialog').toBeGreaterThan(0);
});

When('I enter the override reason {string} and choose {string}', async function (this: CommonWorld, reason: string, button: string) {
  const dialog = this.pages.jobForm.dailyLimitDialog;
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  // Keep the job create/update requests so the reason can be checked in the payload.
  const sent: string[] = [];
  (this.data as any).jobRequests = sent;
  this.page.on('request', (r) => {
    const body = r.postData() ?? '';
    if (/mutation[\s\S]*(createJob|updateJob|assign)/i.test(body)) sent.push(body);
  });
  await dialog.locator('textarea, input[type=text], [role=textbox]').first().fill(reason);
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog).toBeHidden();
});

Then('the create-job request should send the override reason {string}', async function (this: CommonWorld, reason: string) {
  const sent: string[] = (this.data as any).jobRequests ?? [];
  const vars = sent.map((b) => { try { return JSON.stringify(JSON.parse(b).variables); } catch { return b; } });
  this.attach(`Job requests after "Assign anyway":\n${vars.join('\n') || '(none)'}`, 'text/plain');
  expect(vars.some((v) => v.includes(reason)), 'override reason in the create/update job request').toBe(true);
});

Then('the job should keep the override reason {string}', async function (this: CommonWorld, reason: string) {
  const api = await this.api();
  const job = await api.jobByNumber(this.data.job!.number!);
  const apiHas = JSON.stringify(job).includes(reason);
  await this.pages.jobDetail.openByNumber(this.data.job!.number!);
  await this.network.waitForIdle(this.page);
  await this.page.waitForTimeout(2000);
  const pageHas = (await this.page.locator('main').last().innerText()).includes(reason);
  this.attach(JSON.stringify({ reasonInJobApi: apiHas, reasonOnJobPage: pageHas, overrideFields: Object.fromEntries(Object.entries(job).filter(([k]) => /override|reason|capacity/i.test(k))) }, null, 2), 'application/json');
  expect(apiHas || pageHas, 'override reason saved with the job (job API or job page)').toBe(true);
});

// Caption shown in the screen recording (evidence only; plain string so it runs in the page as-is).
async function caption(w: CommonWorld, text: string, ms = 0) {
  const js = `(function(t){var e=document.getElementById('__qa_caption');if(!e){e=document.createElement('div');e.id='__qa_caption';document.body.appendChild(e);}
    e.setAttribute('style','position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;font:600 16px system-ui;padding:10px 18px;border-radius:8px;pointer-events:none;max-width:900px;text-align:center');
    e.textContent=t;e.style.display=t?'block':'none';})(${JSON.stringify(text)})`;
  await w.page.evaluate(js).catch(() => undefined);
  if (ms && w.evidence) await w.page.waitForTimeout(ms);
}

When('I leave the override reason empty and choose {string}', async function (this: CommonWorld, button: string) {
  const dialog = this.pages.jobForm.dailyLimitDialog;
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  const reason = dialog.locator('textarea, input[type=text], [role=textbox]').first();
  const assign = dialog.getByRole('button', { name: button, exact: true });
  const label = (await dialog.innerText()).replace(/\s+/g, ' ');
  const empty = (await reason.count()) ? (await reason.inputValue()) === '' : true;
  const enabled = await assign.isEnabled();
  await caption(this, `"Daily limit full": the Reason box is empty and "${button}" is ${enabled ? 'enabled' : 'disabled'}`, 3500);
  if (enabled) {
    await caption(this, `Clicking "${button}" with no reason`, 1500);
    await assign.click();
    await this.page.waitForTimeout(1000);
  }
  const stillOpen = await dialog.isVisible();
  const ctx = this.data as any;
  ctx.overrideCheck = { label, empty, enabled, stillOpen };
  if (!stillOpen) await caption(this, `The dialog closed and the full technician was assigned without a reason`, 3500);
});

When('I create the job if the form allows it', async function (this: CommonWorld) {
  const ctx = this.data as any;
  if (ctx.overrideCheck?.stillOpen) return; // the override was refused, nothing to create
  await caption(this, 'Creating the job', 1000);
  const number = await this.pages.jobForm.submit();
  this.data.job!.number = number;
  const api = await this.api();
  const job = await api.jobByNumber(number);
  this.data.job!.id = job.jobId;
  this.created.jobIds.push(job.jobId);
  if (job.clientId) this.created.clientIds.push(job.clientId);
  ctx.overrideJob = job;
  await caption(this, `Job #${number} was created for the full technician with no override reason`, 3500);
});

Then('assigning anyway should have required a reason', async function (this: CommonWorld) {
  const ctx = this.data as any;
  const c = ctx.overrideCheck ?? {};
  const job = ctx.overrideJob;
  const saved = job ? { jobNumber: job.jobNumber, techId: job.techId, capacityOverrideReason: job.capacityOverrideReason ?? null } : null;
  this.attach(`Dialog: ${c.label}\nReason empty: ${c.empty}; "Assign anyway" enabled: ${c.enabled}; dialog still open after clicking: ${c.stillOpen}\nJob saved: ${JSON.stringify(saved)}`, 'text/plain');
  await caption(this, '');
  expect(c.stillOpen, '"Assign anyway" with an empty reason should be refused (SCRUM-287: "override needs a reason")').toBe(true);
});

// Agreed behaviour after SCRUM-442: the reason box is labelled "Reason (optional)"; an empty reason
// still books the job, and nothing is stored as the override reason.
Then('the override reason should be optional and the job booked with no reason stored', async function (this: CommonWorld) {
  const ctx = this.data as any;
  const c = ctx.overrideCheck ?? {};
  const job = ctx.overrideJob;
  this.attach(`Dialog: ${c.label}\n"Assign anyway" enabled with an empty reason: ${c.enabled}; dialog closed: ${!c.stillOpen}\nJob: ${JSON.stringify(job ? { jobNumber: job.jobNumber, capacityOverrideReason: job.capacityOverrideReason ?? null } : null)}`, 'text/plain');
  await caption(this, '');
  expect(c.label, 'the reason box should be labelled as optional').toMatch(/Reason \(optional\)/i);
  expect(c.enabled && !c.stillOpen, '"Assign anyway" should work with an empty reason').toBe(true);
  expect(job?.jobNumber, 'the job should have been created').toBeTruthy();
  expect(job.capacityOverrideReason ?? '', 'no override reason should be stored').toBe('');
});

When('I choose {string} in the daily limit warning', async function (this: CommonWorld, button: string) {
  const dialog = this.pages.jobForm.dailyLimitDialog;
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog).toBeHidden();
});

Then('technician {string} should not be assigned on the job form', async function (this: CommonWorld, label: string) {
  expect(await this.pages.jobForm.selectedTeamMember()).not.toContain(tech(this, label).name);
});

Then('the job should be booked for technician {string} beyond their daily limit for tomorrow', async function (this: CommonWorld, label: string) {
  const api = await this.api();
  const job = await api.jobByNumber(this.data.job!.number!);
  expect(job.techId).toBe(tech(this, label).userId);
  const d = await forecastDay(this, label, 1);
  expect(d.remaining, `remaining capacity tomorrow (${d.used} of ${d.capacity} used)`).toBeLessThan(0);
});

Then('the saved job should match everything entered on the form', async function (this: CommonWorld) {
  const job = this.data.job!;
  const r = await (await this.api()).client.query(
    'getJobByJobNumber',
    { jobNumber: job.number },
    { select: 'job { jobStatus description jobType { name } jobSource { name } tech { firstName lastName } serviceArea { name } schedule { startTime endTime } address { addressLine city postalCode } client { firstName lastName phone { phoneNumber } } }' },
  );
  const saved = r.job;
  const minute = (s: string) => new Date(Number(s) || s).toISOString().slice(0, 16);
  expect({
    status: saved.jobStatus,
    description: saved.description,
    jobType: saved.jobType?.name,
    jobSource: saved.jobSource?.name,
    tech: `${saved.tech?.firstName} ${saved.tech?.lastName}`,
    serviceArea: saved.serviceArea?.name,
    start: minute(saved.schedule.startTime),
    end: minute(saved.schedule.endTime),
    client: `${saved.client?.firstName} ${saved.client?.lastName}`,
    phone: this.utils.digits(saved.client?.phone?.phoneNumber ?? '').slice(-10),
    postalCode: saved.address?.postalCode,
  }).toEqual({
    status: 'SUBMITTED',
    description: job.description,
    jobType: job.jobType,
    jobSource: job.jobSource,
    tech: job.technician,
    serviceArea: job.serviceArea,
    start: job.start.toISOString().slice(0, 16),
    end: job.end.toISOString().slice(0, 16),
    client: `${job.client.firstName} ${job.client.lastName}`,
    phone: this.utils.digits(job.client.phone).slice(-10),
    postalCode: job.client.address.postalCode,
  });
});

// ---------------------------------------------------------------- schedule (UI)

const daysFromToday = (d: Date) => {
  const a = new Date();
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
};

Then('the job should appear in the {string} view on its day with its time window', async function (this: CommonWorld, view: 'Day' | 'Week' | 'Month') {
  const job = this.data.job!;
  const schedule = this.pages.schedule;
  await schedule.setView(view);
  if (view === 'Day') await schedule.stepFromToday(daysFromToday(job.start));
  else await schedule.stepFromToday(0);
  const card = await schedule.findJob(job.number!, view === 'Day' ? 0 : 2);
  this.attach(`View ${view}, range "${await schedule.visibleRange()}"`, 'text/plain');
  expect(card, `job #${job.number} in the ${view} view`).toBeTruthy();
  if (view !== 'Month') {
    const label = await schedule.jobCardLabel(job.number!);
    expect(label).toContain(`${this.utils.uiTime(job.start)}${TEXT.timeRangeSeparator}${this.utils.uiTime(job.end)}`);
  }
});

When('I drag the job {int} hours later on the schedule', async function (this: CommonWorld, hours: number) {
  const job = this.data.job!;
  const api = await this.api();
  ctx(this).startBefore = (await api.client.query('getJobByJobId', { jobId: job.id }, { select: 'job { schedule { startTime } }' })).job.schedule.startTime;
  const schedule = this.pages.schedule;
  await schedule.setView('Day');
  await schedule.stepFromToday(daysFromToday(job.start));
  expect(await schedule.findJob(job.number!, 0), `job #${job.number} in the Day view`).toBeTruthy();
  await schedule.dragJob(job.number!, hours, (job.end.getTime() - job.start.getTime()) / 3_600_000);
  const confirm = this.page.getByRole('alertdialog').or(this.page.getByRole('dialog')).first();
  if (await confirm.isVisible().catch(() => false)) {
    this.attach(`Confirmation shown: ${(await confirm.innerText()).replace(/\s+/g, ' ')}`, 'text/plain');
    await confirm.getByRole('button', { name: /confirm|save|move|reschedule|yes|ok/i }).last().click();
  }
});

Then('the job should start {int} hours later than before', async function (this: CommonWorld, hours: number) {
  const api = await this.api();
  const before = new Date(Number(ctx(this).startBefore) || ctx(this).startBefore!).getTime();
  await expect
    .poll(async () => {
      const s = (await api.client.query('getJobByJobId', { jobId: this.data.job!.id }, { select: 'job { schedule { startTime } }' })).job.schedule.startTime;
      return (new Date(Number(s) || s).getTime() - before) / 3_600_000;
    }, { timeout: 15_000, message: 'hours the job moved' })
    .toBe(hours);
});

Then("filtering the schedule by technician {string} should show only that technician's jobs", async function (this: CommonWorld, label: string) {
  const t = tech(this, label);
  const schedule = this.pages.schedule;
  await schedule.setView('Week');
  await schedule.stepFromToday(0);
  await schedule.filterTechnician(t.name);
  if (!(await schedule.findJob(this.data.job!.number!, 2))) throw new Error(`Job #${this.data.job!.number} not shown after filtering by ${t.name}`);
  const visible = await schedule.visibleJobNumbers();
  const theirs = new Set((await listJobs(this, { techIds: [t.userId] }, 'jobs { jobNumber }')).jobs.map((j) => j.jobNumber));
  expect(visible.filter((n) => !theirs.has(n)), `jobs of other technicians shown`).toEqual([]);
});

// ---------------------------------------------------------------- job page reassignment (UI)

When('I reassign the job to technician {string} on the job page', async function (this: CommonWorld, label: string) {
  await this.pages.jobDetail.openByNumber(this.data.job!.number!);
  await this.pages.jobDetail.chooseTech(new RegExp(`^${tech(this, label).name}`));
  // A full technician brings up the daily-limit warning instead; leave it for the next step.
  if (await this.page.getByRole('alertdialog', { name: 'Daily limit full' }).isVisible().catch(() => false)) return;
  await this.pages.jobDetail.saveIfNeeded();
});

Then('the job page should warn that the daily limit is full', async function (this: CommonWorld) {
  await expect(this.page.getByRole('alertdialog', { name: 'Daily limit full' })).toBeVisible({ timeout: 15_000 });
});

// ---------------------------------------------------------------- dashboard live update (UI, SCRUM-300)

async function dashboardJobStatus(w: CommonWorld) {
  const text = (await w.page.locator('main main').first().innerText()).replace(/\s+/g, ' ');
  const part = text.slice(text.indexOf('Job Status'));
  const n = (label: string) => Number(part.match(new RegExp(`${label} (\\d+)`))?.[1] ?? NaN);
  return { Submitted: n('Submitted'), 'In Progress': n('In Progress'), Pending: n('Pending'), Done: n('Done'), Cancelled: n('Cancelled') };
}

When('I note the Job Status counts on the dashboard', async function (this: CommonWorld) {
  await this.pages.shell.navigate('Home');
  await expect(this.page.getByText('Job Status', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  // Count by creation time so the job created for this scenario is included.
  const field = this.page.locator('main main').first().getByRole('combobox').filter({ hasText: /^By Time / }).first();
  if ((await field.innerText()).trim() !== 'By Time Created') {
    await field.click();
    await this.page.getByRole('option', { name: 'By Time Created', exact: true }).click();
  }
  await this.network.waitForIdle(this.page);
  ctx(this).dashboardBefore = await dashboardJobStatus(this);
  this.attach(`Dashboard before: ${JSON.stringify(ctx(this).dashboardBefore)}`, 'text/plain');
});

When('the job is moved to {string} from another session', async function (this: CommonWorld, status: string) {
  await (await this.api()).setJobStatus(this.data.job!.id!, statusValue(status) as JobStatus);
});

Then('the dashboard Job Status should show the job as {string} within {int} seconds without a refresh', async function (this: CommonWorld, status: string, seconds: number) {
  const before = ctx(this).dashboardBefore!;
  const key = status as keyof typeof before;
  let live: Record<string, number> = before;
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    live = await dashboardJobStatus(this);
    if (live[key] === before[key] + 1) break;
    await this.page.waitForTimeout(1000);
  }
  this.attach(`Dashboard after ${seconds}s without refresh: ${JSON.stringify(live)}`, 'text/plain');
  if (live[key] !== before[key] + 1) {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Job Status', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await this.network.waitForIdle(this.page);
    this.attach(`Dashboard after a manual refresh: ${JSON.stringify(await dashboardJobStatus(this))}`, 'text/plain');
  }
  expect(live[key], `"${status}" count on the dashboard ${seconds}s after the change, without refreshing`).toBe(before[key] + 1);
});

// ---------------------------------------------------------------- jobs list (UI)

Then('sorting the jobs list by {string} should order it ascending, then descending', async function (this: CommonWorld, header: string) {
  const jobs = this.pages.jobs;
  const read = async () => (await jobs.column(header)).map((v) => Number(v.replace(/\D/g, ''))).filter((v) => !Number.isNaN(v));
  await jobs.sortBy(header, 'Asc');
  const asc = await read();
  expect(asc, `${header} ascending`).toEqual([...asc].sort((a, b) => a - b));
  await jobs.sortBy(header, 'Desc');
  const desc = await read();
  expect(desc, `${header} descending`).toEqual([...desc].sort((a, b) => b - a));
  expect(asc[0], 'order changed between clicks').not.toBe(desc[0]);
});

Then('filtering the jobs list to {string} {string} should list the new job', async function (this: CommonWorld, range: string, field: string) {
  const jobs = this.pages.jobs;
  await jobs.setDateRange(range, field as any);
  await jobs.search(String(this.data.job!.number));
  await expect(jobs.jobRow(this.data.job!.number!)).toHaveCount(1);
});

Then("filtering the jobs list by technician {string} should list only that technician's jobs", async function (this: CommonWorld, label: string) {
  const t = tech(this, label);
  const jobs = this.pages.jobs;
  await jobs.filterBy(t.name);
  await expect(jobs.jobRow(this.data.job!.number!)).toHaveCount(1, { timeout: 15_000 });
  const techs = await jobs.column('Tech');
  expect(techs.filter((v) => v && !v.includes(t.name)), 'rows for other technicians').toEqual([]);
});
