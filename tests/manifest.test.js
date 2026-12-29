'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function readManifest() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
}

describe('manifest.json', () => {
  it('declares Manifest V3, a name and a version number the stores accept', () => {
    const manifest = readManifest();
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.name);
    assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
  });

  it('names only files that exist', () => {
    const manifest = readManifest();
    const files = [
      manifest.action.default_popup,
      ...Object.values(manifest.action.default_icon),
      ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap((script) => [...(script.js || []), ...(script.css || [])]),
    ];
    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
    assert.deepEqual(missing, []);
  });
});
