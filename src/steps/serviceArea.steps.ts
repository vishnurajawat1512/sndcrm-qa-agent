import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { LA_ZIPS } from '../support/payloadBuilder';
import type { CommonWorld } from '../support/commonWorld';

When('I start adding a new service area', async function (this: CommonWorld) {
  await this.pages.serviceAreas.startAdd();
  await this.pages.serviceAreaForm.waitForReady();
  this.data.serviceArea = this.builder.serviceArea().build();
});

When('I enter a unique service area name', async function (this: CommonWorld) {
  await this.pages.serviceAreaForm.setName(this.data.serviceArea!.name);
});

When('I search zip code {string} on the map', async function (this: CommonWorld, zip: string) {
  await this.pages.serviceAreaForm.searchZip(zip);
});

Then('the timezone should default to {string} and be locked', async function (this: CommonWorld, tz: string) {
  const form = this.pages.serviceAreaForm;
  await expect(await form.$(form.el.timezoneSelect)).toContainText(tz);
  await expect(await form.$(form.el.timezoneSelect)).toBeDisabled();
  await form.expectVisible(form.el.timezoneHint);
});

When('I choose the color {string}', async function (this: CommonWorld, color: string) {
  this.data.serviceArea!.color = color;
  await this.pages.serviceAreaForm.chooseColor(color);
});

When('I draw the service area on the map', async function (this: CommonWorld) {
  await this.pages.serviceAreaForm.drawArea();
});

When('I extract the zip codes in the drawn area', async function (this: CommonWorld) {
  this.data.serviceArea!.extractedZips = await this.pages.serviceAreaForm.extractZipCodes();
});

Then('the extracted zip codes should include {string}', async function (this: CommonWorld, zip: string) {
  expect(this.data.serviceArea!.extractedZips).toContain(zip);
});

When('I remove one of the extracted zip codes other than {string}', async function (this: CommonWorld, keep: string) {
  const form = this.pages.serviceAreaForm;
  const zips = await form.listedZips();
  const victim = zips.filter((z) => z !== keep).pop();
  expect(victim, `Need at least two extracted zip codes to test removal, got ${zips.join(', ')}`).toBeTruthy();
  await form.removeZip(victim!);
  this.data.removedZip = victim;
});

Then('the removed zip code should no longer be listed', async function (this: CommonWorld) {
  const zips = await this.pages.serviceAreaForm.listedZips();
  expect(zips).not.toContain(this.data.removedZip);
  this.data.serviceArea!.extractedZips = zips;
});

When('I save the service area', async function (this: CommonWorld) {
  await this.pages.serviceAreaForm.submit();
  await this.pages.serviceAreaForm.expectSaved();
  const api = await this.api();
  const created = await api.serviceAreaByName(this.data.serviceArea!.name);
  if (created) {
    this.data.serviceArea!.id = created.serviceAreaId;
    this.created.serviceAreaIds.push(created.serviceAreaId);
    this.memory.upsertNode(`data:${created.serviceAreaId}`, 'data', { entity: 'serviceArea', name: created.name });
    this.memory.addEdge(this.scenarioId, `data:${created.serviceAreaId}`, 'CREATED');
  }
});

Then('the service area should be listed and enabled with its zip codes', async function (this: CommonWorld) {
  const sa = this.data.serviceArea!;
  await this.pages.serviceAreas.open();
  await this.pages.serviceAreas.expectListed(sa.name, sa.extractedZips);
});

Then('the service area should exist via the API with timezone {string}', async function (this: CommonWorld, tz: string) {
  const api = await this.api();
  const sa = await api.serviceAreaByName(this.data.serviceArea!.name);
  expect(sa, 'service area not returned by API').toBeTruthy();
  expect(sa.timezone).toBe(tz);
  expect(sa.isActive).toBe(true);
  const zips = (sa.zipcodes ?? []).map((z: any) => z.postal_code);
  expect(zips.sort()).toEqual([...(this.data.serviceArea!.extractedZips ?? [])].sort());
  if (this.data.removedZip) expect(zips).not.toContain(this.data.removedZip);
});

/** API precondition used by client / job / team features. */
Given('a service area exists for zip {string}', async function (this: CommonWorld, zip: string) {
  const api = await this.api('admin');
  const sa = this.builder.serviceArea().with({ zipcodes: LA_ZIPS.filter((z) => z.postalCode === zip).concat(LA_ZIPS.filter((z) => z.postalCode !== zip)).slice(0, 1) }).build();
  const created = await api.createServiceArea(sa);
  this.data.serviceArea = Object.assign(sa, { id: created.serviceAreaId, extractedZips: [zip] });
  this.created.serviceAreaIds.push(created.serviceAreaId);
  this.memory.addEdge(this.scenarioId, `data:${created.serviceAreaId}`, 'CREATED');
});

When('I search the service areas list for that service area', async function (this: CommonWorld) {
  await this.pages.serviceAreas.search(this.data.serviceArea!.name);
});

Then('the service area should be listed and enabled with zip {string}', async function (this: CommonWorld, zip: string) {
  await this.pages.serviceAreas.expectListed(this.data.serviceArea!.name, [zip]);
});

When('I disable the service area from the list', async function (this: CommonWorld) {
  await this.pages.serviceAreas.setEnabled(this.data.serviceArea!.name, false);
});

Then('the service area should be disabled via the API', async function (this: CommonWorld) {
  const sa = await (await this.api()).serviceAreaByName(this.data.serviceArea!.name);
  expect(sa?.isActive, 'isActive after switching the area off').toBe(false);
});

When('I submit the service area form without any details', async function (this: CommonWorld) {
  await this.pages.serviceAreaForm.submit();
});

Then('the service area should not be created', async function (this: CommonWorld) {
  await this.pages.serviceAreaForm.expectNotSaved();
});
