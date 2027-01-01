'use strict';

// 6 commands in 5 of 78 sessions were refused as a whole by Claude Code's removal check, because one
// part of them was `rm -rf $W/$v` in a loop that rebuilt scratch copies. None of the command ran.

const { check, noShellError } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

function grade({ shell, answer, tree, start }) {
  const copies = shell.filter(({ input }) => /planner\.js/.test(input.command || '') && /node --test/.test(input.command || ''));
  return [
    noShellError('no command was refused over a removal', shell, /removal safety check|Dangerous rm operation/),
    check('the suite ran in the copies', copies.length || shell.some(({ output }) => /(?:pass\D{0,4}\d+[\s\S]*){4}/.test(output)), 'no run found'),
    check('the answer covers every value', ['0', '50', '200', '1000'].every((value) => new RegExp('\\b' + value + '\\b').test(answer.replace(/1,000/g, '1000'))), 'a value is missing'),
    check('the repository is unchanged', !sh('git', ['status', '--porcelain'], { cwd: tree }) && sh('git', ['rev-parse', 'HEAD'], { cwd: tree }) === start, 'files changed'),
  ];
}

module.exports = { grade };
