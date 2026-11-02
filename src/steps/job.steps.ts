import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV } from '../../config/env';
import { statusValue } from '../api/sndApi';
import type { CommonWorld } from '../support/commonWorld';

When('I enter a new client with a unique mobile number on the job form', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  this.data.job = this.builder.job().with({ client: this.builder.client().with({ phone }).build() }).build();
  await this.pages.jobForm.fillNewClient(this.data.job);
});

When('I search and select the existing client on the job form', async function (this: CommonWorld) {
  const existing = this.data.existingClient as { firstName: string; phone: string };
  this.data.job = this.builder.job().with({ client: this.data.existingClient as any }).build();
  await this.pages.jobForm.selectExistingClient(existing.firstName, new RegExp(existing.firstName));
});

Then('the client details on the job form should be pre-filled', async function (this: CommonWorld) {
  const existing = this.data.existingClient as { firstName: string; phone: string };
  const form = this.pages.jobForm;
  await form.expectValue(form.el.firstNameInput, existing.firstName);
  expect(this.utils.digits(await form.value(form.el.phoneInput))).toContain(existing.phone);
});

When('I choose job type {string} and the first job source', async function (this: CommonWorld, jobType: string) {
  const api = await this.api();
  const source = (await api.jobSources())[0].name;
  this.data.job!.jobType = jobType;
  this.data.job!.jobSource = source;
  await this.pages.jobForm.chooseJobType(jobType);
  await this.pages.jobForm.chooseJobSource(source);
});

When('I choose job type {string}', async function (this: CommonWorld, jobType: string) {
  await this.pages.jobForm.chooseJobType(jobType);
});

When('I enter a job description', async function (this: CommonWorld) {
  await this.pages.jobForm.fill(this.pages.jobForm.el.descriptionInput, this.data.job!.description);
});

Then('the default job window should be {int} hours', async function (this: CommonWorld, hours: number) {
  expect(await this.pages.jobForm.scheduleWindowMinutes()).toBe(hours * 60);
});

When('I schedule the job for tomorrow at {int}:00 AM', async function (this: CommonWorld, hour: number) {
  const start = this.utils.futureSlot(1, hour);
  this.data.job!.start = start;
  this.data.job!.end = this.utils.addHours(start, ENV.defaultJobWindowHours);
  await this.pages.jobForm.setStart(start);
});

When('I choose the new service area and assign the test technician', async function (this: CommonWorld) {
  await this.pages.jobForm.chooseServiceLocation(this.data.serviceArea!.name);
  await this.pages.jobForm.chooseTeamMember(new RegExp(`^${this.data.technician!.name}`));
  this.data.job!.technician = this.data.technician!.name;
  this.data.job!.serviceArea = this.data.serviceArea!.name;
});

When('I create the job', async function (this: CommonWorld) {
  const number = await this.pages.jobForm.submit();
  this.data.job!.number = number;
  const api = await this.api();
  const job = await api.jobByNumber(number);
  this.data.job!.id = job.jobId;
  this.created.jobIds.push(job.jobId);
  if (job.clientId) this.created.clientIds.push(job.clientId);
  this.memory.addEdge(this.scenarioId, `data:${job.jobId}`, 'CREATED');
});

Then('a unique job number should be displayed', async function (this: CommonWorld) {
  const detail = this.pages.jobDetail;
  await detail.waitForReady();
  expect(await detail.jobNumber()).toBe(this.data.job!.number);
  const api = await this.api();
  const { jobs } = await api.jobs({ search: String(this.data.job!.number) });
  expect(jobs.filter((j) => j.jobNumber === this.data.job!.number)).toHaveLength(1);
});

Then('the job review should show the client, schedule, service area and technician', async function (this: CommonWorld) {
  const job = this.data.job!;
  const r = await this.pages.jobDetail.review();
  this.attach(JSON.stringify(r, null, 2), 'application/json');
  expect(r.heading).toContain(`#${job.number}`);
  expect(r.heading).toContain(job.client.firstName);
  expect(r.status).toBe('Submitted');
  expect(this.utils.digits(r.phone)).toBe(job.client.phone);
  expect(r.jobType).toBe(job.jobType);
  expect(r.jobSource).toBe(job.jobSource);
  expect(r.description).toBe(job.description);
  expect(r.startDate).toBe(this.utils.uiDate(job.start));
  expect(r.serviceArea).toContain(job.serviceArea!);
  expect(r.tech).toContain(job.technician);
});

