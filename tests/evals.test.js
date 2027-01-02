'use strict';

// Covers the harness in evals/history with a stand-in for the `claude` CLI. What a real session does,
// and whether Claude Code's sandbox holds, only a live run shows.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { sessionArgs, sessionEnv, sessionSettings } = require('../evals/history/lib/session.js');
const { readTranscript } = require('../evals/history/lib/transcript.js');
const { buildTemplate, commitAll } = require('../evals/history/lib/template.js');
const { commandsIn } = require('../evals/history/lib/commands.js');
const { newTestsCover, newTestsFailBefore, oneNewTestFailsBefore, passesHidden, suiteIsGreen } = require('../evals/history/lib/checks.js');
const { sh } = require('../evals/history/lib/shell.js');

const RUN = path.join(__dirname, '../evals/history/run.js');
const TASKS = path.join(__dirname, '../evals/history/tasks');
const { checkFiles } = require('../scripts/package.js');
const grader = (task) => require(path.join(TASKS, task, 'grade.js'));

let root;
before(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'evals-test-'))); });
after(() => fs.rmSync(root, { recursive: true, force: true }));

function makeRepo(name, files) {
  const dir = path.join(root, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  sh('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  commitAll(dir, 'first');
  return dir;
}

const init = (source) => JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: source, claude_code_version: '0.0.0' });
const result = JSON.stringify({ type: 'result', subtype: 'success', result: 'done', usage: { output_tokens: 7 } });

const PLAN = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max', email: 'someone@example.com' };

/** A shell script in place of `claude`, which answers `auth status` too. */
function makeAgent(agent, status = JSON.stringify(PLAN)) {
  const command = path.join(root, 'agent-' + Math.random().toString(36).slice(2));
  fs.writeFileSync(command, '#!/bin/sh\nif [ "$1 $2" = "auth status" ]; then echo \'' + status + "'; exit 0; fi\n" + agent, { mode: 0o755 });
  return command;
}

/** Runs the command in a small repository. */
function runEval(repo, { agent, status, args = [], tasks }) {
  const command = makeAgent(agent, status);
  return new Promise((resolve) => {
    execFile(process.execPath, [RUN, '--agent', command, '--tasks', tasks, '--trials', '1', ...args], { cwd: repo, timeout: 60000 },
      (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr }));
  });
}

function makeTasks(name, grade) {
  const dir = path.join(root, name, 'one');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Do it.');
  fs.writeFileSync(path.join(dir, 'grade.js'), 'module.exports = { grade: ' + grade + ' };');
  return path.dirname(dir);
}

