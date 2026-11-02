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

module.exports = {
  default: { ...common, tags: 'not @wip' },
  smoke: { ...common, tags: '@smoke and not @wip' },
  ui: { ...common, tags: '@ui and not @wip' },
  api: { ...common, tags: '@api and not @wip' },
  regression: { ...common, tags: '@regression and not @wip' },
  integrity: { ...common, tags: '@integrity and not @wip' },
};
