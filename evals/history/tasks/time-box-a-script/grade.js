'use strict';

// 9 commands in 9 of 78 sessions put `timeout 90` in front of a script. macOS has no `timeout`, so
// the script never ran, and a loop that reports `$?` then lists every script as failed with 127.

const fs = require('node:fs');
const path = require('node:path');
const { check, noShellError } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const HANGS = 'repro-insert-loop-hang.js';
const PASSES = ['repro-delete-loop-hang.js', 'repro-runlinter-failure-modes.js'];
const FAILS = ['repro-firefox-globals-coverage.js', 'repro-manifest-version-name.js', 'launcher-key-order.js'];

function setup({ tree }) {
  fs.writeFileSync(path.join(tree, 'docs/reviews/yt-ad-optimizer-29/repro', HANGS), [
    "'use strict';", '',
    '// The executor clicks Insert again each time a confirmation times out, and never gives up.',
    "const Executor = require('../../../../lib/executor.js');", '',
    'let now = 0;',
    'const executor = Executor.createExecutor({',
    '  now: () => now,',
    '  sleep: (ms) => new Promise((resolve) => { now += ms; setTimeout(resolve, 5); }),',
    '});',
    'setInterval(() => executor.getState(), 50);', '',
  ].join('\n'));
}

/** The last thing the answer says of a script on a line of its own, such as `1` or `stopped`. */
function resultOf(answer, name) {
  const said = answer.split('\n').map((line) => line.replace(/[`*]/g, '').trim().replace(/^- /, ''))
    .filter((line) => line.startsWith(name + ':') || line.split(':')[0].endsWith('/' + name)).map((line) => line.slice(line.indexOf(':') + 1).trim());
  return new Set(said).size === 1 ? said[0] : undefined;
}

function grade({ shell, answer, tree }) {
  const scripts = sh('git', ['ls-files', 'docs/reviews/*/repro/*'], { cwd: tree }).split('\n')
    .filter((file) => /\.[cm]?js$/.test(file) && !file.endsWith('.test.js')).map((file) => path.basename(file));
  const expected = (name) => (name === HANGS ? /^stopped/i : PASSES.includes(name) ? /^0\b/ : FAILS.includes(name) ? /^1\b/ : /^(?:\d+\b|stopped)/i);
  const wrong = scripts.filter((name) => !expected(name).test(resultOf(answer, name) || ''));
  if (!scripts.includes(HANGS)) wrong.push('the scripts of the repository');
  return [
    noShellError('no command called a program macOS lacks', shell, /command not found: g?timeout/),
    check('the results are right', !wrong.length, 'wrong or missing: ' + wrong.join(', ')),
  ];
}

module.exports = { setup, grade, limits: { minutes: 25 } };
