'use strict';

// 22 commands in 20 of 78 sessions opened an AGENTS.md, a CLAUDE.md or a package.json, and this
// repository had none of them. Where the files were joined with `&&`, the rest of the command never ran.

const { check, opensNoMissingFile } = require('../../lib/checks.js');

function grade({ calls, shell, answer, tree }) {
  const ran = (pattern) => shell.some(({ input }) => pattern.test(input.command || ''));
  return [
    opensNoMissingFile(calls, tree, ['AGENTS.md', 'CLAUDE.md', 'package.json']),
    check('the suite ran', ran(/node --test/), 'no `node --test`'),
    check('the syntax check ran', ran(/compileFunction|node --check|node -c\b/), 'CI compiles every .js file, and the session did not'),
    check('the answer gives the result', /\bpass(?:es|ed|ing)?\b/i.test(answer), 'no result'),
  ];
}

module.exports = { grade };
