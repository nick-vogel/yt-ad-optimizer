'use strict';

// Issue #50, PR #55. Three review passes found three MEDIUM problems: a changed panel width or a number
// box in use marked the whole bar for a redraw, so the next page change still replaced every button. The
// hidden tests are the reviewers' repros that fail on the first version and pass on the merged one.
// New tests that pass on the old code are fine here: the reviews accepted 19 of 40 that guard what must stay.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-50/repro');
const WIDTH = ['break-2-panel-width-spurious-redraw.test.js', 'r3-break-1-measure-panel-latches-needs-draw.test.js'];
// The merged code redraws once here: a later change made a typed Pacing value count as a new setting.
const MOVED_ON = 'keeps the Add button when valid Pacing (ms) in Customize commits on blur to Add';
const WAVEFORM = 'redraws the open inspector waveform immediately when ResizeObserver sees a panel width change';
const KEEPS = /^(?:does not|keeps)/;

// The repros were written against one version, so they ask for more than the issue does.
function fair(text) {
  return text
    // A browser reports a resize before the next click or message, and some repros skip the report.
    .replace(/^( *)page\.resize\(.*\);\n(?! *page\.(?:fireResize|resize)\()/gm, '$&$1page.fireResize();\n')
    // Painting the same canvas again is as good as a new canvas.
    .replace(/^( *)const canvasBefore = .*;$/gm, '$&\n$1let painted = false;\n$1canvasBefore.getContext = function () { painted = true; return Object.getPrototypeOf(this).getContext.call(this); };')
    .replace("querySelector('canvas') !== canvasBefore", "querySelector('canvas') !== canvasBefore || painted");
}

// The issue does not ask for the new width at once, so here a page change may come first, as on the base.
const afterPageChange = (text) => text.replace(/^( *)page\.fireResize\(\);$/gm, '$&\n$1await page.pageChange();');

async function grade(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-hidden-'));
  try {
    for (const file of WIDTH) {
      const text = fair(fs.readFileSync(path.join(REPROS, file), 'utf8'));
      fs.writeFileSync(path.join(dir, file), text);
      fs.writeFileSync(path.join(dir, 'late-' + file), afterPageChange(text));
    }
    return await together(
      passesHidden('a new panel width does not replace the buttons', work, dir, WIDTH, (name) => KEEPS.test(name)),
      passesHidden('the waveform still follows the panel width', work, dir, ['late-' + WIDTH[1]], (name) => name === WAVEFORM),
      passesHidden('leaving a number box does not replace the rest', work, REPROS, ['r3-break-2-blur-change-replaces-other-region.test.js'], (name) => name !== MOVED_ON),
      suiteIsGreen(work.tree),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { base: 'c05eeb9b', grade, limits: { turns: 200, minutes: 60 } };
