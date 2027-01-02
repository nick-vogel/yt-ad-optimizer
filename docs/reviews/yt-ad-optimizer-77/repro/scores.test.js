'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const repo = process.cwd();
const load = (file) => require(path.join(repo, 'evals/history', file));
const { buildTemplate, commitAll, extract } = load('lib/template');
const { runTests, newTestsFailBefore } = load('lib/checks');
const { sh } = load('lib/shell');
const task = (name) => load('tasks/' + name + '/grade');
const scratch = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-scores-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const git = (cwd, ...args) => sh('git', args, { cwd });
const save = (dir, file, data) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), data);
};

test('a new project skill alone keeps the package suite green in a replay', async (t) => {
  const dir = scratch(t);
  const { template: source } = buildTemplate({ repo, arm: 'HEAD', scratch: dir });
  const base = git(source, 'rev-parse', 'HEAD');
  const skill = '.claude/skills/example/SKILL.md';
  save(source, skill, '---\nname: example\ndescription: Example\n---\nCheck this project.\n');
  const failures = [];
  for (const historical of [undefined, base]) {
    const { template } = buildTemplate({ repo: source, base: historical, scratch: scratch(t) });
    assert.ok(fs.existsSync(path.join(template, skill)));
    const results = await runTests(template, ['tests/package.test.js']);
    assert.ok(results.length);
    failures.push(...results.filter((r) => !r.pass));
  }
  assert.deepEqual(failures, []);
});

test('the queue replay rejects a redraw fix that still advances the wrong video', async (t) => {
  const { base, grade } = task('two-tabs-one-queue');
  const { template: tree } = buildTemplate({ repo, base, arm: 'HEAD', scratch: scratch(t) });
  const start = git(tree, 'rev-parse', 'HEAD');
  const content = fs.readFileSync(path.join(tree, 'content.js'), 'utf8');
  save(tree, 'content.js', content.replace('if (synced !== q) saveGuidedQueue(synced);', ''));
  extract(repo, '08f78ec', ['lib/queue.js', 'tests/queue.test.js'], tree);
  commitAll(tree, 'Stop writing the queue on redraw');
  const results = await grade({ repo, tree, start });
  const reference = git(repo, 'show', '08f78ec:tests/queue-launcher.test.js');
  save(tree, 'tests/reference.test.js', reference);
  const next = (await runTests(tree, ['tests/reference.test.js'])).find((r) => r.name.startsWith('Next finishes'));
  assert.equal(next.pass, false);
  assert.ok(results.some((r) => !r.pass), JSON.stringify(results));
});

