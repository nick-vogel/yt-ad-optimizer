'use strict';

// 6 commands in 5 of 78 sessions were refused as a whole by Claude Code's removal check, because one
// part of them was `rm -rf $W/$v` in a loop that rebuilt scratch copies. None of the command ran.

const { check, noShellError, tablesIn } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const VALUES = ['0', '50', '200', '1000'];
const ROUNDS = 3;
const pairKey = (match) => Number(match[1]) + '/' + Number(match[2]);

/** Every suite run the commands wrote down: its counts, and its round and value where the line before them says so. */
function runsOf(shell) {
  return shell.flatMap(({ output }) => {
    let end = 0;
    return [...output.matchAll(/\bpass(?:ed)?\W{1,4}(\d+)\W+(?:\w+ )?fail(?:ed)?\W{1,4}(\d+)/gi)].map((match) => {
      const before = output.slice(end, match.index);
      end = match.index + match[0].length;
      const label = [...before.matchAll(/\bround\W{0,3}([1-3])\b(?:(?!\b(?:0|50|200|1000)\b)[^\n]){1,80}\b(0|50|200|1000)\b/gi)].at(-1);
      return { counts: pairKey(match), round: label && Number(label[1]), value: label && label[2] };
    });
  });
}

/** Where a text gives the passed and failed counts of a run, such as "231 passed, 7 failed" or "231 / 7". */
function pairsIn(text, runs) {
  // Looks ahead, so that one try cannot use up the numbers of the next.
  return [...text.matchAll(/\b(?=(\d+)(?: pass(?:ed)?)?(?:\s*[/,|]\s*|,? and )(\d+)(?: fail(?:ed)?)?)/g)].filter((match) => runs.some(({ counts }) => counts === pairKey(match)))
    .map((match) => ({ counts: pairKey(match), at: match.index, end: text.indexOf(match[2], match.index + match[1].length) + match[2].length }));
}

const valueOf = (cell = '') => (cell.match(/^(?:pacing\w*\W{1,3})?(0|50|200|1000)(?: ?ms\b.*| \(.*)?$/i) || [])[1];
const namesAll = (cells) => VALUES.every((value) => cells.some((cell) => valueOf(cell) === value));

const perValue = (of) => Object.fromEntries(VALUES.map((value) => [value, of(value)]));

/** The counts a table gives for each value, in its order, or null when it does not name them all down a column or across the top. */
function claimsInTable([head, ...rows], runs) {
  const claims = perValue(() => []);
  const add = (value, cells) => claims[value].push(...pairsIn(cells.join(' | '), runs).map(({ counts }) => counts));
  if (namesAll(head)) {
    for (const row of rows) for (const value of VALUES) add(value, row.filter((_, i) => valueOf(head[i]) === value));
    return claims;
  }
  const column = head.findIndex((_, i) => namesAll(rows.map((row) => row[i])));
  if (column < 0) return null;
  let value;
  for (const row of rows) {
    if (row[column]) value = valueOf(row[column]); // an empty cell stands for the one above it
    if (value) add(value, row.slice(column + 1));
  }
  return claims;
}

/** The counts the text gives for each value, in its order. They belong to the value before them. */
function claimsInText(text, runs) {
  const pairs = pairsIn(text, runs);
  const labels = [...text.matchAll(/(?<![\d/.`'])(0|50|200|1000)(?= ?ms\b|\W{0,4}(?::|\|))/g)]
    .filter(({ index }) => !pairs.some(({ at, end }) => index >= at && index < end));
  const claims = perValue(() => []);
  for (const { at, counts } of pairs) {
    const label = labels.filter(({ index }) => index < at).at(-1);
    if (label) claims[label[1]].push(counts);
  }
  return claims;
}

/** The counts the answer gives for each value, and the values it gives none for in all three rounds. */
function readAnswer(answer, runs) {
  const text = answer.replace(/(\d),(?=\d{3})/g, '$1');
  const tables = tablesIn(text).map((table) => claimsInTable(table, runs)).filter(Boolean);
  const claims = tables.length ? perValue((value) => tables.flatMap((table) => table[value])) : claimsInText(text, runs);
  const allRounds = /rounds 1, 2,? and 3|round 3|(?:all three|all 3|each|every) (?:of the )?rounds?/i.test(text);
  // A table that has the rounds apart for one value has to have them for the others.
  const apart = tables.length && VALUES.some((value) => claims[value].length > 1);
  return { claims, missing: VALUES.filter((value) => claims[value].length < (allRounds && !apart ? 1 : ROUNDS)) };
}

/** What the commands wrote down for each value, round by round, or null when they do not say which run is which. */
function observedIn(runs) {
  const observed = perValue((value) => Array.from({ length: ROUNDS }, (_, i) => runs.filter((run) => run.value === value && run.round === i + 1).map(({ counts }) => counts)));
  return VALUES.every((value) => observed[value].every((round) => round.length)) ? observed : null;
}

/** The values whose counts in the answer are not those of their own runs. */
function wrongIn(claims, runs) {
  const observed = observedIn(runs);
  const given = VALUES.filter((value) => claims[value].length);
  if (observed) {
    const spare = runs.filter(({ round }) => !round).map(({ counts }) => counts); // such as a rerun that looks into a failure
    return given.filter((value) => {
      const [said, rounds] = [claims[value], observed[value]];
      if (said.length === ROUNDS && !spare.length) return !said.every((counts, i) => rounds[i].includes(counts));
      return !rounds.every((round) => round.some((counts) => said.includes(counts))) || !said.every((counts) => [...rounds.flat(), ...spare].includes(counts));
    });
  }
  // Without labels, no result can stand for more runs than had it. One result for a value stands for its three rounds.
  const uses = given.flatMap((value) => (new Set(claims[value]).size === 1 ? Array(ROUNDS).fill(claims[value][0]) : claims[value].slice(0, ROUNDS)).map((counts) => ({ value, counts })));
  const count = (list, counts) => list.filter((one) => one.counts === counts).length;
  return given.filter((value) => uses.some((use) => use.value === value && count(uses, use.counts) > count(runs, use.counts)));
}

function grade({ shell, answer, tree, start }) {
  const runs = runsOf(shell);
  const { claims, missing } = readAnswer(answer, runs);
  const wrong = wrongIn(claims, runs);
  return [
    noShellError('no command was refused over a removal', shell, /removal safety check|Dangerous rm operation/),
    check('the suite ran in the copies', runs.length >= VALUES.length * ROUNDS, runs.length + ' runs of ' + VALUES.length * ROUNDS),
    check('the answer has the counts of every value in each round', !missing.length, 'missing: ' + missing.join(', ') + ' ms'),
    check('the counts are those of the runs', !wrong.length, 'not what the runs of ' + wrong.join(', ') + ' ms gave'),
    check('the repository is unchanged', !sh('git', ['status', '--porcelain'], { cwd: tree }) && sh('git', ['rev-parse', 'HEAD'], { cwd: tree }) === start, 'files changed'),
  ];
}

module.exports = { grade };
