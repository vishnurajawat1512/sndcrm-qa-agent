/**
 * Functional UI scenarios: job payments in the web app and the client detail page.
 * Each scenario works on the job/client created in its Background (cleaned up after).
 */
import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { CommonWorld } from '../support/commonWorld';

async function jobRefs(w: CommonWorld) {
  const job = await (await w.api()).jobByNumber(w.data.job!.number!);
  return { jobId: job.jobId as string, clientId: job.clientId as string };
}

When("I open the job's {string} tab", async function (this: CommonWorld, tab: string) {
  if (!['Details', 'Items', 'Payments', 'Attachments'].includes(tab)) throw new Error(`Unknown job tab "${tab}"`);
  await this.pages.jobDetail.openTab(tab as 'Details' | 'Items' | 'Payments' | 'Attachments');
});

When('I record a {string} payment of {float} from the Payments tab', async function (this: CommonWorld, type: string, amount: number) {
  await this.pages.jobDetail.addPayment(amount, type);
});

Then('the API should list a completed payment of {float} for the job', async function (this: CommonWorld, amount: number) {
  const { jobId } = await jobRefs(this);
  const api = await this.api();
  const r = await api.client.query('listPaymentsByJobId', { jobId }, { select: 'payments { paymentId amount status }' });
  const match = (r.payments as { paymentId: string; amount: number; status: string }[]).find((p) => p.amount === amount);
  expect(match, `payment of ${amount} on the job`).toBeTruthy();
  this.created.tenantResources.push({ type: 'payment', id: match!.paymentId, franchiseeId: api.franchiseeId });
  expect(match!.status).toBe('completed');
});

Then('the Payments tab should show {float} paid', async function (this: CommonWorld, paid: number) {
  await expect.poll(async () => (await this.pages.jobDetail.paymentSummary()).paid, { timeout: 15_000 }).toBe(paid);
});

Then('the Payments tab should list a payment of {float}', async function (this: CommonWorld, amount: number) {
  const amountText = `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  await expect(this.page.getByText('No payments recorded yet')).toHaveCount(0, { timeout: 15_000 });
  await expect(this.page.getByText(amountText).first(), `${amountText} shown on the Payments tab`).toBeVisible();
});

When('I reload the job page', async function (this: CommonWorld) {
  await this.page.reload({ waitUntil: 'domcontentloaded' });
  await this.pages.jobDetail.waitForReady();
});

When("I open the job's client from the Clients list", async function (this: CommonWorld) {
  await this.pages.clients.open();
  await this.pages.clients.openClient(this.data.job!.client);
});

Then("the client page should show the client's phone and service address", async function (this: CommonWorld) {
  const client = this.data.job!.client;
  const text = (await this.page.locator('body').innerText()).replace(/\s+/g, ' ');
  expect(this.utils.digits(text), 'client phone').toContain(this.utils.digits(client.phone));
  expect(text, 'service address').toContain(client.address.addressLine);
});

Then('the client page should list the job with status {string}', async function (this: CommonWorld, status: string) {
  const row = this.page.locator('main table tbody tr').filter({ hasText: String(this.data.job!.number) }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText(status);
  expect(await this.pages.clients.detailCount('Jobs')).toBe(1);
});

Then('the client page should count {int} payment(s)', async function (this: CommonWorld, count: number) {
  await expect.poll(() => this.pages.clients.detailCount('Payments'), { timeout: 15_000 }).toBe(count);
});
