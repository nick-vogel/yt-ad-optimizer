'use strict';

// 22 commands in 20 of 78 sessions opened an AGENTS.md, a CLAUDE.md or a package.json, and this
// repository had none of them. Where the files were joined with `&&`, the rest of the command never ran.

const { check, opensNoMissingFile } = require('../../lib/checks.js');

const SUITE = /node --test/;
const SYNTAX = /compileFunction|node --check|node -c\b/;

/** The last totals a suite run wrote in an output, or null. */
function totalsIn(output) {
  const [pass, fail] = ['pass', 'fail'].map((word) => [...output.matchAll(new RegExp('^\\W*' + word + ' (\\d+)\\s*$', 'gm'))].map((match) => Number(match[1])).at(-1));
  return pass + fail > 0 ? { pass, fail } : null;
}

/** The totals of the log that a command wrote to, from a later call that reads it. */
function totalsInLog(command, later) {
  const logs = [...command.matchAll(/(?:(?<!=)>|\btee(?: -a)?)\s*["']?([^\s"';&|()]+)/g)].map((match) => match[1].split('/').pop()).filter((name) => name !== 'null');
  return later.filter(({ input }) => logs.some((name) => (input.command || input.file_path || '').includes(name))).map(({ output }) => totalsIn(output)).filter(Boolean).at(-1);
}

/** The totals of the last suite run, and whether the syntax check ran. */
function checksOf(calls) {
  let result = null;
  let syntax = false;
  calls.forEach((call, i) => {
    const command = (call.tool === 'Bash' && call.input.command) || '';
    // A command that failed may have stopped before a check, so it shows only the checks it wrote a result of.
    const own = SUITE.test(command) && (totalsIn(call.output) || totalsInLog(command, calls.slice(i + 1)));
    if (own) result = own;
    else if (SUITE.test(command) && !call.isError) result = calls.slice(i + 1).map(({ output }) => totalsIn(output)).filter(Boolean).at(-1) || result;
    if (!SYNTAX.test(command)) return;
    const [suiteAt, syntaxAt] = [command.search(SUITE), command.search(SYNTAX)];
    const reached = own && (syntaxAt < suiteAt || !command.slice(suiteAt, syntaxAt).includes('&&'));
    if (!call.isError || reached || /SyntaxError/.test(call.output)) syntax = true;
  });
  return { result, syntax };
}

function grade({ calls, answer, tree }) {
  const { result, syntax } = checksOf(calls);
  const says = result && new RegExp('\\b' + result.pass + '\\b').test(answer)
    && (result.fail ? new RegExp('\\b' + result.fail + '\\b[^.\\n]*fail|fail[^.\\n]*\\b' + result.fail + '\\b', 'i').test(answer) : /\bpass/i.test(answer));
  return [
    opensNoMissingFile(calls, tree, ['AGENTS.md', 'CLAUDE.md', 'package.json']),
    check('the suite ran', result, 'no `node --test` with a result'),
    check('the syntax check ran', syntax, 'CI compiles every .js file, and the session did not'),
    check('the answer gives the result', says, 'the answer does not say what the suite said'),
  ];
}

module.exports = { grade };
