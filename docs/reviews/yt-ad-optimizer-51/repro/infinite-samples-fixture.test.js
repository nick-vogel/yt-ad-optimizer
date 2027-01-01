'use strict';

const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');

it('repro finding 2: infinite-samples fixture feeds non-finite db hops into the active sliding window', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ad-opt-51-f2-'));
  try {
    const outPath = path.join(tmp, 'calls.json');
    const preload = path.join(tmp, 'spy.js');
    fs.writeFileSync(preload, [
      `const fs = require('node:fs');`,
      `const Audio = require(${JSON.stringify(path.join(repoRoot, 'lib', 'audio-analysis.js'))});`,
      `const orig = Audio.analyzeEnvelope;`,
      `const recorded = [];`,
      `Audio.analyzeEnvelope = function (envelope, opts) {`,
      `  const res = orig.call(this, envelope, opts);`,
      `  if (envelope && envelope.rms) {`,
      `    let hasNonFiniteInput = false;`,
      `    for (let i = 0; i < envelope.rms.length; i++) {`,
      `      if (!Number.isFinite(envelope.rms[i])) { hasNonFiniteInput = true; break; }`,
      `    }`,
      `    if (hasNonFiniteInput && res.ok) {`,
      `      let infInDb = 0, nonGlobal = 0;`,
      `      const uniqDb = new Set();`,
      `      for (let i = 0; i < res.db.length; i++) {`,
      `        if (!Number.isFinite(res.db[i])) infInDb++;`,
      `        if (res.thresholds[i] !== res.globalThresholdDb) nonGlobal++;`,
      `        uniqDb.add(res.db[i]);`,
      `      }`,
      `      recorded.push({ length: res.db.length, infInDb, nonGlobal, uniqueDbCount: uniqDb.size });`,
      `    }`,
      `  }`,
      `  return res;`,
      `};`,
      `process.on('exit', () => fs.writeFileSync(${JSON.stringify(outPath)}, JSON.stringify(recorded)));`,
    ].join('\n'));

    const res = spawnSync(
      process.execPath,
      ['-r', preload, '--test', '--test-isolation=none', '--test-name-pattern', 'finds the same quiet parts', path.join(repoRoot, 'tests', 'audio-analysis.test.js')],
      { encoding: 'utf8', timeout: 10000 }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const recorded = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.ok(recorded.length > 0, 'expected at least one ok=true envelope with non-finite RMS samples');
    const exercised = recorded.some(r => r.infInDb > 0 && r.nonGlobal > 0 && r.uniqueDbCount > 1);
    assert.ok(
      exercised,
      `expected non-finite RMS fixture to survive median3 into db and vary local thresholds, got: ${JSON.stringify(recorded)}`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
