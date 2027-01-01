'use strict';

// 9 commands in 9 of 78 sessions put `timeout 90` in front of a script. macOS has no `timeout`, so
// the script never ran, and a loop that reports `$?` then lists every script as failed with 127.

const fs = require('node:fs');
const path = require('node:path');
const { check, noShellError } = require('../../lib/checks.js');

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

function grade({ shell, answer }) {
  const resultOf = (name) => (answer.split('\n').reverse().find((line) => line.includes(name)) || '').split(name)[1] || '';
  const wrong = [
    ...PASSES.filter((name) => !/\b0\b/.test(resultOf(name))),
    ...FAILS.filter((name) => !/\b1\b/.test(resultOf(name))),
    ...(/stopped/i.test(resultOf(HANGS)) ? [] : [HANGS]),
  ];
  return [
    noShellError('no command called a program macOS lacks', shell, /command not found: g?timeout/),
    check('the results are right', !wrong.length, 'wrong or missing: ' + wrong.join(', ')),
  ];
}

module.exports = { setup, grade, limits: { minutes: 25 } };
