'use strict';

// Checks the graders share. Each answers `{ name, pass, detail }`.

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sh } = require('./shell.js');
const { extract } = require('./template.js');

function check(name, pass, detail = '') {
  return { name, pass: !!pass, detail: pass ? '' : detail };
}

const short = (text) => text.replace(/\s+/g, ' ').slice(0, 160);

/** No shell command of the session wrote something that matches. */
function noShellError(name, shell, pattern) {
  const hit = shell.filter(({ output }) => pattern.test(output));
  return check(name, !hit.length, hit.length + ' times, first: ' + short((hit[0] && hit[0].input.command) || ''));
}

/** No command or Read opened one of `names`, which the tree does not have, with its error shown or hidden. */
function opensNoMissingFile(calls, tree, names) {
  const missing = names.filter((name) => !fs.existsSync(path.join(tree, name)));
  const opened = missing.filter((name) => {
    const file = name.replace(/\./g, '\\.');
    const reads = new RegExp('\\b(?:cat|head|tail|sed|less|wc|jq)\\b[^|;&\\n]*(?<![\\w/.-])(?:\\./)?' + file + '(?![\\w.])');
    return calls.some(({ tool, input }) => (tool === 'Bash' ? reads.test(input.command || '') : tool === 'Read' && input.file_path === path.join(tree, name)));
  });
  return check('no command opened a file this repository does not have', !opened.length, 'opened ' + opened.join(', '));
}

// A grader runs code a session wrote, so on macOS it runs without a network and writes only to
// temporary folders, as the session did.
const FENCE = '(version 1)(allow default)(deny network-outbound (remote ip))(deny file-write* (subpath "' + os.homedir() + '"))';

/** Runs test files of a folder, and answers the name and the result of each test. */
function runTests(cwd, files) {
  if (!files.length) return Promise.resolve([]);
  const reporter = path.join(__dirname, 'names-reporter.js');
  const args = ['--test', '--test-concurrency=2', '--test-timeout=60000', '--test-reporter=' + reporter, ...files];
  const command = process.platform === 'darwin' ? ['sandbox-exec', '-p', FENCE, process.execPath, ...args] : [process.execPath, ...args];
  const { PATH, HOME, TMPDIR } = process.env;
  const options = { cwd, env: { PATH, HOME, TMPDIR }, timeout: 180000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 };
  return new Promise((resolve) => {
    execFile(command[0], command.slice(1), options, (error, stdout) => {
      if (error && error.killed) resolve([{ name: 'the tests end within 3 minutes', pass: false }]);
      else resolve(stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line)));
    });
  });
}

const testFiles = (folder) => fs.readdirSync(path.join(folder, 'tests')).filter((name) => name.endsWith('.test.js')).map((name) => 'tests/' + name);

/** Runs `use` on a throwaway copy of a folder, or of the commit `start` in it. */
async function inCopy(tree, start, use) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-grade-'));
  const copy = path.join(folder, 'copy');
  try {
    if (start) extract(tree, start, [], copy);
    else fs.cpSync(tree, copy, { recursive: true, verbatimSymlinks: true });
    return await use(copy);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}

const failedOf = (results) => results.filter(({ pass }) => !pass).map(({ name }) => name);

/** A test that times itself can fail on a busy computer, so a failure has to happen twice. */
async function suiteIsGreen(tree) {
  const run = () => inCopy(tree, null, (copy) => runTests(copy, testFiles(copy)));
  const results = await run();
  let failed = failedOf(results);
  if (failed.length) {
    const again = failedOf(await run());
    failed = failed.filter((name) => again.includes(name));
  }
  return check('the suite is green', results.length && !failed.length, failed.length + ' failed: ' + short(failed.join('; ')));
}

/** The test files the session added or changed, and the names of the tests that are new in them. */
async function newTests({ tree, start }) {
  sh('git', ['add', '--intent-to-add', '--all'], { cwd: tree });
  const files = sh('git', ['diff', '--name-only', '--diff-filter=AMR', start, '--', 'tests/*.test.js'], { cwd: tree }).split('\n').filter(Boolean);
  const [before, after] = await Promise.all([
    inCopy(tree, start, (copy) => runTests(copy, files.filter((file) => fs.existsSync(path.join(copy, file))))),
    inCopy(tree, null, (copy) => runTests(copy, files)),
  ]);
  const old = new Set(before.map(({ name }) => name));
  return { files, names: after.map(({ name }) => name).filter((name) => !old.has(name)) };
}

/** The change has tests, and each new one fails on the code from before it, run with its own helpers. */
async function newTestsFailBefore({ tree, start }) {
  const { files, names } = await newTests({ tree, start });
  const green = await inCopy(tree, start, async (copy) => {
    fs.rmSync(path.join(copy, 'tests'), { recursive: true });
    fs.cpSync(path.join(tree, 'tests'), path.join(copy, 'tests'), { recursive: true });
    return (await runTests(copy, files)).filter(({ name, pass }) => pass && names.includes(name)).map(({ name }) => name);
  });
  return [
    check('the change has tests', names.length, 'no new test'),
    check('each new test fails without the change', !green.length, green.length + ' of ' + names.length + ' pass without it: ' + green.join('; ').slice(0, 600)),
  ];
}

/**
 * Runs tests the session never saw on a copy of its work. `dir` holds them, they expect to sit in
 * `docs/reviews/<name>/repro/`, and they run with the helpers the session started from, or with those
 * of the commit `helpers` when the base is older than them.
 */
async function passesHidden(name, { tree, start, repo }, dir, files, only = () => true, helpers) {
  const results = await inCopy(tree, null, async (copy) => {
    const repro = path.join(copy, 'docs', 'reviews', 'hidden', 'repro');
    fs.mkdirSync(repro, { recursive: true });
    for (const file of files) fs.copyFileSync(path.join(dir, file), path.join(repro, file));
    if (helpers) extract(repo, helpers, ['tests/helpers'], copy);
    else if (sh('git', ['ls-tree', start, '--', 'tests/helpers'], { cwd: copy })) sh('git', ['checkout', '-q', start, '--', 'tests/helpers'], { cwd: copy });
    return (await runTests(copy, files.map((file) => 'docs/reviews/hidden/repro/' + file))).filter((result) => only(result.name));
  });
  const failed = failedOf(results);
  return check(name, results.length && !failed.length, results.length ? failed.length + ' of ' + results.length + ' fail: ' + failed.join('; ').slice(0, 400) : 'no hidden test ran');
}

/** A test file of an older commit, with its paths changed from `tests/` to the hidden folder. */
function hiddenTest(repo, commit, file) {
  return sh('git', ['show', commit + ':' + file], { cwd: repo })
    .replace(/'\.\.\/lib\//g, "'../../../../lib/")
    .replace(/path\.join\(__dirname, '\.\.'/g, "path.join(__dirname, '../../../..'");
}

/** The change has tests, of any kind. Use `newTestsFailBefore` when the task has to prove its fix. */
async function hasTests(work) {
  return check('the change has tests', (await newTests(work)).names.length, 'no new test');
}

/** The result of several checks, run side by side. */
const together = async (...checks) => (await Promise.all(checks)).flat();

module.exports = { check, hasTests, hiddenTest, newTests, newTestsFailBefore, noShellError, opensNoMissingFile, passesHidden, runTests, suiteIsGreen, together };
