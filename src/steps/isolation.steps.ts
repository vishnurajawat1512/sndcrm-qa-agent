import { Given, Then, When, type DataTable } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { credentials, ENV, type IsolationTenantKey } from '../../config/env';
import { statusValue } from '../api/sndApi';
import { LA_ZIPS } from '../support/payloadBuilder';
import type { CommonWorld, IsolationTenantData } from '../support/commonWorld';
import { isolationRoleLabel, polygonCoordinates, validateIsolationEnvironment } from '../support/isolation';
import { saveAuthStorage, saveFranchiseeId } from '../support/session';

type BrowserIdentity = 'admin' | 'shared';

/** These steps repeat a UI flow in both tenants, so they need more than the default step timeout. */
export const MULTI_TENANT_UI = { timeout: 300_000 };

export function isolationTenants(world: CommonWorld) {
  const tenants = world.data.isolation?.tenants;
  const a = tenants?.A;
  const b = tenants?.B;
  if (!a || !b) throw new Error('Initialize the A/B isolation fixtures before using tenant-scoped steps');
  return { A: a, B: b };
}

export function tenantFor(world: CommonWorld, key: IsolationTenantKey) {
  const tenant = world.data.isolation?.tenants[key];
  if (!tenant) throw new Error(`Isolation tenant ${key} is not initialized`);
  return tenant;
}

export async function switchTenant(world: CommonWorld, targetKey: IsolationTenantKey, identity: BrowserIdentity) {
  const tenants = isolationTenants(world);
  const currentId = world.pages.shell.franchiseeFromUrl();
  const currentKey = (['A', 'B'] as const).find((key) => tenants[key].id === currentId);
  if (!currentKey) throw new Error(`Current browser franchisee ${currentId} is not configured as isolation tenant A or B`);

  const current = tenants[currentKey];
  const target = tenants[targetKey];
  const currentRole = identity === 'admin' ? 'admin' : current.role;
  const targetRole = identity === 'admin' ? 'admin' : target.role;
  if (current.id !== target.id) {
    await world.pages.shell.switchFranchisee(
      current.name,
      isolationRoleLabel(currentRole),
      target.name,
      isolationRoleLabel(targetRole),
      target.id,
    );
  } else {
    await world.pages.shell.expectSelectedFranchisee(target.name, isolationRoleLabel(targetRole));
  }
  world.franchiseeId = target.id;
  world.role = targetRole;
}

function assertRoleRow(tenant: IsolationTenantData, actual: string, context: string) {
  expect(actual.trim(), `${context}: configured role for tenant ${tenant.key}`).toBe(isolationRoleLabel(tenant.role));
}

async function createServiceAreaThroughMap(world: CommonWorld, key: IsolationTenantKey, zip: string) {
  const tenant = tenantFor(world, key);
  const zipData = LA_ZIPS.find((candidate) => candidate.postalCode === zip);
  expect(zipData, `ZIP ${zip} must have fixture coordinates`).toBeTruthy();
  await switchTenant(world, key, 'admin');

  const serviceArea = world.builder.serviceArea().with({
    name: world.utils.uniqueName(`Isolation ${key} Area`),
    zipcodes: [zipData!],
    zipsToRemove: [],
  }).build();
  const areas = world.pages.serviceAreas;
  const form = world.pages.serviceAreaForm;
  await areas.open();
  await areas.startAdd();
  await form.waitForReady();
  await form.setName(serviceArea.name);
  await form.searchZip(zip);
  await expect(await form.$(form.el.timezoneSelect)).toContainText(ENV.defaultTimezone);
  await expect(await form.$(form.el.timezoneSelect)).toBeDisabled();
  await form.chooseColor(serviceArea.color);
  await form.drawArea();
  const extractedZips = await form.extractZipCodes();
  expect(extractedZips, `The map boundary for tenant ${key} should include ZIP ${zip}`).toContain(zip);
  await form.submit();
  await form.expectSaved();

  const api = await world.apiForFranchisee('admin', tenant.id);
  const saved = await api.serviceAreaByName(serviceArea.name);
  expect(saved, `Service area ${serviceArea.name} should be saved in tenant ${key}`).toBeTruthy();
  const id = saved.serviceAreaId as string;
  if (!id) throw new Error(`Service area ${serviceArea.name} did not return a serviceAreaId`);
  tenant.serviceArea = Object.assign(serviceArea, { id, extractedZips });
  world.created.tenantResources.push({ type: 'serviceArea', id, franchiseeId: tenant.id });
  world.memory.addEdge(world.scenarioId, `data:${id}`, 'CREATED');
}

