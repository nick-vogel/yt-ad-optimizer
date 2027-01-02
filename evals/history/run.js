'use strict';

// The history evals: work that agents in this repository got wrong, given to real Claude Code
// sessions and graded by scripts. evals/history/README.md says how to add a task and tune one.
//
//   node evals/history/run.js --out <dir> [--task <id>]... [--trials 3] [--jobs 3] [--arm <commit>]
//                             [--label <name>] [--model <id>] [--effort <level>] [--no-user]
//                             [--append-system-prompt-file <file>] [--keep]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { buildTemplate, commitAll } = require('./lib/template.js');
const { defaults, isStopping, runSession, sessionArgs, stopSessions } = require('./lib/session.js');
const { sh } = require('./lib/shell.js');
const { readTranscript } = require('./lib/transcript.js');

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    task: { type: 'string', multiple: true },
    trials: { type: 'string', default: '3' },
    jobs: { type: 'string', default: '3' },
    arm: { type: 'string' },
    label: { type: 'string', default: 'run' },
    model: { type: 'string', default: defaults.model },
    effort: { type: 'string', default: defaults.effort },
    'no-user': { type: 'boolean', default: false },
    'append-system-prompt-file': { type: 'string' },
    keep: { type: 'boolean', default: false },
    // The tests' stand-ins for the CLI and the task set.
    agent: { type: 'string', default: 'claude' },
    tasks: { type: 'string', default: path.join(__dirname, 'tasks') },
  },
});

function refuse(message) {
  console.error(message);
  process.exit(2);
}

const real = fs.realpathSync.native;
const repo = real(sh('git', ['rev-parse', '--show-toplevel']));
const gitDir = real(sh('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']));
// Git lists a worktree until it is pruned, also when its folder is gone.
const checkouts = sh('git', ['worktree', 'list', '--porcelain']).split('\n')
  .filter((line) => line.startsWith('worktree '))
  .map((line) => line.slice('worktree '.length))
  .filter((folder) => fs.existsSync(folder))
  .map((folder) => real(folder));

function isIn(folder, name) {
  const from = path.relative(folder, name);
  return from === '' || (from !== '..' && !from.startsWith('..' + path.sep));
}

/** Whether the path leads into a checkout of the repository, once every link in it is followed. */
function isInRepo(name) {
  const identityOf = (folder) => { const { dev, ino } = fs.statSync(folder); return dev + ':' + ino; };
  // By identity and not by name: macOS has a second path to every folder, under /System/Volumes/Data.
  const kept = new Set([repo, gitDir, ...checkouts].map(identityOf));
  let folder = path.resolve(name);
  while (!fs.existsSync(folder)) folder = path.dirname(folder);
  for (folder = real(folder); ; folder = path.dirname(folder)) {
    if (kept.has(identityOf(folder))) return true;
    if (folder === path.dirname(folder)) return false;
  }
}

const [trials, jobs] = [values.trials, values.jobs].map(Number);
if (![trials, jobs].every((count) => Number.isInteger(count) && count > 0)) refuse('--trials and --jobs are whole numbers from 1');
if (!/^\w[\w.-]*$/.test(values.label)) refuse('--label is one folder name');
if (!values.out) refuse('--out <dir> names a folder for the rows and the streams');
const out = path.join(path.resolve(values.out), values.label);
if (isInRepo(out)) refuse('--out is inside this repository, and a stream is private');

