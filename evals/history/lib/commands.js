'use strict';

// Splits what a session gave to Bash into the simple commands it runs, so that a command named in a
// search pattern, a heading or a file is not taken for one that ran.

// Commands that run another one, each with its options that take the next word. In `-Ijs` the option has its word already.
const TIMEOUT = /^-[^ks\W]*[ks]$|^--(?:kill-after|signal)$/;
const WRAPPERS = new Map(Object.entries({
  caffeinate: /^-[^tw\W]*[tw]$/,
  command: null,
  env: /^-[^uCP\W]*[uCP]$|^--(?:unset|chdir)$/,
  exec: /^-[^a\W]*a$/,
  gtimeout: TIMEOUT,
  nice: /^-n$|^--adjustment$/,
  nohup: null,
  parallel: /^-[jnNI]$|^--jobs$/,
  time: /^-[^of\W]*[of]$|^--(?:output|format)$/,
  timeout: TIMEOUT,
  xargs: /^-[^EIJLRSadnPs\W]*[EIJLRSadnPs]$|^--(?:arg-file|delimiter|max-args|max-chars|max-procs)$/,
}));
const KEYWORDS = new Set(['!', '(', ')', '{', '}', 'do', 'elif', 'else', 'if', 'then', 'until', 'while']);
const SHELLS = new Set(['bash', 'sh', 'zsh']);
/** Gives the first of some commands the operator before the text they come from. */
const after = (op, commands) => commands.map((command, i) => (i ? command : { ...command, op }));
const nameOf = (word = '') => word.split('/').pop();

/** Where the `$(` at `from` closes. */
function closeOf(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return text.length;
}

/** The words of a text, quotes taken off, with an operator as `{ op }` and a quoted `$(...)` as `{ inner }`. */
function wordsOf(text) {
  const words = [];
  let word = null;
  const end = () => { if (word !== null) words.push(word); word = null; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"') {
      word = word || '';
      for (i++; i < text.length && text[i] !== c; i++) {
        if (c === '"' && text[i] === '\\') i++;
        else if (c === '"' && text.startsWith('$(', i)) {
          const close = closeOf(text, i + 1);
          words.push({ inner: text.slice(i + 2, close) });
          i = close;
          continue;
        }
        word += text[i];
      }
    } else if (c === '\\') {
      i++;
      if (text[i] !== '\n') word = (word || '') + (text[i] || '');
    } else if (c === '#' && word === null) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '<' && text[i + 1] === '<' && text[i + 2] !== '<') {
      end();
      const mark = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(text.slice(i));
      if (!mark) continue;
      const from = text.indexOf('\n', i);
      const close = from < 0 ? null : new RegExp('\\n\\s*' + mark[2].replace(/\./g, '\\.') + '(?=\\n|$)').exec(text.slice(from));
      if (!close) { i += mark[0].length - 1; continue; }
      // The body is input of the command, so it stays one word of it, and the rest of the line follows.
      words.push(text.slice(from + 1, from + close.index));
      text = text.slice(0, i) + text.slice(i + mark[0].length, from) + text.slice(from + close.index + close[0].length);
      i--;
    } else if (/[;&|\n]/.test(c)) {
      if (c === '&' && (text[i - 1] === '>' || text[i + 1] === '>')) { word = (word || '') + c; continue; }
      end();
      const op = text[i + 1] === c && c !== '\n' ? c + c : c;
      if (op.length > 1) i++;
      words.push({ op });
    } else if (/[()]/.test(c)) {
      end();
      words.push({ op: '(' });
    } else if (/\s/.test(c)) end();
    else word = (word || '') + c;
  }
  end();
  return words;
}

/** The simple commands of a text in order: `{ name, args, op }`, where `op` is the operator before it. */
function commandsIn(text) {
  const commands = [];
  let op = '';
  let words = [];
  const end = () => {
    while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
        const option = words.shift();
        if (takesNext && takesNext.test(option)) words.shift();
      }
    }
    const [first, ...args] = words;
    words = [];
    if (!first) return;
    const inline = SHELLS.has(nameOf(first)) ? args.findIndex((arg) => /^-\w*c$/.test(arg)) : -1;
    const each = nameOf(first) === 'find' ? args.findIndex((arg) => /^-(?:exec|ok)/.test(arg)) : -1;
    if (inline >= 0) commands.push(...after(op, commandsIn(args[inline + 1] || '')));
    else if (each >= 0) commands.push({ name: nameOf(args[each + 1]), args: args.slice(each + 2), op });
    else commands.push({ name: nameOf(first), args, op });
  };
  for (const word of wordsOf(text)) {
    if (typeof word === 'string') { words.push(word); continue; }
    if (word.inner !== undefined) { commands.push(...after(op, commandsIn(word.inner))); continue; }
    // A line break or a bracket after `&&`, `||` or `|` leaves the next command joined to the one before.
    if (words.every((one) => KEYWORDS.has(one) || /^\w+=\$$/.test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
    end();
    op = word.op;
  }
  end();
  return commands;
}

module.exports = { commandsIn };