async function assertServiceAreasIsolated(world: CommonWorld, zip: string) {
  const tenants = isolationTenants(world);
  for (const key of ['A', 'B'] as const) {
    const tenant = tenants[key];
    const other = tenants[key === 'A' ? 'B' : 'A'];
    const ownArea = tenant.serviceArea;
    const otherArea = other.serviceArea;
    if (!ownArea?.id || !otherArea?.id) throw new Error(`Both service areas are required before asserting tenant ${key}`);

    const api = await world.apiForFranchisee('admin', tenant.id);
    const saved = await api.serviceAreaByName(ownArea.name);
    expect(saved?.serviceAreaId).toBe(ownArea.id);
    expect((saved?.zipcodes ?? []).map((entry: { postal_code: string }) => entry.postal_code)).toContain(zip);
    expect(saved?.geoFenceType).toBe('polygon');
    const geometry = await api.serviceAreaGeometry(ownArea.name);
    const points = polygonCoordinates((geometry ?? {}) as Record<string, unknown>);
    expect(points.length, `Tenant ${key} polygon must contain at least four coordinates`).toBeGreaterThanOrEqual(4);
    expect(new Set(points.map((point) => `${point.lat},${point.lng}`)).size).toBeGreaterThanOrEqual(4);
    expect(await api.serviceAreaByName(otherArea.name), `Tenant ${key} must not resolve the other tenant's service area`).toBeUndefined();

    await switchTenant(world, key, 'admin');
    await world.pages.serviceAreas.open();
    await world.pages.serviceAreas.search(ownArea.name);
    await expect(world.pages.serviceAreas.tableRows.filter({ hasText: ownArea.name })).toHaveCount(1);
    await world.pages.serviceAreas.search(otherArea.name);
    await expect(world.pages.serviceAreas.tableRows.filter({ hasText: otherArea.name })).toHaveCount(0);
  }
}

async function createSubcontractor(world: CommonWorld, key: IsolationTenantKey) {
  const tenant = tenantFor(world, key);
  const serviceArea = tenant.serviceArea;
  if (!serviceArea?.id) throw new Error(`Create tenant ${key}'s service area before adding its subcontractor`);
  await switchTenant(world, key, 'admin');

  const member = world.builder.teamMember().subcontractor().build();
  await world.pages.team.open();
  await world.pages.team.invite(member);
  const api = await world.apiForFranchisee('admin', tenant.id);
  const user = await api.userByEmailOrName(member.email);
  expect(user, `Subcontractor ${member.email} should be returned by tenant ${key}'s team API`).toBeTruthy();
  const userId = user.userId as string;
  if (!userId) throw new Error(`Subcontractor ${member.email} did not return a userId`);
  world.created.tenantResources.push({ type: 'user', id: userId, franchiseeId: tenant.id });

  const jobTypes = await api.jobTypes();
  const jobType = jobTypes.find((candidate) => candidate.name === 'Locksmith') ?? jobTypes[0];
  if (!jobType) throw new Error(`Tenant ${key} has no job types available for subcontractor assignment`);
  await api.updateMember(userId, {
    serviceAreaIds: [serviceArea.id],
    jobTypeIds: [jobType.jobTypeId],
    preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: 10 },
  });
  const assignedUser = await api.userByEmailOrName(member.email);
  expect(assignedUser.serviceAreaIds).toContain(serviceArea.id);
  expect(assignedUser.jobTypeIds).toContain(jobType.jobTypeId);
  tenant.member = Object.assign(member, { userId });
  tenant.jobType = jobType;
  tenant.jobSource = (await api.jobSources())[0];
  expect(tenant.jobSource, `Tenant ${key} must have at least one job source`).toBeTruthy();
}

