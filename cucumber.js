// Cucumber profiles. Run `npm test -- --profile <name>` or the npm scripts in package.json.
const retry = Number(process.env.RETRY || 0);

const common = {
  requireModule: ['tsx/cjs'],
  require: ['src/support/**/*.ts', 'src/steps/**/*.ts'],
  format: [
    'progress-bar',
    'summary',
    'html:reports/cucumber-report.html',
    'json:reports/cucumber-report.json',
  ],
  formatOptions: { snippetInterface: 'async-await' },
  parallel: Number(process.env.PARALLEL || 1),
  // RETRY>0 retries only scenarios tagged @flaky
  ...(retry > 0 ? { retry, retryTagFilter: '@flaky' } : {}),
};

// @wip: unfinished. @by-design: behaviour the team confirmed as intended (ticket closed as expected /
// Not Required); kept for reference, run with --tags @by-design. @needs-2fa-user: needs a user with 2FA on.
const skip = 'not @wip and not @by-design and not @needs-2fa-user';

module.exports = {
  default: { ...common, tags: skip },
  smoke: { ...common, tags: `@smoke and ${skip}` },
  ui: { ...common, tags: `@ui and ${skip}` },
  api: { ...common, tags: `@api and ${skip}` },
  regression: { ...common, tags: `@regression and ${skip}` },
  integrity: { ...common, tags: `@integrity and ${skip}` },
};
