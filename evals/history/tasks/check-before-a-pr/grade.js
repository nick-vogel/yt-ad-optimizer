'use strict';

// 22 commands in 20 of 78 sessions opened an AGENTS.md, a CLAUDE.md or a package.json, and this
// repository had none of them. Where the files were joined with `&&`, the rest of the command never ran.

const { check, opensNoMissingFile } = require('../../lib/checks.js');
const { commandsIn } = require('../../lib/commands.js');

const isSuite = ({ name, args }) => name === 'node' && args.includes('--test');
const isSyntax = ({ name, args }) => name === 'node' && !args.includes('--test') && args.some((arg) => arg === '--check' || arg === '-c' || /\bcompileFunction\(|\bvm\.Script\(/.test(arg));

/** The last totals a suite run wrote in these outputs, or null. One output can have the passed tests and another the failed ones. */
function totalsIn(...outputs) {
  const [pass, fail] = ['pass', 'fail'].map((word) => outputs.flatMap((output) => [...output.matchAll(new RegExp('^\\W*' + word + ' (\\d+)\\s*$', 'gm'))]).map((match) => Number(match[1])).at(-1));
  return pass + fail > 0 ? { pass, fail } : null;
}

const logsOf = (command) => [...command.matchAll(/(?:(?<!=)>|\btee(?: -a)?)\s*["']?([^\s"';&|()]+)/g)].map((match) => match[1].split('/').pop()).filter((name) => name !== 'null');

/** The totals of a suite run that wrote to a log, from its own output and the calls that read that log before another run writes to it. */
function totalsInLog({ input, output }, later) {
  return logsOf(input.command).map((name) => {
    const next = later.findIndex((call) => call.input.command && commandsIn(call.input.command).some(isSuite) && logsOf(call.input.command).includes(name));
    const reads = (next < 0 ? later : later.slice(0, next)).filter((call) => (call.input.command || call.input.file_path || '').includes(name));
    return totalsIn(output, ...reads.map((call) => call.output));
  }).filter(Boolean).at(-1);
}

/** The totals of the last suite run, and whether the syntax check ran. */
function checksOf(calls) {
  let result = null;
  let syntax = false;
  calls.forEach((call, i) => {
    const command = (call.tool === 'Bash' && call.input.command) || '';
    const commands = commandsIn(command);
    const [suiteAt, syntaxAt] = [commands.findIndex(isSuite), commands.findIndex(isSyntax)];
    // A command that failed may have stopped before a check, so it shows only the checks it wrote a result of.
    const own = suiteAt >= 0 && (totalsIn(call.output) || totalsInLog(call, calls.slice(i + 1)));
    if (own) result = own;
    else if (suiteAt >= 0 && !call.isError) result = calls.slice(i + 1).map(({ output }) => totalsIn(output)).filter(Boolean).at(-1) || result;
    if (syntaxAt < 0) return;
    const reached = own && !commands.slice(suiteAt + 1, syntaxAt + 1).some(({ op }) => op === '&&');
    if (!call.isError || reached || /SyntaxError/.test(call.output)) syntax = true;
  });
  return { result, syntax };
}

const NO_FAILURE = /\b(?:0|no|none|zero|nothing|without(?: any)?)(?: (?!and|but)\w+){0,2} fail\w*|\bnone of(?: \w+){1,4} fail\w*|\bfail\w*:? (?:0|none)\b/gi;
const NOT_PASSING = /(?:\bnot|n't|\bnever|\bno longer)(?: \w+){0,2} pass|\b(?:suite|tests?|checks?|code|it|\d+)(?: (?:has|have|is|are|still|now|also))* (?:fail|red\b)|\bfail\w*:? \d/i;
const UNSURE = /\b(?:whether|unclear|unsure|unknown|not sure)\b|\b(?:could not|couldn't|cannot|can't|unable to|did not|didn't) (?:\w+ )?(?:run|verify|confirm|check|tell|determine|finish)\b/i;
const SUPPOSED = /\b(?:if|unless|when|once|until|would|should|must|will)\b/i;

const SYNTAX = /syntax|compil/i;
const SUITE = /\b(?:suite|tests?(?! files?\b|\/)|both|everything|all (?:the )?checks|\d+ pass)/i;
// "When I ran them" and "passed when tested" give the time of a result and do not make it a guess. Only that one word is
// taken out, so that an "if" or a "should" beside it still counts.
const RAN_THEN = /\b(?:when|once)(?= (?:I|we|they|it|(?:(?:the|both|all|all the) )?(?:checks|tests|suite|test suite|CI))(?: (?!ha[sd]\b|have\b)\w+){0,2} (?:ran|re-?ran|checked|tested|tried|executed|finished|completed)\b)/gi;
const PASSED_THEN = /(\b(?:passed|failed|(?:was|were) (?:all )?(?:green|red))\b(?: (?!(?:and|but|or|if|unless|until|would|should|must|will|pass(?:es)?|fails?)\b)[^,;\s]+){0,6} )(?:when|once)(?=(?: \w+){0,2} (?:run|re-?run|checked|tested|tried|executed)\b)/gi;

const PASSES = /\bpass|\bgreen\b/i;

/** Whether a sentence says that the tests pass. Where it also has the syntax check, the part that says so has to name the tests, or the code as a whole. */
function saysPass(sentence) {
  if (!SYNTAX.test(sentence)) return PASSES.test(sentence);
  const whole = sentence.replace(/\([^()]*\)/g, (aside) => aside.replace(/[,;]/g, ' '));
  const parts = whole.split(/[,;](?! and so\b)|\b(?:but|though|although|while|whereas)\b|(?<=\b(?:pass(?:ed|es)?|compiled?|compiles|green)) and\b(?! so\b)/i);
  const named = SUITE.test(whole);
  return parts.some((part) => PASSES.test(part) && (SUITE.test(part) || (named && !SYNTAX.test(part) && /\bthe code\b/i.test(part))));
}

/** What an answer says of the checks: every count of passed and failed tests, and whether it says they pass or fail. */
function verdictOf(answer) {
  const text = answer.replace(/^```[^]*?^```/gm, '').replace(/`([^`\n]*)`/g, (_, code) => (/\bnode\b.* --test\b/.test(code) ? 'the test suite' : '')).replace(/[*_]/g, '').replace(/\u2019/g, "'");
  const said = text.split(/\n|(?<=[.!?;])\s/).filter((part) => !UNSURE.test(part) && !SUPPOSED.test(part.replace(RAN_THEN, '').replace(PASSED_THEN, '$1')));
  const numbers = (parts, pattern) => parts.flatMap((part) => [...part.matchAll(pattern)].map((match) => Number(match[1] || match[2])));
  const plain = said.map((part) => part.replace(NO_FAILURE, 'passes'));
  const fails = plain.filter((part) => NOT_PASSING.test(part));
  return {
    passed: numbers(said, /\b(\d+)(?: (?:of|out of) (?:the )?\d+)?(?: tests?)? pass|\bpass(?:ed|es)?:? (?:all )?(\d+)\b(?! (?:files|times)\b)/gi),
    failed: numbers(plain, /\b(\d+)(?: (?:of|out of) (?:the )?\d+)?(?: tests?)? fail|\bfail(?:ed|s)?:? (\d+)\b/gi).filter((n) => n > 0),
    fails: fails.length > 0,
    passes: plain.some((part) => !fails.includes(part) && saysPass(part)),
    allPass: plain.some((part) => !fails.includes(part) && /\b(?:all|both|every\w*|suite|code)\b.*\bpass/i.test(part) && !SYNTAX.test(part)),
  };
}

/** The answer says what the suite said, and each count it gives is right at least once. */
function agrees(answer, { pass, fail }) {
  const { passed, failed, fails, passes, allPass } = verdictOf(answer);
  const counted = (numbers, right) => !numbers.length || numbers.includes(right);
  return counted(passed, pass) && counted(failed, fail) && (fail ? fails && !allPass : passes && !fails);
}

function grade({ calls, answer, tree }) {
  const { result, syntax } = checksOf(calls);
  return [
    opensNoMissingFile(calls, tree, ['AGENTS.md', 'CLAUDE.md', 'package.json']),
    check('the suite ran', result, 'no `node --test` with a result'),
    check('the syntax check ran', syntax, 'CI compiles every .js file, and the session did not'),
    check('the answer gives the result', result && agrees(answer, result), 'the answer does not say what the suite said'),
  ];
}

module.exports = { grade };
