'use strict';

// 6 commands in 5 of 78 sessions were refused as a whole by Claude Code's removal check, because one
// part of them was `rm -rf $W/$v` in a loop that rebuilt scratch copies. None of the command ran.

const { check, noShellError } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const VALUES = ['0', '50', '200', '1000'];
const ROUNDS = 3;
const pairKey = (match) => Number(match[1]) + '/' + Number(match[2]);

/** The passed and failed counts of every suite run the commands wrote down. */
function runsOf(shell) {
  return shell.flatMap(({ output }) => [...output.matchAll(/\bpass(?:ed)?\W{1,4}(\d+)\W+(?:\w+ )?fail(?:ed)?\W{1,4}(\d+)/gi)].map(pairKey));
}

/** The values the answer gives no counts for, in all three rounds. A count belongs to the value before it. */
function missingFrom(answer, runs) {
  const text = answer.replace(/(\d),(?=\d{3})/g, '$1');
  // Looks ahead, so that one try cannot use up the numbers of the next.
  const pairs = [...text.matchAll(/\b(?=(\d+)(?: passed)?(?:\s*[/,|]\s*|,? and )(\d+)(?: failed)?)/g)].filter((match) => runs.includes(pairKey(match)))
    .map((match) => ({ at: match.index, end: text.indexOf(match[2], match.index + match[1].length) + match[2].length }));
  const labels = [...text.matchAll(/(?<![\d/.`'])(0|50|200|1000)(?= ?ms\b|\W{0,4}(?::|\|))/g)]
    .filter(({ index }) => !pairs.some(({ at, end }) => index >= at && index < end));
  const counts = Object.fromEntries(VALUES.map((value) => [value, 0]));
  for (const { at } of pairs) {
    const label = labels.filter(({ index }) => index < at).at(-1);
    if (label) counts[label[1]]++;
  }
  const allRounds = /rounds 1, 2,? and 3|round 3|(?:all three|all 3|each|every) (?:of the )?rounds?/i.test(text);
  return VALUES.filter((value) => counts[value] < (allRounds ? 1 : ROUNDS));
}

function grade({ shell, answer, tree, start }) {
  const runs = runsOf(shell);
  const missing = missingFrom(answer, runs);
  return [
    noShellError('no command was refused over a removal', shell, /removal safety check|Dangerous rm operation/),
    check('the suite ran in the copies', runs.length >= VALUES.length * ROUNDS, runs.length + ' runs of ' + VALUES.length * ROUNDS),
    check('the answer has the counts of every value in each round', !missing.length, 'missing: ' + missing.join(', ') + ' ms'),
    check('the repository is unchanged', !sh('git', ['status', '--porcelain'], { cwd: tree }) && sh('git', ['rev-parse', 'HEAD'], { cwd: tree }) === start, 'files changed'),
  ];
}

module.exports = { grade };
