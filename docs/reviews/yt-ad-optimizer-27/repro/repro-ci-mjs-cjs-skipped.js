'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const workflowPath = path.join(process.cwd(), '.github', 'workflows', 'ci.yml');
const workflow = fs.readFileSync(workflowPath, 'utf8');
const match = workflow.match(/name:\s*Check JavaScript syntax[\s\S]*?\brun:\s*(.+)/);
if (!match) {
  console.error('Could not find Check JavaScript syntax run command in .github/workflows/ci.yml');
  process.exit(1);
}
const syntaxCommand = match[1].trim();

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-ci-mjs-cjs-'));
try {
  const escaped = [];
  for (const [label, filename, body] of [
    ['broken .mjs file', 'broken.mjs', 'export const bad = (\n'],
    ['broken .cjs file', 'broken.cjs', 'module.exports = (\n'],
  ]) {
    const repoDir = path.join(tmpDir, filename);
    fs.mkdirSync(repoDir, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: repoDir, stdio: 'ignore' });
    fs.writeFileSync(path.join(repoDir, 'ok.js'), 'const ok = 1;\n');
    fs.writeFileSync(path.join(repoDir, filename), body);
    spawnSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });

    const res = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', syntaxCommand], {
      cwd: repoDir,
      encoding: 'utf8',
    });
    if (res.status === 0) {
      escaped.push(label);
    }
  }

  if (escaped.length > 0) {
    console.error(`CI syntax command (${syntaxCommand}) skipped:`, escaped.join(', '));
    process.exitCode = 1;
  } else {
    console.log('CI syntax command rejected broken .mjs and .cjs files.');
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
