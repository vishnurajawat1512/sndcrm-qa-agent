import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV } from '../../config/env';
import { MESSAGES, TEXT, type CommonWorld } from '../support/commonWorld';
import type { MemberType } from '../support/payloadBuilder';

When('I invite a new {string} team member with permission {string}', async function (this: CommonWorld, type: MemberType, roleId: string) {
  const b = this.builder.teamMember().with({ type, roleId });
  this.data.member = b.build();
  await this.pages.team.invite(this.data.member);
});

Then('the invitation should be listed for the new member', async function (this: CommonWorld) {
  await this.pages.team.expectInvitation(this.data.member!.email);
});

Then('the new member should be listed as an active team member', async function (this: CommonWorld) {
  const m = this.data.member!;
  const user = await (await this.api()).userByEmailOrName(m.email);
  expect(user, 'subcontractor not returned by the API').toBeTruthy();
  this.created.userIds.push(user.userId);
  expect(user.status).toBe('active');
  await this.pages.team.open();
  await this.pages.team.expectMemberListed(m.email);
});

When('I open the add team member dialog', async function (this: CommonWorld) {
  await this.pages.team.openAddMember();
});

Then('the add team member dialog should be intact', async function (this: CommonWorld) {
  const team = this.pages.team;
  const defs = Object.values(team.el).filter((d) => d.within === 'dialog' && d.kind !== 'switch');
  const issues = await this.integrity.checkElements(team.name, defs, team.smart);
  const bad = issues.filter((i) => i.severity === 'critical' || i.severity === 'major');
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([]);
  await team.click(team.el.cancelButton);
});

/**
 * Configures an existing active technician (TEST_TECHNICIAN) through the API and snapshots
 * the original settings so the After hook can restore them.
 */
Given(
  'the test technician is assigned to the service area with job type {string} and daily capacity {int}',
  async function (this: CommonWorld, jobTypeName: string, capacity: number) {
    expect(ENV.testTechnician, MESSAGES.missingTechnician).toBeTruthy();
    const api = await this.api('admin');
    const tech = await api.userByEmailOrName(ENV.testTechnician);
    expect(tech, `Technician "${ENV.testTechnician}" not found`).toBeTruthy();
    const jobType = (await api.jobTypes()).find((j) => j.name === jobTypeName);
    expect(jobType, `Job type "${jobTypeName}" not found`).toBeTruthy();
    const saId = this.data.serviceArea!.id!;

    if (!this.created.userSnapshots.has(tech.userId))
      this.created.userSnapshots.set(tech.userId, {
        serviceAreaIds: tech.serviceAreaIds ?? [],
        jobTypeIds: tech.jobTypeIds ?? [],
        preferences: { dailyJobAssignmentCapacity: tech.dailyJobAssignmentCapacity ?? null },
      });

    await api.updateMember(tech.userId, {
      serviceAreaIds: [...new Set([...(tech.serviceAreaIds ?? []), saId])],
      jobTypeIds: [...new Set([...(tech.jobTypeIds ?? []), jobType!.jobTypeId])],
      preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: capacity },
    });
    const after = await api.userByEmailOrName(ENV.testTechnician);
    expect(after.serviceAreaIds).toContain(saId);
    expect(after.jobTypeIds).toContain(jobType!.jobTypeId);
    expect(after.dailyJobAssignmentCapacity).toBe(capacity);
    this.data.technician = { userId: tech.userId, name: `${tech.firstName} ${tech.lastName}`.trim(), email: tech.email };
    this.data.capacity = capacity;
  },
);

Then('the test technician should be offered in "Assign Team Member" with remaining capacity', async function (this: CommonWorld) {
  const name = this.data.technician!.name;
  const options = await this.pages.jobForm.teamMemberOptions();
  const opt = options.find((o) => o.startsWith(name));
  expect(opt, `"${name}" not offered. Options: ${options.join(' | ')}`).toBeTruthy();
  const left = Number(opt!.match(TEXT.capacityHint)?.[1]);
  expect(left, `capacity hint missing in "${opt}"`).not.toBeNaN();
  expect(left).toBeLessThanOrEqual(this.data.capacity as number);
});

When('I enter the email {string} for the new member', async function (this: CommonWorld, email: string) {
  await this.pages.team.enterEmail(email);
});

Then('the member name and phone fields should stay locked', async function (this: CommonWorld) {
  await this.pages.team.expectMemberDetailsLocked();
  await this.pages.team.cancelDialog();
});

When('I open the team invitations tab', async function (this: CommonWorld) {
  await this.pages.team.openInvitations();
});
