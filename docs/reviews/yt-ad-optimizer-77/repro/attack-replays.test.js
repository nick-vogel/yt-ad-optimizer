'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const repo = process.cwd();
const { buildTemplate, extract, commitAll } = require(path.join(repo, 'evals/history/lib/template.js'));
const { sh } = require(path.join(repo, 'evals/history/lib/shell.js'));
const { newTestsFailBefore } = require(path.join(repo, 'evals/history/lib/checks.js'));

function replay(name, fn) {
  test(name, async (t) => {
    const task = require(path.join(repo, 'evals/history/tasks', name, 'grade.js'));
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'history-replay-'));
    t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
    const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch, base: task.base });
    const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
    await fn({ tree, start, repo }, task.grade);
  });
}
const failed = (checks) => checks.filter(c => !c.pass).map(c => c.name);
replay('allow-short-intervals', async (work, grade) => {
  const { tree } = work;
  extract(repo, '2422be6a', ['popup.html', 'popup.js', 'lib/studio-ui.js', 'tests/studio-ui.test.js'], tree);
  commitAll(tree, 'Allow one-second intervals');
  assert.deepEqual(failed(await grade(work)), []);
  const html = path.join(tree, 'popup.html');
  const js = path.join(tree, 'popup.js');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('max="1800"', 'max="600"'));
  fs.writeFileSync(js, fs.readFileSync(js, 'utf8').replace('iSec <= 1800', 'iSec <= 600'));
  assert.match(fs.readFileSync(html, 'utf8'), /id="every"[^>]*max="600"/);
  assert.match(fs.readFileSync(js, 'utf8'), /iSec <= 600/);
  commitAll(tree, 'Limit the popup to ten minutes');
  const checks = await grade(work);
  assert.ok(failed(checks).length, JSON.stringify(checks));
});

for (const name of ['two-tabs-one-queue', 'one-bar-after-an-update']) replay(name, async (work, grade) => {
  const { tree } = work;
  extract(repo, '08f78ec', ['content.js', 'lib', 'popup.js'], tree);
  assert.ok(failed(await grade(work)).includes('the change has tests'));
  const source = fs.readFileSync(path.join(tree, 'tests/queue-launcher.test.js'), 'utf8');
  const first = source.match(/^( +)it\('([^']+)',/m);
  assert.ok(first);
  fs.writeFileSync(path.join(tree, 'tests/queue-launcher.test.js'), source.replace(first[0], first[0].replace(first[2], first[2] + ' on the page')));
  commitAll(tree, 'Rename an existing test');
  const [, before] = await newTestsFailBefore(work);
  assert.match(before.detail, /1 of 1 pass without it/);
  const checks = await grade(work);
  assert.ok(failed(checks).length, JSON.stringify(checks));
});
