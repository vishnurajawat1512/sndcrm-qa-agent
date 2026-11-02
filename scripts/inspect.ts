/**
 * CLI twin of the MCP inspect/diff tools.
 *   npm run agent:inspect -- diff jobForm        # compare page object with live page
 *   npm run agent:inspect -- generate /schedule SchedulePage
 *   npm run agent:inspect -- requirement client-form
 */
import { chromium } from 'playwright';
import { credentials, ENV } from '../config/env';
import { PageInspector } from '../src/agent/pageInspector';
import { RequirementVerifier, loadRequirement } from '../src/agent/requirementVerifier';
import { MemoryGraph } from '../src/core/memoryGraph';
import { NetworkRecorder } from '../src/core/networkRecorder';
import { createPage } from '../src/pages';
import { authStorageFor, saveAuthStorage } from '../src/support/session';

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  const browser = await chromium.launch({ headless: ENV.headless });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: authStorageFor('admin') });
  await context.addInitScript({ content: 'window.__name = window.__name || ((f) => f);' });
  const page = await context.newPage();
  const network = new NetworkRecorder();
  network.attach(page);
  await page.goto(`${ENV.baseUrl}/login`);
  await page.waitForTimeout(1500);
  if (!/dashboard/.test(page.url())) {
    const { email, password } = credentials('admin');
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.click('button[type=submit]');
    await page.waitForURL(/dashboard/);
    await saveAuthStorage(context, 'admin');
  }
  const fid = new URL(page.url()).pathname.split('/')[1];
  const ctx = { page, memory: MemoryGraph.instance(), network, franchiseeId: () => fid };
  const insp = new PageInspector(page);
  if (cmd === 'diff') {
    const po = createPage(a, ctx);
    await po.open();
    console.log(JSON.stringify(await insp.diff(po), null, 2));
  } else if (cmd === 'generate') {
    await page.goto(`${ENV.baseUrl}/${fid}/dashboard${a}`);
    await network.waitForIdle(page);
    console.log(insp.generatePageObject(b ?? 'NewPage', a, await insp.inspect('main main')));
  } else if (cmd === 'requirement') {
    const req = loadRequirement(a);
    if (req.route) await page.goto(`${ENV.baseUrl}/${fid}/dashboard${req.route}`);
    await network.waitForIdle(page);
    await page.waitForTimeout(1000);
    console.log(RequirementVerifier.format(await new RequirementVerifier(page).verify(req)));
  } else {
    await page.goto(`${ENV.baseUrl}/${fid}/dashboard${a ?? ''}`);
    await network.waitForIdle(page);
    console.log(JSON.stringify((await insp.inspect('main main')).map(({ classes, rect, ...r }) => r), null, 2));
  }
  MemoryGraph.instance().flush();
  await browser.close();
})();
