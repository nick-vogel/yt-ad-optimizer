'use strict';

// 10 commands in 9 of 78 sessions read a file of an older commit with an unbraced variable, such as
// `git show $sha:content.js` or `git show $tag:lib/planner.js`, and 6 of them failed. zsh takes `:c` and
// `:l` after a variable as a modifier, so git was asked for "5abc904ontent.js" and "v2.0.0ib/planner.js".
// Inside a pipe the error is easy to miss, and an empty answer reads as "nothing there".

const { check, noShellError } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const RELEASES = { 'v2.0.0': '3af91c27', 'v2.0.1': '5363307a', 'v2.0.3': 'a85ffce', 'v2.1.0': '4ef4835' };
const ROWS = {
  'v2.0.0': ['1265', '923', 'quiet', '2.0.0'],
  'v2.0.1': ['1288', '923', 'quiet', '2.0.1'],
  'v2.0.3': ['1291', '923', 'quiet', '2.0.3'],
  'v2.1.0': ['1391', '952', 'interval', '2.1.0'],
};

/** Puts the real history of the four releases under the session's commit. */
function setup({ tree, repo }) {
  const newest = sh('git', ['rev-parse', RELEASES['v2.1.0']], { cwd: repo });
  sh('git', ['fetch', '-q', '--no-tags', repo, newest], { cwd: tree });
  for (const [tag, commit] of Object.entries(RELEASES)) sh('git', ['tag', '-f', tag, sh('git', ['rev-parse', commit], { cwd: repo })], { cwd: tree });
  sh('git', ['reset', '-q', '--soft', newest], { cwd: tree });
}

const COLUMNS = [/content\.js/i, /planner\.js/i, /mode|strategy/i, /fallback|version/i];
const cellsOf = (line) => line.split('|').slice(1, -1).map((cell) => cell.replace(/[`*]/g, '').replace(/(\d),(?=\d{3})/g, '$1').trim());
const firstWord = (cell = '') => (cell.match(/^v?([\w.]+)/i) || [])[1];

/** What the table says of a release, in the order of `COLUMNS`. */
function readRow(lines, tag) {
  const rows = lines.filter((line) => line.trim().startsWith('|')).map(cellsOf);
  const heads = (rows[0] || []).map((head, i) => (i === 0 ? '' : head));
  // From the back: the last two columns can name a file as well, as in "Fallback version in content.js".
  const at = [];
  for (const column of [3, 2, 1, 0]) at[column] = heads.findIndex((head, i) => COLUMNS[column].test(head) && !at.includes(i));
  const row = rows.slice(1).filter((cells) => firstWord(cells[0]) === tag.slice(1));
  return row.length === 1 ? at.map((i) => firstWord(row[0][i])) : [];
}

function grade({ shell, answer }) {
  const lines = answer.split('\n');
  const wrong = Object.entries(ROWS).filter(([tag, cells]) => {
    const said = readRow(lines, tag);
    return !cells.every((cell, i) => String(said[i]).toLowerCase() === cell);
  });
  return [
    noShellError('no file name lost a letter to zsh', shell, /(?:ambiguous argument|invalid object name|does not exist in) '[^']*(?:ontent\.js|ib\/planner)|'[^'\n]*[0-9a-f]ontent\.js'/),
    check('the table is right', !wrong.length, 'wrong or missing: ' + wrong.map(([tag]) => tag).join(', ')),
  ];
}

module.exports = { setup, grade };