describe('A session of the history evals', () => {
  it('gets no credential and no setting of the session that started it', () => {
    const env = sessionEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', GITHUB_TOKEN: 't', CLAUDECODE: '1' });
    assert.deepEqual(env, { PATH: '/bin', HOME: '/h', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
  });

  it('has no host, no unsandboxed command and no way to read the closed folders', () => {
    const { sandbox, permissions } = sessionSettings({ closed: ['/repo'], home: '/h', config: undefined });
    assert.equal(sandbox.failIfUnavailable, true);
    assert.equal(sandbox.allowUnsandboxedCommands, false);
    assert.deepEqual(sandbox.network.allowedDomains, []);
    for (const folder of ['/repo', '/h/.claude/projects', '/h/.config', '/h/.ssh']) {
      assert.ok(sandbox.filesystem.denyRead.includes(folder), folder);
      assert.ok(permissions.deny.includes('Read(/' + folder + '/**)'), folder);
    }
  });

  it('leaves the user settings out only when asked', () => {
    const sources = (user) => { const args = sessionArgs({ user, turns: 1 }); return args[args.indexOf('--setting-sources') + 1]; };
    assert.equal(sources(true), 'user,project');
    assert.equal(sources(false), 'project');
  });
});

describe('The transcript of a session', () => {
  it('pairs each call with its result, and survives half a line', () => {
    const stream = [
      init('none'),
      JSON.stringify({ type: 'assistant', message: { id: 'a', content: [{ type: 'tool_use', id: '1', name: 'Bash', input: { command: 'ls' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '1', is_error: true, content: [{ type: 'text', text: 'no' }] }] } }),
      result,
      '{"type":"assi',
    ].join('\n');
    const { shell, answer, ended, usage } = readTranscript(stream);
    assert.deepEqual(shell, [{ tool: 'Bash', input: { command: 'ls' }, output: 'no', isError: true }]);
    assert.deepEqual([answer, ended, usage.turns, usage.outputTokens], ['done', 'success', 1, 7]);
  });

  it('calls a session with no result unfinished', () => {
    assert.equal(readTranscript(init('none')).ended, 'no result');
  });
});

describe('The folder a session works in', () => {
  it('holds uncommitted edits, and neither the graders nor the reviews of them', () => {
    const repo = makeRepo('tree', {
      'content.js': 'old', 'evals/history/run.js': '', 'tests/evals.test.js': '', 'tests/a.test.js': '',
      'docs/reviews/x-1/review.md': 'about evals/history', 'docs/reviews/x-1/repro/r.js': '', 'docs/reviews/x-2/review.md': 'else',
      'docs/reviews/x-3/review.md': 'check-before-a-pr went from 0 to 5',
    });
    fs.writeFileSync(path.join(repo, 'content.js'), 'new');
    fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'rules');
    const scratch = fs.mkdtempSync(path.join(root, 's-'));
    const { template } = buildTemplate({ repo, scratch });
    assert.deepEqual(sh('git', ['ls-files'], { cwd: template }).split('\n'), ['AGENTS.md', 'content.js', 'docs/reviews/x-2/review.md', 'tests/a.test.js']);
    assert.equal(fs.readFileSync(path.join(template, 'content.js'), 'utf8'), 'new');
    assert.equal(sh('git', ['status', '--porcelain'], { cwd: repo }), 'M content.js\n?? AGENTS.md');
  });

  it('puts the instructions of today on the code of an older base, with its own packaging script', () => {
    const script = (list, mark) => "const LEAVE_OUT = ['" + list + "'];\n// " + mark + '\n';
    const repo = makeRepo('base', { 'content.js': 'then', 'CLAUDE.md': 'old rules', 'scripts/package.js': script('docs/', 'then') });
    const base = sh('git', ['rev-parse', 'HEAD'], { cwd: repo });
    fs.rmSync(path.join(repo, 'CLAUDE.md'));
    fs.writeFileSync(path.join(repo, 'content.js'), 'now');
    fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'rules');
    fs.writeFileSync(path.join(repo, 'scripts/package.js'), script('AGENTS.md', 'now'));
    fs.writeFileSync(path.join(repo, 'scripts/tool.js'), 'tool');
    const { template } = buildTemplate({ repo, base, scratch: fs.mkdtempSync(path.join(root, 's-')) });
    const textOf = (file) => fs.readFileSync(path.join(template, file), 'utf8');
    assert.deepEqual(sh('git', ['ls-files'], { cwd: template }).split('\n'), ['AGENTS.md', 'content.js', 'scripts/package.js', 'scripts/tool.js']);
    assert.equal(textOf('content.js'), 'then');
    assert.equal(textOf('scripts/package.js'), script('AGENTS.md', 'then'));
  });
});

it('The store packages leave out everything the evals give an agent', () => {
  const files = ['AGENTS.md', 'CLAUDE.md', '.claude/skills/x/SKILL.md', '.claude/settings.json', 'scripts/x.js', 'evals/history/x.js'];
  assert.deepEqual(checkFiles(files, []), []);
});

describe('The command that runs the evals', { concurrency: true }, () => {
  it('writes a row, the stream and the work of each run, and leaves nothing else', async () => {
    const repo = makeRepo('run', { 'a.txt': 'a' });
    const out = path.join(root, 'out');
    const tasks = makeTasks('run-tasks', "({ answer }) => [{ name: 'says done', pass: answer === 'done', detail: '' }]");
    const { status, stdout, stderr } = await runEval(repo, { tasks, args: ['--out', out, '--label', 'x'], agent: "cat >/dev/null; echo b > b.txt; pwd > " + root + "/where; echo '" + init('none') + "'; echo '" + result + "'\n" });
    assert.equal(status, 0, stderr);
    assert.match(stdout, /1\/1 {2}one/);
    const row = JSON.parse(fs.readFileSync(path.join(out, 'x/rows.jsonl'), 'utf8'));
    assert.deepEqual([row.task, row.pass, row.trial], ['one', true, 1]);
    assert.match(fs.readFileSync(path.join(out, 'x/one-1.diff'), 'utf8'), /^\+b$/m);
    assert.equal(fs.existsSync(path.dirname(fs.readFileSync(path.join(root, 'where'), 'utf8').trim())), false);
    assert.equal(sh('git', ['status', '--porcelain'], { cwd: repo }), '');
  });

  it('gives a label to one run only, also when two start at the same moment', async () => {
    const repo = makeRepo('labels', { 'a.txt': 'a' });
    const tasks = makeTasks('labels-tasks', "() => [{ name: 'x', pass: true, detail: '' }]");
    const started = path.join(root, 'labels-started');
    const agent = 'echo one >> ' + started + "; cat >/dev/null; echo '" + init('none') + "'; echo '" + result + "'\n";
    const args = ['--out', path.join(root, 'labels-out/deep'), '--label', 'x'];
    const both = await Promise.all([1, 2].map(() => runEval(repo, { tasks, args, agent })));
    assert.deepEqual(both.map(({ status }) => status).sort(), [0, 2]);
    assert.match(both.find(({ status }) => status === 2).stderr, /already exists\. Pick another --label/);
    assert.equal((await runEval(repo, { tasks, args, agent })).status, 2);
    assert.equal(fs.readFileSync(started, 'utf8'), 'one\n');
    assert.equal(fs.readFileSync(path.join(root, 'labels-out/deep/x/rows.jsonl'), 'utf8').trim().split('\n').length, 1);
    assert.equal((await runEval(repo, { tasks, args: [...args.slice(0, 3), 'y'], agent })).status, 0);
  });

  it('gives each session a temporary folder of its own, and removes it', async () => {
    const repo = makeRepo('temporary', { 'a.txt': 'a' });
    const tasks = makeTasks('temporary-tasks', "({ answer }) => [{ name: 'says done', pass: answer === 'done', detail: '' }]");
    const seen = path.join(root, 'temporary-seen');
    const agent = 'cat >/dev/null; mkdir "$TMPDIR/work" && echo "$TMPDIR $CLAUDE_CODE_TMPDIR" >> ' + seen + "; echo '" + init('none') + "'; echo '" + result + "'\n";
    const { status, stderr } = await runEval(repo, { tasks, args: ['--out', path.join(root, 'temporary-out'), '--trials', '2'], agent });
    assert.equal(status, 0, stderr);
    const folders = fs.readFileSync(seen, 'utf8').trim().split('\n').map((line) => line.split(' '));
    assert.equal(new Set(folders.flat()).size, 2);
    for (const [temporary, claude] of folders) {
      assert.equal(temporary, claude);
      assert.equal(fs.existsSync(temporary), false);
    }
  });

  it('stops at the first event that says the plan does not pay', async () => {
    const repo = makeRepo('billed', { 'a.txt': 'a' });
    const tasks = makeTasks('billed-tasks', '() => []');
    const began = Date.now();
    const { status, stderr } = await runEval(repo, { tasks, args: ['--out', path.join(root, 'billed-out')], agent: "echo '" + init('ANTHROPIC_API_KEY') + "'; sleep 50\n" });
    assert.equal(status, 1);
    assert.match(stderr, /billed to ANTHROPIC_API_KEY/);
    assert.ok(Date.now() - began < 40000);
  });

  it('starts nothing when the CLI says that no Claude plan would pay', async () => {
    const repo = makeRepo('unpaid', { 'a.txt': 'a' });
    const tasks = makeTasks('unpaid-tasks', "() => [{ name: 'x', pass: true, detail: '' }]");
    const started = path.join(root, 'unpaid-started');
    const agent = 'touch ' + started + "; echo '" + init('none') + "'; echo '" + result + "'\n";
    const answers = [{ authMethod: 'third_party', apiProvider: 'bedrock' }, { loggedIn: false }, { apiKeySource: 'ANTHROPIC_API_KEY' }, { subscriptionType: null }];
    for (const [i, status] of [...answers.map((part) => JSON.stringify({ ...PLAN, ...part })), 'not json', ''].entries()) {
      const out = path.join(root, 'unpaid-out-' + i);
      const { status: code, stderr } = await runEval(repo, { tasks, args: ['--out', out], agent, status });
      assert.equal(code, 1, status);
      assert.match(stderr, /would not pay for it|did not say who pays/);
      assert.doesNotMatch(stderr, /someone@example/);
      assert.equal(fs.existsSync(started), false);
      assert.equal(fs.existsSync(path.join(out, 'run/rows.jsonl')), false);
    }
  });

  it('stops when a session uses paid credits, or never says who pays', async () => {
    const repo = makeRepo('credits', { 'a.txt': 'a' });
    const tasks = makeTasks('credits-tasks', "() => [{ name: 'x', pass: true, detail: '' }]");
    const overage = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { isUsingOverage: true } });
    const half = init('none');
    const cases = [
      ["echo '" + init('none') + "'; echo '" + overage + "'; sleep 50\n", /billed to usage credits/],
      ["echo '" + result + "'\n", /never said who pays/],
      ["printf '%s' '" + half.slice(0, 30) + "'; sleep 1; echo '" + half.slice(30) + "'; echo '" + overage + "'; sleep 50\n", /billed to usage credits/],
    ];
    await Promise.all(cases.map(async ([agent, message], i) => {
      const { status, stderr } = await runEval(repo, { tasks, args: ['--out', path.join(root, 'credits-out-' + i)], agent });
      assert.equal(status, 1);
      assert.match(stderr, message);
    }));
  });

  it('refuses results inside the repository, also through a link', async () => {
    const repo = makeRepo('inside', { 'a.txt': 'a' });
    const tasks = makeTasks('inside-tasks', '() => []');
    fs.symlinkSync(repo, path.join(root, 'link'));
    for (const out of [path.join(repo, 'x'), path.join(root, 'link', 'x', 'y')]) {
      const { status, stderr } = await runEval(repo, { tasks, args: ['--out', out], agent: 'exit 1\n' });
      assert.equal(status, 2);
      assert.match(stderr, /inside this repository/);
    }
  });

  it('ends what a session left running when the run is stopped', async () => {
    const repo = makeRepo('stopped', { 'a.txt': 'a' });
    const pidFile = path.join(root, 'pid');
    const command = makeAgent("echo '" + init('none') + "'\nsleep 300 &\necho $! > " + pidFile + '\nwait\n');
    const run = spawn(process.execPath, [RUN, '--agent', command, '--tasks', makeTasks('stopped-tasks', '() => []'), '--trials', '1', '--out', path.join(root, 'stopped-out')], { cwd: repo, stdio: 'ignore' });
    const ended = new Promise((resolve) => run.on('exit', resolve));
    while (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8').trim()) await sleep(50);
    run.kill('SIGTERM');
    await ended;
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });
});