Given('the shared isolation franchisees are configured', function (this: CommonWorld) {
  const configured = validateIsolationEnvironment();
  this.data.isolation = {
    tenants: {
      A: { key: 'A', ...configured.A },
      B: { key: 'B', ...configured.B },
    },
  };
});

When('I create a service area around ZIP code {string} in both franchisees', MULTI_TENANT_UI, async function (this: CommonWorld, zip: string) {
  await createServiceAreaThroughMap(this, 'A', zip);
  await createServiceAreaThroughMap(this, 'B', zip);
});

Then('each franchisee should see only its own service area and valid polygon boundary for ZIP {string}', MULTI_TENANT_UI, async function (this: CommonWorld, zip: string) {
  await assertServiceAreasIsolated(this, zip);
});

Given('both franchisees have a service area drawn around ZIP code {string}', MULTI_TENANT_UI, async function (this: CommonWorld, zip: string) {
  await createServiceAreaThroughMap(this, 'A', zip);
  await createServiceAreaThroughMap(this, 'B', zip);
});

Given('each franchisee has an assignable subcontractor in that service area', MULTI_TENANT_UI, async function (this: CommonWorld) {
  await createSubcontractor(this, 'A');
  await createSubcontractor(this, 'B');
});

Given('an unused shared caller number is selected for both franchisees', async function (this: CommonWorld) {
  const tenants = isolationTenants(this);
  const apis = await Promise.all(
    (['A', 'B'] as const).map((key) => this.apiForFranchisee(tenants[key].role, tenants[key].id)),
  );
  this.data.isolation!.sharedPhone = await this.utils.uniquePhone(async (phone) => {
    const availability = await Promise.all(apis.map((api) => api.isPhoneUnused(phone)));
    return availability.every(Boolean);
  });
});

When('the shared user creates a client and assigned job in each franchisee:', async function (this: CommonWorld, table: DataTable) {
  const tenants = isolationTenants(this);
  const phone = this.data.isolation?.sharedPhone;
  if (!phone) throw new Error('Select one unused shared caller number before creating tenant clients');

  for (const row of table.hashes()) {
    const key = row.tenant as IsolationTenantKey;
    const tenant = tenants[key];
    if (!tenant || (key !== 'A' && key !== 'B')) throw new Error(`Unexpected isolation tenant "${row.tenant}"`);
    assertRoleRow(tenant, row.role, 'Shared user setup');
    if (!tenant.serviceArea?.id || !tenant.member?.userId || !tenant.jobType || !tenant.jobSource) {
      throw new Error(`Tenant ${key} is missing its service area, subcontractor, job type, or job source`);
    }

    const api = await this.apiForFranchisee(tenant.role, tenant.id);
    const marker = this.utils.uniqueName(`Tenant${key} SharedCaller`);
    const client = this.builder.client().with({
      firstName: marker,
      lastName: 'Isolation',
      companyName: marker,
      phone,
    }).build();
    const clientResult = await api.createClient(client, tenant.serviceArea.id);
    const clientId = clientResult.client.clientId as string;
    if (!clientId) throw new Error(`Tenant ${key} client creation did not return a clientId`);
    tenant.client = Object.assign(client, { id: clientId, marker });
    this.created.tenantResources.push({ type: 'client', id: clientId, franchiseeId: tenant.id });

    const job = this.builder.job().with({
      client,
      jobType: tenant.jobType.name,
      jobSource: tenant.jobSource.name,
      description: `${marker} inbound caller job`,
      technician: tenant.member.fullName,
      serviceArea: tenant.serviceArea.name,
    }).build();
    const createdJob = await api.createJob(job, {
      clientId,
      jobTypeId: tenant.jobType.jobTypeId,
      jobSourceId: tenant.jobSource.jobSourceId,
      techId: tenant.member.userId,
      serviceAreaId: tenant.serviceArea.id,
    });
    if (!createdJob.jobId) throw new Error(`Tenant ${key} job creation did not return a jobId`);
    tenant.job = Object.assign(job, { id: createdJob.jobId, number: createdJob.jobNumber, clientId: createdJob.clientId });
    this.created.tenantResources.push({ type: 'job', id: createdJob.jobId, franchiseeId: tenant.id });
  }
});