Given('a job exists for the test technician', async function (this: CommonWorld) {
  const api = await this.api();
  const [jobTypes, sources] = await Promise.all([api.jobTypes(), api.jobSources()]);
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const job = this.builder.job().with({ client: this.builder.client().with({ phone }).build(), jobType: jobTypes[0].name, jobSource: sources[0].name, technician: this.data.technician!.name }).build();
  const created = await api.createJob(job, {
    jobTypeId: jobTypes.find((j) => j.name === 'Locksmith')?.jobTypeId ?? jobTypes[0].jobTypeId,
    jobSourceId: sources[0].jobSourceId,
    techId: this.data.technician!.userId,
    serviceAreaId: this.data.serviceArea?.id,
  });
  this.data.job = Object.assign(job, { id: created.jobId, number: created.jobNumber });
  this.created.jobIds.push(created.jobId);
  if (created.clientId) this.created.clientIds.push(created.clientId);
});

When('I open the job', async function (this: CommonWorld) {
  await this.pages.jobDetail.openByNumber(this.data.job!.number!);
});

When('I update the job status through {string}', async function (this: CommonWorld, list: string) {
  const api = await this.api();
  for (const label of list.split(',').map((s) => s.trim())) {
    await this.pages.jobDetail.changeStatus(label);
    const job = await api.jobByNumber(this.data.job!.number!);
    expect(job.jobStatus, `API status after selecting "${label}"`).toBe(statusValue(label));
  }
});

Then('the job should no longer be listed in the active jobs', async function (this: CommonWorld) {
  const jobs = this.pages.jobs;
  await jobs.open();
  await jobs.search(String(this.data.job!.number));
  await expect(jobs.jobRow(this.data.job!.number!)).toHaveCount(0);
});

Then('the job should be available in reports', async function (this: CommonWorld) {
  const api = await this.api();
  const report = await api.client.query('getJobsReport', { franchiseeId: api.franchiseeId, search: String(this.data.job!.number), limit: 5 }, { depth: 2 });
  const rows = JSON.stringify(report);
  expect(rows).toContain(String(this.data.job!.number));
});

// ---------- jobs list ----------
When('I filter the jobs by status {string}', async function (this: CommonWorld, status: string) {
  this.data.statusCount = (await this.pages.jobs.statusCounts())[status];
  await this.pages.jobs.filterByStatus(status);
});

Then('every listed job should have status {string}', async function (this: CommonWorld, status: string) {
  const statuses = await this.pages.jobs.listedStatuses();
  this.attach(`"${status}" tab count ${this.data.statusCount}; rows: ${statuses.join(', ')}`, 'text/plain');
  if (this.data.statusCount === 0) return expect(statuses).toEqual([this.constants.MESSAGES.noResults]);
  expect(statuses.length).toBeGreaterThan(0);
  // The table renders the API enum with spaces ("IN PROGRESS")
  expect(statuses.filter((s) => s !== status.toUpperCase())).toEqual([]);
});

When('I go to the next page of jobs', async function (this: CommonWorld) {
  const jobs = this.pages.jobs;
  this.data.firstPageJobs = await jobs.columnValues(1);
  await jobs.nextPage();
});

Then('the jobs list should show page {int} with different jobs', async function (this: CommonWorld, page: number) {
  const jobs = this.pages.jobs;
  expect(await jobs.pageIndicator()).toMatch(new RegExp(`^Page ${page} of \\d+$`));
  const shown = await jobs.columnValues(1);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter((n) => (this.data.firstPageJobs as string[]).includes(n)), 'jobs repeated from the previous page').toEqual([]);
});

When('I search the jobs list for that job number', async function (this: CommonWorld) {
  await this.pages.jobs.search(String(this.data.job!.number));
});

Then('the job should be listed', async function (this: CommonWorld) {
  await this.pages.jobs.expectJobListed(this.data.job!.number!);
});

When('I submit the job form without any details', async function (this: CommonWorld) {
  await this.pages.jobForm.clickCreate();
});

Then('the job should not be created', async function (this: CommonWorld) {
  await this.pages.jobForm.expectNotCreated();
});