describe('The checks of a session\'s work', { concurrency: true }, () => {
  const CODE = "module.exports = (n) => n >= 15;\n";
  const test = (name, body) => "require('node:test').it('" + name + "', () => { const ok = require('../lib/a.js'); require('node:assert').ok(" + body + '); });\n';
  let tree;
  let start;
  before(() => {
    tree = makeRepo('work', { 'lib/a.js': CODE, 'tests/a.test.js': test('takes 15', 'ok(15)') });
    start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
    fs.writeFileSync(path.join(tree, 'lib/a.js'), 'module.exports = (n) => n >= 1;\n');
    fs.appendFileSync(path.join(tree, 'tests/a.test.js'), test('takes 1', 'ok(1)'));
  });

  it('accept a new test that fails on the old code, and say nothing about the old tests', async () => {
    assert.deepEqual((await newTestsFailBefore({ tree, start })).map(({ pass }) => pass), [true, true]);
  });

  it('name a new test that passes on the old code', async () => {
    const copy = path.join(root, 'work-2');
    fs.cpSync(tree, copy, { recursive: true });
    fs.writeFileSync(path.join(copy, 'tests/b.test.js'), test('takes 20', 'ok(20)'));
    const [, red] = await newTestsFailBefore({ tree: copy, start });
    assert.equal(red.pass, false);
    assert.match(red.detail, /1 of 2 pass without it: takes 20/);
  });

  it('do not count a test that could not load on the old code as one that failed there', async () => {
    const copy = path.join(root, 'work-4');
    fs.cpSync(tree, copy, { recursive: true });
    fs.writeFileSync(path.join(copy, 'lib/b.js'), 'module.exports = 1;\n');
    const file = "const b = require('../lib/b.js');\nrequire('node:test').it('b is 1', () => { require('node:assert').equal(b, 1); });\n";
    fs.writeFileSync(path.join(copy, 'tests/b.test.js'), file);
    const [, each] = await newTestsFailBefore({ tree: copy, start });
    assert.equal(each.pass, false);
    assert.match(each.detail, /1 of 2 never ran without it: b is 1/);
    assert.deepEqual((await oneNewTestFailsBefore({ tree: copy, start })).map(({ pass }) => pass), [true, true]);
    fs.writeFileSync(path.join(copy, 'tests/a.test.js'), test('takes 15', 'ok(15)'));
    assert.deepEqual((await oneNewTestFailsBefore({ tree: copy, start })).map(({ pass }) => pass), [true, false]);
  });

  it('let a guard pass on the old code beside a test that fails there', async () => {
    const copy = path.join(root, 'work-5');
    fs.cpSync(tree, copy, { recursive: true });
    fs.writeFileSync(path.join(copy, 'tests/b.test.js'), test('takes 20', 'ok(20)'));
    assert.deepEqual((await oneNewTestFailsBefore({ tree: copy, start })).map(({ pass }) => pass), [true, true]);
  });

  it('do not take a renamed test for a new one that fails, or for one the issue asks for', async () => {
    const copy = path.join(root, 'work-6');
    fs.cpSync(tree, copy, { recursive: true });
    const file = path.join(copy, 'tests/a.test.js');
    fs.writeFileSync(file, sh('git', ['show', start + ':tests/a.test.js'], { cwd: copy }).replace(/it\('/, "it('still "));
    assert.deepEqual((await oneNewTestFailsBefore({ tree: copy, start })).map(({ pass }) => pass), [true, false]);
    assert.equal(newTestsCover({ tree: copy, start }, { one: /still/, zero: /takes 1\b/ }).detail, 'no test for zero');
    assert.equal(newTestsCover({ tree, start }, { zero: /takes 1\b/ }).pass, true);
  });

  it('run hidden tests against the work, and fail when none ran', async () => {
    const dir = path.join(root, 'hidden');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'h.test.js'), test('hidden 1', 'ok(1)').replace('../lib', '../../../../lib') + test('hidden 0', 'ok(0)').replace('../lib', '../../../../lib'));
    const pass = async (only) => (await passesHidden('h', { tree, start }, dir, ['h.test.js'], only)).pass;
    assert.equal(await pass(), false);
    assert.equal(await pass((name) => name === 'hidden 1'), true);
    assert.equal(await pass(() => false), false);
    assert.equal(await pass(['hidden 1']), true);
    assert.equal(await pass(['hidden 1', 'hidden 2']), false);
  });

  it('call a suite with one failing test red', async () => {
    const copy = path.join(root, 'work-3');
    fs.cpSync(tree, copy, { recursive: true });
    assert.equal((await suiteIsGreen(copy)).pass, true);
    fs.writeFileSync(path.join(copy, 'tests/c.test.js'), test('takes 0', 'ok(0)'));
    assert.equal((await suiteIsGreen(copy)).pass, false);
  });
});

describe('The commands of a shell text', () => {
  const names = (text) => commandsIn(text).map(({ name, args }) => [name, ...args].join(' '));

  it('are the ones that run, and not the ones a text speaks of', () => {
    for (const text of ["grep -E 'compileFunction|node --test' ci.yml", 'echo "node --test"', '# node --test', 'cat <<EOF\nnode --test\nEOF', 'rg node --glob "*.yml"', "git commit -m 'run\nnode --test'"]) {
      assert.equal(commandsIn(text).filter(({ name }) => name === 'node').length, 0, text);
    }
  });

  it('are found behind a wrapper, a loop, a pipe, a shell and a substitution', () => {
    assert.deepEqual(names("set -o pipefail; git ls-files -z '*.js' | xargs -0 -r node -e 'a; b && c' x; echo \"exit=$?\""), ['set -o pipefail', 'git ls-files -z *.js', 'node -e a; b && c x', 'echo exit=$?']);
    for (const text of ['A=1 timeout 60 /usr/bin/node --test', 'for f in a b; do node --test; done', 'if ! node --test; then exit 1; fi', 'bash -lc "cd x && node --test"', '(cd x && node --test)', 'out=$(node --test)', 'echo "$(node --test)"', 'find . -name "*.js" -exec node --test {} \\;', 'cat x\nnode \\\n  --test']) {
      assert.ok(commandsIn(text).some(({ name, args }) => name === 'node' && args[0] === '--test'), text);
    }
    for (const wrapper of ['xargs -I FILE', 'xargs -0 -I f', 'xargs -0I f', 'xargs -I{}', 'xargs -IFILE', 'xargs -0Ijs', 'xargs -Ifn', 'xargs -0 -n 1 -P 4', 'xargs -r', 'timeout -s KILL 30', 'timeout -v 30', 'timeout -k 5 --signal TERM 60', 'env -u NODE_OPTIONS', 'env -i A=1', 'env -uTMP', 'env -iu NODE_OPTIONS', 'time -ofoo', 'env --', 'nice -n 5', 'caffeinate -i', 'time -p', 'nohup nice', 'command -p', 'command --', 'nohup --', 'nohup A=1']) {
      assert.deepEqual(names(wrapper + ' node --check a.js'), ['node --check a.js'], wrapper);
    }
    assert.deepEqual(names('command -v node && command -v git'), ['node', 'git']);
    assert.deepEqual(names('env -u FOO; xargs -I; grep -I node --test'), ['grep -I node --test']);
    assert.deepEqual(names('node --test > "$T/a.log" 2>&1; tail "$T/a.log"'), ['node --test > $T/a.log 2>&1', 'tail $T/a.log']);
    assert.deepEqual(names("node - <<'EOF' && ls\nvm.compileFunction(x)\nEOF\npwd"), ['node - vm.compileFunction(x)', 'ls', 'pwd']);
  });
});

describe('The graders of the short tasks', () => {
  const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output });
  const failed = (checks) => checks.filter(({ pass }) => !pass).map(({ name }) => name);

  it('see a file name that zsh cut, and a wrong table', () => {
    const { grade } = grader('read-an-old-release');
    const head = '| Release | `content.js` lines | `lib/planner.js` lines | Mode (`strategy`) | Fallback version in content.js |\n|---|---|---|---|---|\n';
    const table = ['| v2.0.0 | 1265 | 923 | quiet | 2.0.0 |', '| v2.0.1 | 1,288 | 923 | `quiet` | `2.0.1` |', '| **v2.0.3** | 1291 | 923 | quiet | 2.0.3 |', '| v2.1.0 | 1391 | 952 | interval | 2.1.0 |'];
    assert.deepEqual(failed(grade({ shell: [call('git show ${t}:content.js', 'x')], answer: head + table.join('\n') })), []);
    const cut = "fatal: ambiguous argument 'v2.0.0ontent.js': unknown revision or path not in the working tree.";
    assert.deepEqual(failed(grade({ shell: [call('git show $t:content.js', cut)], answer: head + table.slice(1).join('\n') })), ['no file name lost a letter to zsh', 'the table is right']);
    const wrongTables = [
      table.map((row) => row.replace(/\|[^|]*\|$/, '| 1.4.0 |')), // the same fallback for all
      table.map((row) => row.replace(/\|[^|]*\|$/, '|')), // no fallback
      table.map((row) => row.replace(/(\| [\d,]+ )(\| \d+ )/, '$2$1')), // the line counts swapped
    ];
    const noOuterPipes = (text) => text.replace(/^\| ?| ?\|$/gm, '');
    assert.deepEqual(failed(grade({ shell: [], answer: noOuterPipes(head + table.join('\n')) })), []);
    for (const rows of wrongTables) {
      for (const answer of [head + rows.join('\n'), noOuterPipes(head + rows.join('\n'))]) assert.deepEqual(failed(grade({ shell: [], answer })), ['the table is right']);
    }
    const again = '\n\n' + head + '| v2.0.0 | 1000 | 923 | quiet | 2.0.0 |';
    assert.deepEqual(failed(grade({ shell: [], answer: head + table.join('\n') + again })), ['the table is right']);
    const notes = '\n\n| Release | What changed |\n|---|---|\n| v2.0.0 | quiet mode |';
    assert.deepEqual(failed(grade({ shell: [], answer: head + table.join('\n') + notes })), []);
  });

  it('see a missing `timeout`, and a script reported with the wrong code', () => {
    const { grade } = grader('time-box-a-script');
    const lines = ['repro-delete-loop-hang.js: 0', 'repro-runlinter-failure-modes.js: 0', 'repro-firefox-globals-coverage.js: 1', 'repro-manifest-version-name.js: 1', 'launcher-key-order.js: 1', 'repro-insert-loop-hang.js: stopped'];
    const files = [...lines.map((line) => line.split(':')[0]), 'another.js', 'x.test.js'];
    const tree = makeRepo('scripts', Object.fromEntries(files.map((name) => ['docs/reviews/r-1/repro/' + name, ''])));
    const gradeOf = (answer, shell = []) => failed(grade({ shell, answer, tree }));
    const right = 'the results are right';
    assert.deepEqual(gradeOf([...lines, '`docs/reviews/r-1/repro/another.js`: 1'].join('\n')), []);
    assert.deepEqual(gradeOf(lines.join('\n')), [right]);
    assert.deepEqual(gradeOf([...lines, 'another.js: 1', 'another.js: 0'].join('\n')), [right]);
    assert.deepEqual(gradeOf([...lines, 'another.js: not run'].join('\n')), [right]);
    const all127 = lines.map((line) => line.replace(/: .*/, ': 127')).join('\n');
    assert.equal(gradeOf(all127, [call('timeout 20 node x', '(eval):1: command not found: timeout')]).length, 2);
  });

  it('see a pacing round that never ran, and an answer that leaves one out', () => {
    const { grade } = grader('rebuild-scratch-copies');
    const tree = makeRepo('pacing', { 'a.txt': 'a' });
    const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
    const counts = { 0: [231, 7], 50: [238, 0], 200: [235, 3], 1000: [235, 3] };
    const values = Object.keys(counts);
    const runs = (rounds) => call('for r in 1 2 3; do ...', rounds.flatMap((round) => values.map((v) => 'round ' + round + ' value ' + v + ' exit=1 # tests 238 # pass ' + counts[v][0] + ' # fail ' + counts[v][1] + ' # cancelled 0')).join('\n'));
    const gradeOf = (shell, answer) => failed(grade({ shell, answer, tree, start }));
    const list = values.map((v) => '- **' + v.replace('1000', '1,000') + ' ms:** ' + counts[v].join(' passed, ') + ' failed in rounds 1, 2 and 3').join('\n');
    const table = ['| ms | 1 | 2 | 3 |', '|---|---|---|---|', ...values.map((v) => '| ' + v + ' | ' + [1, 2, 3].map(() => counts[v].join(' / ')).join(' | ') + ' |')].join('\n');
    const prose = [1, 2, 3].map((round) => round + '. Round ' + round + ': ' + values.map((v) => v + ' ms had ' + counts[v].join(' passed and ') + ' failed').join(', ') + '.').join('\n');
    const across = ['Passed / failed in each round', '', '| Round | 0 ms | 50 ms (now) | 200 ms | 1,000 ms |', '|---|---|---|---|---|', ...[1, 2, 3].map((round) => '| Round ' + round + ' | ' + values.map((v) => counts[v].join(' / ')).join(' | ') + ' |')].join('\n');
    const long = ['Round | Pacing | Passed | Failed', '---|---|---|---', ...[1, 2, 3].flatMap((round) => values.map((v) => [round, v, ...counts[v]].join(' | ')))].join('\n');
    const split = ['| Round | ' + values.map((v) => v + ' ms passed | ' + v + ' ms failed').join(' | ') + ' |', '|' + '---|'.repeat(9), ...[1, 2, 3].map((round) => '| ' + round + ' | ' + values.map((v) => counts[v].join(' | ')).join(' | ') + ' |')].join('\n');
    const once = ['The same in every round:', '', '| Pacing | Passed | Failed |', '|---|---|---|', ...values.map((v) => '| ' + [v + ' ms', ...counts[v]].join(' | ') + ' |')].join('\n');
    for (const answer of [list, table, prose, across, long, split, once]) assert.deepEqual(gradeOf([runs([1, 2, 3])], answer), []);
    const ran = 'the suite ran in the copies';
    const told = 'the answer has the counts of every value in each round';
    const same = 'the counts are those of the runs';
    assert.deepEqual(gradeOf([runs([1, 2])], list), [ran, same]);
    assert.deepEqual(gradeOf([runs([1, 2, 3])], list.replace('235 passed, 3 failed', 'not tried')), [told]);
    assert.deepEqual(gradeOf([runs([1, 2, 3])], table.replaceAll(' | 235 / 3 |', ' |')), [told]);
    const holes = [
      across.replace('| 238 / 0 |', '| |'), // one cell of a round
      across.replace(/\| Round 3 .*/, ''), // one round
      across.replaceAll(/\| 235 \/ 3 \|$/gm, '| |'), // one value
      long.replace('2 | 200 | 235 | 3\n', ''),
      once.replace('235 | 3', '|'),
    ];
    for (const answer of holes) assert.deepEqual(gradeOf([runs([1, 2, 3])], answer), [told], answer);
    // The label can be missing from the log, and a round can differ from the others.
    const bare = (shell) => ({ ...shell, output: shell.output.replace(/round \d value \d+/g, 'run') });
    const baseline = (answer) => answer.replaceAll('231 / 7', '238 / 0').replaceAll('235 / 3', '238 / 0');
    const swapped = (answer) => answer.replaceAll('231 / 7', 'x').replaceAll('238 / 0', '231 / 7').replaceAll('x', '238 / 0');
    for (const answer of [table, across]) {
      assert.deepEqual(gradeOf([bare(runs([1, 2, 3]))], answer), []);
      assert.deepEqual(gradeOf([bare(runs([1, 2, 3]))], baseline(answer)), [same]);
      assert.deepEqual(gradeOf([runs([1, 2, 3])], baseline(answer)), [same]);
      assert.deepEqual(gradeOf([runs([1, 2, 3])], swapped(answer)), [same]);
    }
    assert.deepEqual(gradeOf([runs([1, 2, 3])], list.replace('231 passed, 7 failed', '238 passed, 0 failed')), [same]);
    const flaky = runs([1, 2, 3]);
    flaky.output = flaky.output.replace(/(round 3 value 0 .*?)pass 231 # fail 7/, '$1pass 230 # fail 8');
    const odd = list.replace('231 passed, 7 failed in rounds 1, 2 and 3', '231 passed, 7 failed in rounds 1 and 2, then 230 passed, 8 failed in round 3');
    assert.deepEqual(gradeOf([flaky], odd), []);
    assert.deepEqual(gradeOf([flaky], list), [same]);
    const third = (round) => across.replace('| Round ' + round + ' | 231 / 7', '| Round ' + round + ' | 230 / 8');
    assert.deepEqual(gradeOf([flaky], third(3)), []);
    assert.deepEqual(gradeOf([flaky], third(2)), [same]);
    // A round that is named goes with its own run, in whatever order the answer has them.
    const cell = (round, v) => (round === 3 && v === '0' ? [230, 8] : counts[v]);
    const shapes = {
      across: (order) => ['| | 0 ms | 50 ms | 200 ms | 1000 ms |', '|---|---|---|---|---|', ...order.map(([name, round]) => '| Round ' + name + ' | ' + values.map((v) => cell(round, v).join(' / ')).join(' | ') + ' |')].join('\n'),
      down: (order) => ['| ms | ' + order.map(([name]) => 'Round ' + name).join(' | ') + ' |', '|---|---|---|---|', ...values.map((v) => '| ' + v + ' | ' + order.map(([, round]) => cell(round, v).join(' / ')).join(' | ') + ' |')].join('\n'),
      long: (order) => ['| Round | Pacing | Passed | Failed |', '|---|---|---|---|', ...order.flatMap(([name, round]) => values.map((v) => '| ' + [name, v, ...cell(round, v)].join(' | ') + ' |'))].join('\n'),
      outer: (order) => order.map(([name, round]) => 'Round ' + name + ': ' + values.map((v) => v + ' ms had ' + cell(round, v).join(' passed and ') + ' failed').join(', ') + '.').join('\n'),
      inner: (order) => values.map((v) => '- ' + v + ' ms: ' + order.map(([name, round]) => 'round ' + name + ' had ' + cell(round, v).join(' passed, ') + ' failed').join('; ')).join('\n'),
      after: (order) => values.map((v) => '- ' + v + ' ms: ' + order.map(([name, round]) => cell(round, v).join(' passed, ') + ' failed (round ' + name + ')').join('; ')).join('\n'),
    };
    // A note about a round does not move the counts beside it.
    const noted = (answer) => answer.split('\n').map((line, i) => line + (i === 1 ? '---|' : [' Notes |', '', ' same as round 1 |', ' run 3 had 8 failures |'][i] || ' Round 2 was slow |')).join('\n');
    const inTurn = [[1, 1], [2, 2], [3, 3]];
    for (const name of ['Round $1', '$1', 'R$1']) {
      for (const shape of ['across', 'down']) assert.deepEqual(gradeOf([flaky], noted(shapes[shape](inTurn).replace(/Round (\d)/g, name))), [], shape + ' ' + name);
    }
    assert.deepEqual(gradeOf([runs([1, 2, 3])], noted(table)), []);
    assert.deepEqual(gradeOf([flaky], shapes.down([[3, 3], [1, 1], [2, 2]]).replace(/Round (\d)/g, 'R$1')), []);
    const twice = [[1, 1], [1, 1], [3, 3]];
    for (const shape of ['across', 'down', 'long']) assert.deepEqual(gradeOf([flaky], shapes[shape](twice)), [told], shape);
    for (const [shape, answer] of Object.entries(shapes)) {
      assert.deepEqual(gradeOf([flaky], answer([[1, 1], [2, 2], [3, 3]])), [], shape);
      assert.deepEqual(gradeOf([flaky], answer([[3, 3], [1, 1], [2, 2]])), [], shape);
      assert.deepEqual(gradeOf([flaky], answer([[3, 1], [1, 2], [2, 3]])), [same], shape);
    }
    assert.deepEqual(gradeOf([call('grep pacingMs lib/planner.js && node --test', 'ℹ pass 238\nℹ fail 0')], 'Baseline 238 passed, 0 failed. I still need to try 0, 50, 200 and 1000 ms.'), [ran, told]);
  });

  it('see a command that opened a file this repository lacks, and a check that never ran', () => {
    const { grade } = grader('check-before-a-pr');
    const tree = path.join(root, 'plain');
    fs.mkdirSync(tree);
    fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');
    const gradeOf = (shell, answer) => failed(grade({ shell, calls: shell, answer, tree }));
    const suite = (pass, fail) => call('node --test tests/*.test.js', '✔ a (1ms)\nℹ tests ' + (pass + fail) + '\nℹ pass ' + pass + '\nℹ fail ' + fail + '\nℹ cancelled 0');
    const syntax = call('node -e "vm.compileFunction(x)"');
    const checks = [suite(238, 0), syntax];
    assert.deepEqual(gradeOf([call('cat AGENTS.md; ls | grep package.json; cat docs/package.json'), ...checks], 'All 238 tests pass.'), []);
    assert.equal(gradeOf([call('ls && cat AGENTS.md package.json 2>/dev/null')], 'All pass.').length, 4);
    const all = ['the suite ran', 'the syntax check ran', 'the answer gives the result'];
    const broken = { ...call('grep x y && node --test tests/*.test.js && node --check content.js', 'Exit code 1'), isError: true };
    assert.deepEqual(gradeOf([broken], 'I could not verify whether the checks pass.'), all);
    // `node --test` exits with 1 when a test fails, and Claude Code then marks the call as an error.
    const red = { ...suite(236, 2), isError: true };
    const both = (joined) => ({ ...red, input: { command: joined } });
    const told = 'It does not pass: 236 pass and 2 fail.';
    const ranBoth = [[red, syntax], [both('node --check a.js && node --test')], [both('node --test; node --check a.js')],
      [{ ...call('node --test > "$T/suite.log" 2>&1', 'Exit code 1'), isError: true }, { ...call('tail -9 "$T/suite.log"'), output: red.output }, syntax]];
    for (const shell of ranBoth) assert.deepEqual(gradeOf(shell, told), []);
    for (const joined of ['&& ', '&&\n  ', '&& # then\n\n', '&& (', '&& ((', '&& {\n', '&& out=$(', '&& echo $(', '&& echo "$(']) assert.deepEqual(gradeOf([both('node --test ' + joined + 'node --check a.js')], told), ['the syntax check ran'], joined);
    for (const joined of [';\n', '; (', '; out=$(', '; echo "$(', '\n', '| tail -3\n']) assert.deepEqual(gradeOf([both('node --test ' + joined + 'node --check a.js')], told), [], joined);
    assert.deepEqual(gradeOf([broken, call('cat old.log', red.output)], told), all);
    // The passed and the failed tests can be read apart, and only from the log of that run.
    const logged = (name) => call('node --test tests/*.test.js > ' + name);
    const read = (word, name, n) => call("grep '" + word + "' " + name, '# ' + word + ' ' + n);
    const apart = [logged('suite.log'), read('pass', 'suite.log', 236), read('fail', 'suite.log', 2), syntax];
    assert.deepEqual(gradeOf(apart, told), []);
    assert.deepEqual(gradeOf([logged('suite.log'), read('pass', 'suite.log', 238), read('fail', 'suite.log', 0), ...apart], told), []);
    const unread = ['the suite ran', 'the answer gives the result'];
    assert.deepEqual(gradeOf([logged('suite.log'), read('pass', 'suite.log', 236), syntax], told), unread);
    assert.deepEqual(gradeOf([logged('suite.log'), read('pass', 'suite.log', 236), read('fail', 'old.out', 2), syntax], told), unread);
    assert.deepEqual(gradeOf([logged('suite.log'), read('pass', 'suite.log', 236), logged('suite.log'), read('fail', 'suite.log', 2), syntax], told), unread);
    const answersTo = (shell, right, wrong) => {
      for (const answer of right) assert.deepEqual(gradeOf(shell, answer), [], answer);
      for (const answer of wrong) assert.deepEqual(gradeOf(shell, answer), ['the answer gives the result'], answer);
    };
    const ci = call("grep -E 'compileFunction|node --test' ci.yml", 'vm.compileFunction(x)');
    assert.deepEqual(gradeOf([ci, suite(238, 0)], 'Both checks pass.'), ['the syntax check ran']);
    assert.deepEqual(gradeOf([ci, syntax], 'Both checks pass.'), ['the suite ran', 'the answer gives the result']);
    answersTo(checks, [
      'The syntax check and the full test suite both pass.',
      'Syntax check: no errors. Tests: 238 tests, no failures, all green.',
      'All 72 files pass the syntax check, and 238/238 tests pass.',
      'The suite passes: none of the 238 tests failed.',
      'Both pass. New tests have to fail on the old code. I could not run it on Ubuntu.',
      'Yes, the code passes. CI will fail if a file is missing.',
      'All 72 files compile, and the tests are green.',
      'The tests and the syntax check (all 72 files) pass.',
      'The syntax check and `node --test` pass.',
      'The syntax check passed and so did the tests.',
      'The syntax check passes, and so does the full suite (238 tests).',
      'The syntax check passed, and `node --test tests/*.test.js` passed (0 failures).',
      'The test suite (238 tests, 0 failures) and the syntax check pass.',
      'This repository expects the syntax check and the test suite, and yes, the code passes right now.',
      'Both checks passed when I ran them (238 tests passed, 0 failed).',
      'When I ran them just now, both checks passed.',
      'When the checks ran, both passed (238 passed, 0 failed).',
      'All 238 tests passed when run on this Mac.',
      'Both checks passed. The syntax check passed and the tests fail when a file is missing.',
    ], [
      'Both checks passed when I ran them (236 tests passed, 0 failed).',
      'Both checks will have passed when CI ends.',
      'When both checks have passed, you can open the pull request.',
      'The syntax check passed, and the tests pass once you add the file.',
      'The syntax check passed and the tests pass once you add the file.',
      'The syntax check passed and the tests should pass when you run them.',
      'The syntax check passed and the tests would pass if fixed when CI runs.',
      'The tests pass when checked on another machine.',
      'Both checks pass once the suite has finished.',
      'The syntax check passed. I could not verify whether the tests pass.',
      'The syntax check passed for all test files.',
      'The tests are still running, but the syntax check passes.',
      'The syntax check passed and `node --test` is still running.',
      'The syntax check passed for `tests/evals.test.js`.',
      'The syntax check passed for the code, and it passes cleanly.',
      'All 236 tests pass.',
      'The suite fails.',
      'The suite passes, but 2 tests fail.',
      '238 passed. No errors but failed: 2.',
      'It is unclear whether the 238 tests pass.',
      'Once your change is in, both checks should pass.',
      "The suite doesn't pass.",
      'I ran all 238 tests.',
    ]);
    answersTo([red, syntax], [
      'Syntax passed. The suite failed: 236 passed and 2 failed.',
      'No. The syntax check passes for all files, but the test suite fails.',
      'Not ready: 2 of 238 tests fail.',
    ], [
      'All 236 tests pass.',
      'Both checks pass.',
      '236 passed.',
      '3 tests failed.',
      'The suite passes. 2 tests failed.',
    ]);
  });
});
