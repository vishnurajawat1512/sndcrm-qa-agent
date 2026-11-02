import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { CommonWorld } from '../support/commonWorld';
import type { ClientData } from '../support/payloadBuilder';

When('I start creating a client from the clients section', async function (this: CommonWorld) {
  await this.pages.clients.startCreate();
  await this.pages.clientForm.waitForReady();
});

When('I start creating a client from the "Create new" menu', async function (this: CommonWorld) {
  await this.pages.shell.createNew('Client');
  await this.pages.clientForm.waitForReady();
});

When('I fill the client contact details with a unique mobile number', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  this.data.client = this.builder.client().with({ phone }).build();
  await this.pages.clientForm.fillContact(this.data.client);
  await this.pages.clientForm.chooseAdSource();
});

When('I fill the client contact details without a mobile number', async function (this: CommonWorld) {
  this.data.client = this.builder.client().with({ phone: '' }).build();
  await this.pages.clientForm.fillContact(this.data.client);
  await this.pages.clientForm.chooseAdSource();
});

When('I select the client address from suggestions', async function (this: CommonWorld) {
  await this.pages.clientForm.fillAddress(this.data.client!);
});

Then('city, region and country should be auto-filled for zip {string}', async function (this: CommonWorld, zip: string) {
  const a = this.data.client!.address;
  const filled = await this.pages.clientForm.autofilledAddress();
  expect(filled).toEqual({ city: a.city, region: a.region, postalCode: zip, country: a.country });
});

When('I select the new service area as service location', async function (this: CommonWorld) {
  await this.pages.clientForm.chooseServiceLocation(this.data.serviceArea!.name);
});

When('I save the client', async function (this: CommonWorld) {
  await this.pages.clientForm.save();
});

Then('the client should be saved', async function (this: CommonWorld) {
  await this.pages.clientForm.expectSavedSuccessfully();
  const api = await this.api();
  const saved = await api.clientByPhone(this.data.client!.phone);
  expect(saved, 'client not found via API by phone').toBeTruthy();
  this.data.client!.id = saved.clientId;
  this.created.clientIds.push(saved.clientId);
  this.memory.addEdge(this.scenarioId, `data:${saved.clientId}`, 'CREATED');
});

Then('the client should be listed by its mobile number', async function (this: CommonWorld) {
  await this.pages.clients.open();
  await this.pages.clients.expectListed(this.data.client!);
});

Then('the client should not be saved because the mobile number is required', async function (this: CommonWorld) {
  await this.pages.clientForm.expectPhoneRequiredFeedback();
});

Given('a client already exists with a known mobile number', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const existing = this.builder.client().with({ phone }).build();
  const r = await api.createClient(existing, this.data.serviceArea!.id!);
  this.created.clientIds.push(r.client.clientId);
  this.data.existingClient = existing;
});

When('I fill the client contact details reusing that mobile number', async function (this: CommonWorld) {
  const existing = this.data.existingClient as { phone: string };
  this.data.client = this.builder.client().with({ phone: existing.phone }).build();
  await this.pages.clientForm.fillContact(this.data.client);
  await this.pages.clientForm.chooseAdSource();
});

Then('the client should be rejected as a duplicate mobile number', async function (this: CommonWorld) {
  // Register any duplicate the app accepted so cleanup removes it even when the assertion fails.
  const api = await this.api();
  await this.page.waitForTimeout(this.constants.TIMEOUT.short);
  const matches = (await api.clients(this.data.client!.phone)).filter((c) => c.phone?.phoneNumber === this.data.client!.phone);
  for (const c of matches) if (!this.created.clientIds.includes(c.clientId)) this.created.clientIds.push(c.clientId);
  expect(matches.length, `${matches.length} clients now share mobile ${this.data.client!.phone}`).toBeLessThanOrEqual(1);
  await this.pages.clientForm.expectDuplicatePhoneRejected();
});

When("I search the clients list by that client's last name", async function (this: CommonWorld) {
  await this.pages.clients.search((this.data.existingClient as ClientData).lastName);
});

Then('the existing client should be listed with its mobile number', async function (this: CommonWorld) {
  await this.pages.clients.expectListedByName(this.data.existingClient as ClientData);
});

When("I search globally for that client's mobile number", async function (this: CommonWorld) {
  this.data.searchResults = await this.pages.shell.globalSearch((this.data.existingClient as ClientData).phone);
});

Then('the existing client should appear in the global search results', async function (this: CommonWorld) {
  const c = this.data.existingClient as ClientData;
  const results = this.data.searchResults as string[];
  const hit = results.find((r) => r.includes(c.firstName) && this.utils.digits(r).includes(c.phone));
  expect(hit, `${c.firstName} / ${c.phone} not in global search results:\n${results.join('\n')}`).toBeTruthy();
});