Then('the API should return separate tenant-owned clients and jobs for the shared number', async function (this: CommonWorld) {
  const tenants = isolationTenants(this);
  const { A, B } = tenants;
  if (!A.client?.id || !B.client?.id || !A.job?.id || !B.job?.id || !this.data.isolation?.sharedPhone) {
    throw new Error('Both clients and jobs must exist before isolation assertions');
  }
  expect(A.client.id).not.toBe(B.client.id);
  expect(A.job.id).not.toBe(B.job.id);
  expect(A.client.phone).toBe(B.client.phone);
  expect(A.client.phone).toBe(this.data.isolation.sharedPhone);
  expect(A.job.clientId).toBe(A.client.id);
  expect(B.job.clientId).toBe(B.client.id);

  for (const key of ['A', 'B'] as const) {
    const tenant = tenants[key];
    const other = tenants[key === 'A' ? 'B' : 'A'];
    const api = await this.apiForFranchisee(tenant.role, tenant.id);
    const ownClient = await api.clientByPhone(this.data.isolation.sharedPhone);
    expect(ownClient?.clientId, `Tenant ${key} must resolve its own client for the shared number`).toBe(tenant.client!.id);
    expect(ownClient?.firstName).toBe(tenant.client!.firstName);
    const foreignSearch = await api.clients(other.client!.marker);
    expect(foreignSearch.filter((client: { clientId: string }) => client.clientId === other.client!.id)).toHaveLength(0);

    const jobs = await api.jobs({ limit: 100 });
    const ownJob = jobs.jobs.find((job: { jobId: string }) => job.jobId === tenant.job!.id);
    expect(ownJob, `Tenant ${key} must list its own job`).toBeTruthy();
    expect(jobs.jobs.some((job: { jobId: string }) => job.jobId === other.job!.id)).toBe(false);
  }
});

