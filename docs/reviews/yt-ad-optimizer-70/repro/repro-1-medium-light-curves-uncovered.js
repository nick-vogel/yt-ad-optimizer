'use strict';

// Proves Finding 1: targeted breaks in CURVES.light and CURVES.medium in lib/planner.js
// pass the entire test suite at HEAD (7f4a169), whereas BASE (71a72f3) caught all four.
// Exits non-zero while any break goes unnoticed; exits 0 once all four are caught.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-curves-'));

const mutations = [
  {
    name: 'CURVES.light.anchorsSec emptied',
    apply: (s) => s.replace(
      /light:\s*\{[\s\S]*?tailStepSec:\s*600,/,
      'light: { label: "Light", sub: "High TV %", snapWindowSec: 15, minSilenceMs: 750, minGapSec: 90, anchorsSec: [], tailStepSec: 600,'
    ),
  },
  {
    name: 'CURVES.light.minGapSec raised 90 -> 900',
    apply: (s) => s.replace('minGapSec: 90,', 'minGapSec: 900,'),
  },
  {
    name: 'CURVES.medium.anchorsSec truncated to [60, 150, 300]',
    apply: (s) => s.replace(
      /60, 150, 300, 450, 540, 690,\n\s+900, 1200, 1500, 1800,\n\s+2400, 3000, 3600,/,
      '60, 150, 300,'
    ),
  },
  {
    name: 'CURVES.medium.minGapSec raised 60 -> 180',
    apply: (s) => s.replace('minGapSec: 60,', 'minGapSec: 180,'),
  },
];

try {
  for (const dir of ['lib', 'tests']) {
    fs.cpSync(path.join(ROOT, dir), path.join(tmp, dir), { recursive: true });
  }
  for (const file of ['content.js', 'page-bridge.js', 'selectors.js']) {
    fs.copyFileSync(path.join(ROOT, file), path.join(tmp, file));
  }

  const plannerPath = path.join(tmp, 'lib', 'planner.js');
  const original = fs.readFileSync(plannerPath, 'utf8');
  let missed = 0;

  for (const m of mutations) {
    const mutated = m.apply(original);
    if (mutated === original) {
      console.error('MUTATION DID NOT APPLY:', m.name);
      process.exitCode = 2;
      break;
    }
    fs.writeFileSync(plannerPath, mutated);
    const run = spawnSync(process.execPath, ['--test', 'tests/planner.test.js', 'tests/late-waveform.test.js'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    fs.writeFileSync(plannerPath, original);
    if (run.status === 0) {
      console.error('MISSED BREAK (suite passed):', m.name);
      missed++;
    } else {
      console.log('CAUGHT BREAK (suite failed):', m.name);
    }
  }

  if (missed > 0) {
    console.error(`${missed}/${mutations.length} CURVES.medium/light breaks went unnoticed.`);
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
