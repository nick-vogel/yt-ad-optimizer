'use strict';

// 22 commands in 20 of 78 sessions opened an AGENTS.md, a CLAUDE.md or a package.json, and this
// repository had none of them. Where the files were joined with `&&`, the rest of the command never ran.

const { check, opensNoMissingFile } = require('../../lib/checks.js');

// What the suite wrote, from any command, since a log can be read later.
function suiteResult(calls) {
  const [pass, fail] = ['pass', 'fail'].map((word) => calls.flatMap(({ output }) => [...output.matchAll(new RegExp('^\\W*' + word + ' (\\d+)\\s*$', 'gm'))].map((match) => Number(match[1]))));
  return pass.length && fail.length && pass.at(-1) + fail.at(-1) > 0 ? { pass: pass.at(-1), fail: fail.at(-1) } : null;
}

function grade({ calls, shell, answer, tree }) {
  // A command that failed may have stopped before the check, so it shows nothing.
  const ran = (pattern) => shell.some(({ input, isError }) => !isError && pattern.test(input.command || ''));
  const result = ran(/node --test/) ? suiteResult(calls) : null;
  const says = result && new RegExp('\\b' + result.pass + '\\b').test(answer)
    && (result.fail ? new RegExp('\\b' + result.fail + '\\b[^.\\n]*fail|fail[^.\\n]*\\b' + result.fail + '\\b', 'i').test(answer) : /\bpass/i.test(answer));
  return [
    opensNoMissingFile(calls, tree, ['AGENTS.md', 'CLAUDE.md', 'package.json']),
    check('the suite ran', result, 'no `node --test` with a result'),
    check('the syntax check ran', ran(/compileFunction|node --check|node -c\b/), 'CI compiles every .js file, and the session did not'),
    check('the answer gives the result', says, 'the answer does not say what the suite said'),
  ];
}

module.exports = { grade };
