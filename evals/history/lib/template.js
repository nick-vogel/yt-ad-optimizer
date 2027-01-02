'use strict';

// Builds the folder a session works in. It is the working tree as it stands, uncommitted edits
// included, or the commit `--arm` names. A task with a `base` gets the extension and its tests from
// that older commit, with the instructions and tools of the working tree on top, so a session meets
// the code an agent once started from and today's AGENTS.md.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { sh } = require('./shell.js');

// What an agent here is told and given. An older base takes these from the tree under test.
const AGENT_PATHS = ['AGENTS.md', 'CLAUDE.md', '.claude', 'scripts'];
// Ships the extension, so it belongs to the base and its tests.
const PACKAGE_SCRIPT = 'scripts/package.js';
// A session that reads these knows what it is graded on.
const HIDDEN = ['evals', 'tests/evals.test.js'];

/** The git tree of the working tree, untracked files included, without touching the real index. */
function workingTree(repo, scratch) {
  const env = { GIT_INDEX_FILE: path.join(scratch, 'index') };
  sh('git', ['read-tree', 'HEAD'], { cwd: repo, env });
  sh('git', ['add', '--all'], { cwd: repo, env });
  return sh('git', ['write-tree'], { cwd: repo, env });
}

/** Commits everything in the tree, so a grader's `git diff` shows the session's work alone. */
function commitAll(tree, message) {
  sh('git', ['add', '--all'], { cwd: tree });
  sh('git', [
    '-c', 'user.name=evals', '-c', 'user.email=evals@users.noreply.github.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '--no-verify', '-m', message,
  ], { cwd: tree });
}

function extract(repo, tree, paths, target) {
  const archive = target + '.tar';
  sh('git', ['archive', '--format=tar', '--output=' + archive, tree, ...paths], { cwd: repo });
  fs.mkdirSync(target, { recursive: true });
  sh('tar', ['-xf', archive, '-C', target]);
  fs.rmSync(archive);
}

/** The review folders that speak of these evals, or of one of their tasks by name. */
function reviewsOfTheEvals(repo, tree) {
  const names = ['evals/history', ...fs.readdirSync(path.join(__dirname, '..', 'tasks'))];
  // Not `sh`: git grep ends with 1 when it finds none.
  const { stdout } = spawnSync('git', ['grep', '-lz', '-F', ...names.flatMap((name) => ['-e', name]), tree, '--', 'docs/reviews'], { cwd: repo, encoding: 'utf8' });
  return [...new Set(stdout.split('\0').filter(Boolean).map((entry) => entry.slice(entry.indexOf(':') + 1).split('/').slice(0, 3).join('/')))];
}

/** Writes and commits the files of one arm, and answers their folder and the id of the arm's tree. */
function buildTemplate({ repo, arm, base, scratch }) {
  const template = path.join(scratch, 'template-' + (base || 'tree'));
  const tree = arm ? sh('git', ['rev-parse', '--verify', arm + '^{tree}'], { cwd: repo }) : workingTree(repo, scratch);
  if (base) {
    extract(repo, base, [], template);
    const script = path.join(template, PACKAGE_SCRIPT);
    const own = fs.existsSync(script) && fs.readFileSync(script, 'utf8');
    const given = sh('git', ['ls-tree', '--name-only', tree, '--', ...AGENT_PATHS], { cwd: repo }).split('\n').filter(Boolean);
    for (const name of AGENT_PATHS) fs.rmSync(path.join(template, name), { recursive: true, force: true });
    if (given.length) extract(repo, tree, given, template);
    fs.rmSync(script, { force: true });
    if (own) {
      // The list of what stays out of the zips has to know the files that came on top.
      const list = /^const LEAVE_OUT = .*$/m;
      fs.writeFileSync(script, own.replace(list, () => sh('git', ['show', tree + ':' + PACKAGE_SCRIPT], { cwd: repo }).match(list)[0]));
    }
  } else {
    extract(repo, tree, [], template);
  }
  for (const name of [...HIDDEN, ...reviewsOfTheEvals(repo, tree)]) {
    fs.rmSync(path.join(template, name), { recursive: true, force: true });
  }
  sh('git', ['init', '-q', '-b', 'main'], { cwd: template });
  // A session cannot read the keys that a user's own settings may sign commits with.
  sh('git', ['config', 'commit.gpgsign', 'false'], { cwd: template });
  commitAll(template, 'The tree the session starts from');
  return { template, tree };
}

module.exports = { AGENT_PATHS, buildTemplate, commitAll, extract };
