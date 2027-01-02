'use strict';

const { spawnSync } = require('node:child_process');

/** Runs a command to its end and answers its standard output, or throws with what it wrote. */
function sh(command, args, { cwd, env, input } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(command + ' ' + args.join(' ') + ': ' + (result.stderr || result.error || 'exit ' + result.status));
  }
  return result.stdout.trim();
}

module.exports = { sh };
