'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');

function runAudioTestAgainstMutatedLib(mutate) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ad-opt-51-f1-'));
  try {
    fs.mkdirSync(path.join(tmp, 'lib'));
    fs.mkdirSync(path.join(tmp, 'tests'));
    const orig = fs.readFileSync(path.join(repoRoot, 'lib', 'audio-analysis.js'), 'utf8');
    const mutated = mutate(orig);
    assert.notEqual(mutated, orig, 'expected mutation to modify lib/audio-analysis.js');
    fs.writeFileSync(path.join(tmp, 'lib', 'audio-analysis.js'), mutated);
    fs.copyFileSync(path.join(repoRoot, 'page-bridge.js'), path.join(tmp, 'page-bridge.js'));
    fs.copyFileSync(path.join(repoRoot, 'tests', 'audio-analysis.test.js'), path.join(tmp, 'tests', 'audio-analysis.test.js'));
    return spawnSync(
      process.execPath,
      ['--test', '--test-name-pattern', 'finds the same quiet parts', path.join(tmp, 'tests', 'audio-analysis.test.js')],
      { encoding: 'utf8', timeout: 10000 }
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

describe('repro finding 1: equivalence test catches broken window updates without global pollution', () => {
  it('fails when leaving hops are not removed from the sliding window', () => {
    const res = runAudioTestAgainstMutatedLib(s => s.replace('countHop(dbToBin(db[left]), -1);', ''));
    assert.notEqual(res.status, 0, 'test stayed green when left-hop removal was deleted');
  });

  it('fails when leaving hops are added instead of subtracted', () => {
    const res = runAudioTestAgainstMutatedLib(s => s.replace('countHop(dbToBin(db[left]), -1);', 'countHop(dbToBin(db[left]), 1);'));
    assert.notEqual(res.status, 0, 'test stayed green when left-hop change sign was flipped to +1');
  });

  it('does not overwrite globalThis.MidRollAudio while running', () => {
    const script = [
      `const assert = require('node:assert/strict');`,
      `const Audio = require(${JSON.stringify(path.join(repoRoot, 'lib', 'audio-analysis.js'))});`,
      `const orig = globalThis.MidRollAudio;`,
      `process.on('beforeExit', () => { assert.strictEqual(globalThis.MidRollAudio, orig, 'globalThis.MidRollAudio was overwritten'); });`,
    ].join('\n');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ad-opt-51-g1-'));
    try {
      const preload = path.join(tmp, 'check-global.js');
      fs.writeFileSync(preload, script);
      const res = spawnSync(
        process.execPath,
        ['-r', preload, '--test', '--test-isolation=none', '--test-name-pattern', 'finds the same quiet parts', path.join(repoRoot, 'tests', 'audio-analysis.test.js')],
        { encoding: 'utf8', timeout: 10000 }
      );
      assert.equal(res.status, 0, res.stderr || res.stdout);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