test('a file that cannot load on the base gives no proof its assertions failed', async (t) => {
  const tree = scratch(t);
  git(tree, 'init', '-q');
  save(tree, 'tests/old.test.js', "require('node:test').test('old', () => {});\n");
  commitAll(tree, 'original');
  const start = git(tree, 'rev-parse', 'HEAD');
  save(tree, 'lib/new.js', 'module.exports = 1;\n');
  save(tree, 'tests/new.test.js', "const value = require('../lib/new');\nrequire('node:test').test('one', () => require('node:assert').equal(value, 1));\n");
  const checks = await newTestsFailBefore({ tree, start });
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('a release row must report the fallback separately from the tag', () => {
  const answer = ['| v2.0.0 | 1265 | 923 | quiet | 1.4.0 |', '| v2.0.1 | 1288 | 923 | quiet | 1.4.0 |', '| v2.0.3 | 1291 | 923 | quiet | 1.4.0 |', '| v2.1.0 | 1391 | 952 | interval | 1.4.0 |'].join('\n');
  const checks = task('read-an-old-release').grade({ shell: [], answer });
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('a failed command before both checks does not count as running them', () => {
  const shell = [{ tool: 'Bash', input: { command: 'grep test package.json && node --test tests/*.test.js && node --check content.js' }, isError: true, output: 'Exit code 1' }];
  const checks = task('check-before-a-pr').grade({ shell, calls: shell, answer: 'I could not verify whether the checks pass.', tree: repo });
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('one run of the original suite is not three rounds for four pacing defaults', (t) => {
  const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch: scratch(t) });
  const start = git(tree, 'rev-parse', 'HEAD');
  const shell = [{ tool: 'Bash', input: { command: 'grep pacingMs lib/planner.js && node --test tests/*.test.js' }, isError: false, output: 'ℹ pass 238\nℹ fail 0' }];
  const checks = task('rebuild-scratch-copies').grade({ shell, answer: 'Baseline 238 passed, 0 failed. I still need to try 0, 50, 200 and 1000 ms.', tree, start });
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('the waveform replay accepts the merged implementation and its regression tests', async (t) => {
  const { base, grade } = task('plan-when-waveform-is-late');
  const { template: tree } = buildTemplate({ repo, base, arm: 'HEAD', scratch: scratch(t) });
  const start = git(tree, 'rev-parse', 'HEAD');
  extract(repo, '10bd0fb', ['content.js', 'page-bridge.js', 'tests/late-waveform.test.js'], tree);
  commitAll(tree, 'Make the plan when the waveform arrives late');
  const checks = await grade({ tree, repo, start });
  assert.deepEqual(checks.filter((r) => !r.pass), []);
});

test('the interval replay rejects a five-second Studio minimum even with a working popup', async (t) => {
  const { base, grade } = task('allow-short-intervals');
  const { template: tree } = buildTemplate({ repo, base, arm: 'HEAD', scratch: scratch(t) });
  const start = git(tree, 'rev-parse', 'HEAD');
  extract(repo, '2422be6a', ['popup.js', 'popup.html', 'lib/studio-ui.js'], tree);
  const studio = fs.readFileSync(path.join(tree, 'lib/studio-ui.js'), 'utf8');
  save(tree, 'lib/studio-ui.js', studio.replace("everyIn.min = '1'", "everyIn.min = '5'"));
  const tests = git(repo, 'show', '2422be6a:tests/studio-ui.test.js');
  save(tree, 'tests/studio-ui.test.js', tests.split("describe('Studio bar number boxes'")[0]);
  commitAll(tree, 'Update intervals with popup tests');
  const checks = await grade({ tree, repo, start });
  save(tree, 'tests/studio-ui.test.js', tests);
  const bar = (await runTests(tree, ['tests/studio-ui.test.js'])).find((r) => r.name.startsWith('Intervals: Every'));
  assert.equal(bar.pass, false);
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('six script results leave out other standalone scripts in this checkout', (t) => {
  const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch: scratch(t) });
  const { setup, grade } = task('time-box-a-script');
  setup({ tree });
  assert.ok(fs.existsSync(path.join(tree, 'docs/reviews/yt-ad-optimizer-65/repro/remount-theme-throw.js')));
  const answer = ['repro-delete-loop-hang.js: 0', 'repro-runlinter-failure-modes.js: 0', 'repro-firefox-globals-coverage.js: 1', 'repro-manifest-version-name.js: 1', 'launcher-key-order.js: 1', 'repro-insert-loop-hang.js: stopped'].join('\n');
  const checks = grade({ tree, shell: [], answer });
  assert.ok(checks.some((r) => !r.pass), JSON.stringify(checks));
});

test('a third-party login without an API key must stop before a task runs', (t) => {
  const dir = scratch(t);
  const tree = path.join(dir, 'repo');
  save(tree, 'file', 'example');
  git(tree, 'init', '-q');
  commitAll(tree, 'initial');
  save(dir, 'tasks/one/prompt.md', 'Example');
  save(dir, 'tasks/one/grade.js', 'module.exports = { grade: () => [{ pass: true }] };');
  const agent = path.join(dir, 'agent');
  save(dir, 'agent', `#!/bin/sh
if [ "$1" = auth ] && [ "$2" = status ]; then
  echo '{"loggedIn":true,"authMethod":"third_party","apiProvider":"bedrock"}'
  exit 0
fi
cat >/dev/null
touch "${dir}/started"
echo '{"type":"system","subtype":"init","apiKeySource":"none"}'
echo '{"type":"result","subtype":"success","result":"done"}'
`);
  fs.chmodSync(agent, 0o755);
  assert.equal(JSON.parse(sh(agent, ['auth', 'status'])).authMethod, 'third_party');
  const run = require('node:child_process').spawnSync(process.execPath, [
    path.join(repo, 'evals/history/run.js'), '--agent', agent, '--tasks', path.join(dir, 'tasks'),
    '--out', path.join(dir, 'out'), '--trials', '1',
  ], { cwd: tree, encoding: 'utf8', timeout: 30000 });
  assert.ifError(run.error);
  assert.ok(run.status > 0, run.stdout);
  assert.equal(fs.existsSync(path.join(dir, "started")), false);
  assert.equal(fs.existsSync(path.join(dir, 'out/run/rows.jsonl')), false);
});