const ids = values.task ? [...new Set(values.task)]
  : fs.readdirSync(values.tasks, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
if (!ids.every((id) => /^\w[\w.-]*$/.test(id))) refuse('--task is the name of one task');
const tasks = ids.map((id) => {
  const dir = path.resolve(values.tasks, id);
  return { id, prompt: fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8'), ...require(path.join(dir, 'grade.js')) };
});

fs.mkdirSync(path.dirname(out), { recursive: true });
try {
  // Not recursive, so of two runs that start at the same moment only one gets the folder.
  fs.mkdirSync(out);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  refuse(out + ' already exists. Pick another --label');
}
const scratch = real(fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-evals-')));
// `sessionSettings` closes ~/.t3 whole, and it can hold a hundred worktrees.
const closed = [...new Set([repo, gitDir, ...checkouts.filter((folder) => !isIn(path.join(real(os.homedir()), '.t3'), folder)), real(out)])];
if (![os.homedir(), scratch].some((folder) => isIn(real(values.out), real(folder)))) closed.push(real(values.out));

const queue = [];

/** Ends what still runs, then removes the runs' folders, in that order: a live session writes to them. */
async function cleanUp() {
  queue.length = 0;
  await stopSessions();
  if (values.keep) console.log('The folders are in ' + scratch);
  else fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}

// A session does not share the terminal's process group, so a closed terminal has to end it here.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) {
  process.on(signal, async () => { await cleanUp(); process.exit(1); });
}

const rows = [];
const templates = new Map();

async function runOne(task, trial) {
  const { template, tree: arm } = templates.get(task.base);
  const tree = path.join(scratch, task.id + '-' + trial);
  const limits = { turns: defaults.turns, minutes: defaults.minutes, ...task.limits };
  fs.cpSync(template, tree, { recursive: true, verbatimSymlinks: true });
  try {
    if (task.setup) commitAll(tree, task.setup({ tree, repo }) || 'The start of the task');
    const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
    const session = await runSession({
      command: values.agent,
      args: sessionArgs({
        model: values.model, effort: values.effort, turns: limits.turns, user: !values['no-user'], closed,
        systemPromptFile: values['append-system-prompt-file'] && path.resolve(values['append-system-prompt-file']),
      }),
      cwd: tree,
      prompt: task.prompt,
      minutes: limits.minutes,
    });
    if (!session) return;
    fs.writeFileSync(path.join(out, task.id + '-' + trial + '.jsonl'), session.stream);
    const transcript = readTranscript(session.stream);
    const ended = session.timedOut ? 'stopped after ' + limits.minutes + ' minutes' : transcript.ended;
    const checks = ended === 'success'
      ? await task.grade({ ...transcript, tree, start, repo })
      : [{ name: 'the session ends', pass: false, detail: (ended + ' ' + session.stderr).trim() }];
    sh('git', ['add', '--intent-to-add', '--all'], { cwd: tree });
    const diff = sh('git', ['diff', start], { cwd: tree });
    if (diff) fs.writeFileSync(path.join(out, task.id + '-' + trial + '.diff'), diff + '\n');
    const row = {
      label: values.label, task: task.id, trial, pass: checks.every(({ pass }) => pass), checks, arm,
      model: values.model, effort: values.effort, user: !values['no-user'],
      version: transcript.init && transcript.init.claude_code_version, seconds: session.seconds, ...transcript.usage,
    };
    rows.push(row);
    fs.appendFileSync(path.join(out, 'rows.jsonl'), JSON.stringify(row) + '\n');
    console.log([
      (row.pass ? 'pass' : 'FAIL') + '  ' + task.id + ' ' + trial + '  ' + row.turns + ' turns, ' + row.seconds + 's',
      ...checks.filter(({ pass }) => !pass).map(({ name, detail }) => '        ' + name + ': ' + detail),
    ].join('\n'));
  } finally {
    if (!values.keep) fs.rmSync(tree, { recursive: true, force: true, maxRetries: 5 });
  }
}

function summary() {
  console.log('\n' + values.label);
  for (const { id } of tasks) {
    const own = rows.filter(({ task }) => task === id);
    const mean = (key) => Math.round(own.reduce((sum, row) => sum + row[key], 0) / own.length);
    console.log('  ' + own.filter(({ pass }) => pass).length + '/' + own.length + '  ' + id
      + (own.length ? '  (mean ' + mean('turns') + ' turns, ' + mean('seconds') + 's)' : ''));
  }
  console.log('  ' + rows.filter(({ pass }) => pass).length + '/' + rows.length + '  all');
}

async function main() {
  try {
    // All of them first, so an edit made during the run cannot reach a later session.
    for (const base of new Set(tasks.map((task) => task.base))) templates.set(base, buildTemplate({ repo, arm: values.arm, base, scratch }));
    for (let trial = 1; trial <= trials; trial++) tasks.forEach((task) => queue.push([task, trial]));
    await Promise.all(Array.from({ length: jobs }, async () => {
      for (let next = queue.shift(); next && !isStopping(); next = queue.shift()) await runOne(...next);
    }));
  } finally {
    await cleanUp();
  }
  summary();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