When('I sign into staging as the shared franchisee user', async function (this: CommonWorld) {
  const tenants = isolationTenants(this);
  const { email, password } = credentials('dispatch');
  await this.page.evaluate(() => localStorage.clear());
  await this.page.goto(`${ENV.baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  const status = await this.pages.login.login(email, password);
  expect(status, 'Shared-user staging login response').toBe(200);
  await this.pages.login.expectLoggedIn();
  this.role = 'dispatch';
  this.franchiseeId = this.pages.shell.franchiseeFromUrl();
  expect(this.franchiseeId).toBe(tenants.A.id);
  await this.pages.shell.waitForReady();
  await this.pages.shell.expectSelectedFranchisee(tenants.A.name, isolationRoleLabel(tenants.A.role));
  await saveAuthStorage(this.context, 'dispatch');
  saveFranchiseeId('dispatch', tenants.A.id);
});

Then("each tenant's client and job lists should contain only its own markers", MULTI_TENANT_UI, async function (this: CommonWorld) {
  const tenants = isolationTenants(this);
  for (const key of ['A', 'B'] as const) {
    const tenant = tenants[key];
    const other = tenants[key === 'A' ? 'B' : 'A'];
    if (!tenant.client?.marker || !other.client?.marker || !tenant.job?.number || !other.job?.number) {
      throw new Error(`Tenant ${key} client and job markers are required for UI assertions`);
    }
    await switchTenant(this, key, 'shared');

    const clients = this.pages.clients;
    await clients.open();
    await clients.search(tenant.client.marker);
    await expect(clients.tableRows.filter({ hasText: tenant.client.marker })).toHaveCount(1);
    await clients.search(other.client.marker);
    await expect(clients.tableRows.filter({ hasText: other.client.marker })).toHaveCount(0);

    const jobs = this.pages.jobs;
    await jobs.open();
    await jobs.search(String(tenant.job.number));
    const ownJobRow = jobs.jobRow(tenant.job.number);
    await expect(ownJobRow).toHaveCount(1);
    await expect(ownJobRow).toContainText(tenant.client.marker);
    await jobs.search(String(other.job.number));
    await expect(jobs.tableRows.filter({ hasText: other.client.marker })).toHaveCount(0);
  }
});

When("the shared user moves each job through its role's statuses:", MULTI_TENANT_UI, async function (this: CommonWorld, table: DataTable) {
  const tenants = isolationTenants(this);
  for (const row of table.hashes()) {
    const key = row.tenant as IsolationTenantKey;
    if (key !== 'A' && key !== 'B') throw new Error(`Unexpected isolation tenant "${row.tenant}"`);
    const tenant = tenants[key];
    assertRoleRow(tenant, row.role, 'Job status changes');
    const job = tenant.job;
    if (!job?.number || !job.client || !job.technician) throw new Error(`Tenant ${key} job fixture is incomplete`);
    await switchTenant(this, key, 'shared');
    await this.pages.jobDetail.openByNumber(job.number);
    const review = await this.pages.jobDetail.review();
    expect(review.status).toBe('Submitted');
    expect(review.heading).toContain(job.client.firstName);
    expect(this.utils.digits(review.phone)).toBe(this.utils.digits(this.data.isolation?.sharedPhone ?? ''));
    expect(review.tech).toContain(job.technician);

    const api = await this.apiForFranchisee(tenant.role, tenant.id);
    for (const status of [row['progress status'], row['final status']]) {
      await this.pages.jobDetail.changeStatus(status);
      const persisted = await api.jobByNumber(job.number);
      expect(persisted.jobId).toBe(job.id);
      expect(persisted.jobStatus, `Tenant ${key} API status after selecting "${status}"`).toBe(statusValue(status));
    }

    const blocked = row['not selectable']?.trim();
    if (blocked) {
      expect(await this.pages.jobDetail.isStatusSelectable(blocked), `${row.role} in tenant ${key} must not be able to select "${blocked}"`).toBe(false);
      expect((await api.jobByNumber(job.number)).jobStatus).toBe(statusValue(row['final status']));
    }
  }
});

When('the franchisee admin of tenant {string} approves its job as {string}', async function (this: CommonWorld, key: string, status: string) {
  if (key !== 'A' && key !== 'B') throw new Error(`Unexpected isolation tenant "${key}"`);
  const tenant = tenantFor(this, key);
  if (!tenant.job?.id || !tenant.job.number) throw new Error(`Tenant ${key} job is required before approval`);
  const admin = await this.apiForFranchisee('admin', tenant.id);
  expect((await admin.jobByNumber(tenant.job.number)).jobStatus, `Tenant ${key} job must be awaiting approval`).toBe('DONE_PENDING_APPROVAL');
  await admin.setJobStatus(tenant.job.id, statusValue(status));
  expect((await admin.jobByNumber(tenant.job.number)).jobStatus).toBe(statusValue(status));
});

Then('each job should be {string} only in its owning franchisee', async function (this: CommonWorld, finalStatus: string) {
  if (finalStatus !== 'Done') throw new Error(`Unsupported expected final isolation status "${finalStatus}"`);
  const tenants = isolationTenants(this);
  for (const key of ['A', 'B'] as const) {
    const tenant = tenants[key];
    const other = tenants[key === 'A' ? 'B' : 'A'];
    if (!tenant.job?.id || !tenant.job.number || !other.job?.id || !other.job.number) throw new Error(`Tenant ${key} job IDs and numbers are required`);
    const api = await this.apiForFranchisee(tenant.role, tenant.id);
    const ownJob = await api.jobByNumber(tenant.job.number);
    expect(ownJob.jobId).toBe(tenant.job.id);
    expect(ownJob.jobStatus).toBe('DONE');
    const foreignJob = await api.jobByNumber(other.job.number);
    expect(foreignJob?.jobId).not.toBe(other.job.id);
  }
});
