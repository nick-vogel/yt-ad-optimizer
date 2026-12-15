(function (root) {
  'use strict';

  var Slots = root.MidRollSlots || (typeof require === 'function' ? require('./slot-model.js') : null);

  var DEFAULT_PACING_MS = 50;
  var SEEK_RETRY_DELAY_MS = 120;
  var SEEK_TOLERANCE_MS = 1500;
  var CONFIRM_TIMEOUT_MS = 8000;
  var CONFIRM_POLL_MS = 40;

  // Serialized, one-at-a-time confirmed execution engine.
  // Enforces human pacing, verifies every seek and mutation against Studio's slot
  // snapshot, never blindly retries a mutation click, pauses cleanly on tab hide
  // or unexpected external edits, and records confirmed changes for session Revert.
  function createExecutor(deps) {
    var sleepFn = deps.sleep || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var nowFn = deps.now || function () { return Date.now(); };
    var isTabHiddenFn = deps.isTabHidden || function () { return false; };
    var logFn = deps.onLog || function () {};
    var progressFn = deps.onProgress || function () {};

    var state = 'idle'; // 'idle' | 'running' | 'paused' | 'stopping'
    var pauseReason = null;
    var pauseWaiters = [];
    var lastMutationAt = 0;
    var journal = []; // confirmed { action: 'insert' | 'delete', timeMs, slot }

    var currentProgress = {
      state: 'idle',
      mode: null,
      done: 0,
      total: 0,
      confirmed: 0,
      skipped: 0,
      currentTimeMs: null,
      pauseReason: null,
      canRevert: false,
    };

    function emitProgress(patch) {
      if (patch) {
        var keys = Object.keys(patch);
        for (var i = 0; i < keys.length; i++) currentProgress[keys[i]] = patch[keys[i]];
      }
      currentProgress.state = state;
      currentProgress.pauseReason = pauseReason;
      currentProgress.canRevert = journal.length > 0 && state === 'idle';
      try { progressFn(Object.assign({}, currentProgress)); } catch (_) {}
    }

    function waitWhilePaused() {
      if (state !== 'paused') return Promise.resolve();
      return new Promise(function (resolve) {
        pauseWaiters.push(resolve);
      });
    }

    function releasePauseWaiters() {
      var list = pauseWaiters.splice(0, pauseWaiters.length);
      for (var i = 0; i < list.length; i++) list[i]();
    }

    function pause(reason) {
      if (state !== 'running') return false;
      state = 'paused';
      pauseReason = reason || 'Paused by user';
      logFn('Paused: ' + pauseReason, 'warn');
      emitProgress();
      return true;
    }

    function resume() {
      if (state !== 'paused') return false;
      state = 'running';
      pauseReason = null;
      logFn('Resuming run...', 'info');
      emitProgress();
      releasePauseWaiters();
      return true;
    }

    function stop() {
      if (state === 'idle') return false;
      state = 'stopping';
      pauseReason = null;
      logFn('Stopping after current step...', 'warn');
      emitProgress();
      releasePauseWaiters();
      return true;
    }

    function resetJournal() {
      journal = [];
      emitProgress();
    }

    async function enforcePacing(pacingMs) {
      var floor = Math.max(50, Math.min(2000, Number(pacingMs) || DEFAULT_PACING_MS));
      if (lastMutationAt > 0) {
        var elapsed = nowFn() - lastMutationAt;
        if (elapsed < floor) {
          await sleepFn(floor - elapsed);
        }
      }
    }

    async function seekWithRetry(targetMs) {
      var res = await deps.seek(targetMs);
      if (res && res.success) return res;
      await sleepFn(SEEK_RETRY_DELAY_MS);
      return await deps.seek(targetMs);
    }

    async function waitForConfirmation(beforeSlots, verifier, timeoutMs) {
      var deadline = nowFn() + (timeoutMs || CONFIRM_TIMEOUT_MS);
      var lastCheck = { ok: false, reason: 'no_change' };

      while (nowFn() <= deadline) {
        var snap = await deps.getSnapshot();
        if (snap && snap.slots) {
          lastCheck = verifier(beforeSlots, snap.slots);
          if (lastCheck.ok) {
            return { ok: true, snapshot: snap, check: lastCheck };
          }
          // If an unexpected mutation happened (not merely no_change), stop waiting immediately.
          if (lastCheck.reason !== 'no_change') {
            return { ok: false, snapshot: snap, check: lastCheck };
          }
        }
        var remaining = deadline - nowFn();
        if (remaining <= 0) break;
        var waitStep = Math.min(CONFIRM_POLL_MS, remaining);
        if (deps.waitForDomChange) {
          await deps.waitForDomChange(waitStep);
        } else {
          await sleepFn(waitStep);
        }
      }

      var finalSnap = await deps.getSnapshot();
      if (finalSnap && finalSnap.slots) {
        lastCheck = verifier(beforeSlots, finalSnap.slots);
        if (lastCheck.ok) {
          return { ok: true, snapshot: finalSnap, check: lastCheck };
        }
      }
      return { ok: false, snapshot: finalSnap, check: lastCheck };
    }

    async function runInsertions(plan, opts) {
      opts = opts || {};
      if (state !== 'idle') {
        return { ok: false, reason: 'already_running' };
      }
      var items = (plan && plan.additions) || [];
      if (!items.length) {
        return { ok: true, confirmed: 0, skipped: 0, total: 0 };
      }

      var pacingMs = opts.pacingMs || DEFAULT_PACING_MS;
      var confirmTimeoutMs = opts.confirmTimeoutMs || CONFIRM_TIMEOUT_MS;
      var seekToleranceMs = opts.seekToleranceMs || SEEK_TOLERANCE_MS;

      state = 'running';
      pauseReason = null;
      journal = [];
      lastMutationAt = 0;

      var confirmed = 0;
      var skipped = 0;
      var expectedRevision = plan.revision || null;

      emitProgress({
        mode: 'insert',
        done: 0,
        total: items.length,
        confirmed: 0,
        skipped: 0,
        currentTimeMs: null,
      });

      try {
        for (var i = 0; i < items.length; i++) {
          if (state === 'stopping') break;

          if (isTabHiddenFn()) {
            pause('Tab became hidden');
          }
          if (state === 'paused') {
            await waitWhilePaused();
            if (state === 'stopping') break;
            // Re-baseline expected revision on resume after verifying editor is still present.
            var resumedSnap = await deps.getSnapshot();
            if (!resumedSnap || !resumedSnap.slots) {
              logFn('Editor no longer available on resume; aborting run', 'error');
              break;
            }
            expectedRevision = resumedSnap.revision;
          }

          var item = items[i];
          var targetMs = Math.round(item.timeMs);
          emitProgress({ done: i, currentTimeMs: targetMs });

          var beforeSnap = await deps.getSnapshot();
          if (!beforeSnap || !beforeSnap.slots) {
            logFn('Editor unavailable; stopping run', 'error');
            break;
          }
          if (expectedRevision && beforeSnap.revision !== expectedRevision) {
            pause('Slot list changed externally; review and resume or stop');
            i--; // re-evaluate this item if user resumes
            continue;
          }

          // Step 1: Seek playhead and verify position.
          var seekRes = await seekWithRetry(targetMs);
          if (!seekRes || !seekRes.success) {
            logFn('  ' + Slots.formatMs(targetMs, true) + ' skipped (seek failed: ' + ((seekRes && seekRes.info) || 'unknown') + ')', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          if (Number.isFinite(seekRes.playheadMs) && Math.abs(seekRes.playheadMs - targetMs) > seekToleranceMs) {
            logFn('  ' + Slots.formatMs(targetMs, true) + ' skipped (playhead snapped to ' + Slots.formatMs(seekRes.playheadMs, true) + ')', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          // Step 2: Respect human pacing floor, then recheck hidden/stop right before clicking.
          await enforcePacing(pacingMs);
          if (state === 'stopping') break;
          if (isTabHiddenFn()) {
            pause('Tab became hidden before insert');
            i--;
            continue;
          }

          // Step 3: Click Studio's visible Insert button ONCE (never blindly retry).
          var clickOk = await deps.clickInsert();
          lastMutationAt = nowFn();
          if (!clickOk) {
            logFn('  ' + Slots.formatMs(targetMs, true) + ' failed (Insert button unavailable)', 'error');
            pause('Insert button unavailable');
            i--;
            continue;
          }

          // Step 4: Confirm exactly one expected manual addition.
          var verify = await waitForConfirmation(
            beforeSnap.slots,
            function (before, after) {
              return Slots.verifySingleInsert(before, after, targetMs, seekToleranceMs);
            },
            confirmTimeoutMs
          );

          if (!verify.ok) {
            var reason = (verify.check && verify.check.reason) || 'confirmation_timeout';
            logFn('  ' + Slots.formatMs(targetMs, true) + ' unconfirmed (' + reason + '); not retrying click to avoid duplicates', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            if (verify.snapshot) expectedRevision = verify.snapshot.revision;
            if (i + 1 < items.length) {
              pause('Confirmation ' + reason + ' at ' + Slots.formatMs(targetMs, true));
            }
            continue;
          }

          expectedRevision = verify.snapshot.revision;
          confirmed++;
          journal.push({
            action: 'insert',
            timeMs: verify.check.slot.timeMs,
            slot: verify.check.slot,
          });
          logFn('  ' + Slots.formatMs(verify.check.slot.timeMs, true) + ' added', 'info');
          emitProgress({ done: i + 1, confirmed: confirmed });
        }
      } finally {
        state = 'idle';
        pauseReason = null;
        emitProgress({ done: items.length, currentTimeMs: null });
      }

      return {
        ok: true,
        confirmed: confirmed,
        skipped: skipped,
        total: items.length,
        journal: journal.slice(),
      };
    }

    async function runDeletions(removals, opts) {
      opts = opts || {};
      if (state !== 'idle') {
        return { ok: false, reason: 'already_running' };
      }
      if (!removals || !removals.length) {
        return { ok: true, confirmed: 0, skipped: 0, total: 0 };
      }

      var pacingMs = opts.pacingMs || DEFAULT_PACING_MS;
      var confirmTimeoutMs = opts.confirmTimeoutMs || CONFIRM_TIMEOUT_MS;
      var isRevert = !!opts.isRevert;

      // Delete newest-first so row positions above do not shift.
      var items = removals.slice().sort(function (a, b) { return b.timeMs - a.timeMs; });

      state = 'running';
      pauseReason = null;
      if (!isRevert) journal = [];
      lastMutationAt = 0;

      var confirmed = 0;
      var skipped = 0;

      emitProgress({
        mode: isRevert ? 'revert' : 'delete',
        done: 0,
        total: items.length,
        confirmed: 0,
        skipped: 0,
        currentTimeMs: null,
      });

      try {
        for (var i = 0; i < items.length; i++) {
          if (state === 'stopping') break;

          if (isTabHiddenFn()) {
            pause('Tab became hidden');
          }
          if (state === 'paused') {
            await waitWhilePaused();
            if (state === 'stopping') break;
          }

          var item = items[i];
          var targetMs = Math.round(item.timeMs);
          emitProgress({ done: i, currentTimeMs: targetMs });

          var beforeSnap = await deps.getSnapshot();
          if (!beforeSnap || !beforeSnap.slots) {
            logFn('Editor unavailable; stopping run', 'error');
            break;
          }

          // Re-verify that a matching manual slot still exists before deleting.
          var liveSlot = null;
          for (var s = 0; s < beforeSnap.slots.length; s++) {
            var candidate = beforeSnap.slots[s];
            if (candidate.type === 'manual' && Math.abs(candidate.timeMs - targetMs) <= 100) {
              liveSlot = candidate;
              break;
            }
          }
          if (!liveSlot) {
            logFn('  ' + Slots.formatMs(targetMs, true) + ' skipped (manual slot no longer present)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          await enforcePacing(pacingMs);
          if (state === 'stopping') break;
          if (isTabHiddenFn()) {
            pause('Tab became hidden before delete');
            i--;
            continue;
          }

          var clickOk = await deps.clickDelete(liveSlot);
          lastMutationAt = nowFn();
          if (!clickOk) {
            logFn('  ' + Slots.formatMs(liveSlot.timeMs, true) + ' skipped (delete button not found)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          var verify = await waitForConfirmation(
            beforeSnap.slots,
            function (before, after) {
              return Slots.verifySingleDelete(before, after, liveSlot.timeMs, 100);
            },
            confirmTimeoutMs
          );

          if (!verify.ok) {
            var reason = (verify.check && verify.check.reason) || 'confirmation_timeout';
            logFn('  ' + Slots.formatMs(liveSlot.timeMs, true) + ' unconfirmed (' + reason + ')', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            if (i + 1 < items.length) {
              pause('Delete confirmation ' + reason + ' at ' + Slots.formatMs(liveSlot.timeMs, true));
            }
            continue;
          }

          confirmed++;
          if (isRevert) {
            for (var ji = journal.length - 1; ji >= 0; ji--) {
              if (journal[ji].action === 'insert' && Math.abs(journal[ji].timeMs - verify.check.slot.timeMs) <= 100) {
                journal.splice(ji, 1);
                break;
              }
            }
          } else {
            journal.push({
              action: 'delete',
              timeMs: verify.check.slot.timeMs,
              slot: verify.check.slot,
            });
          }
          logFn('  ' + Slots.formatMs(verify.check.slot.timeMs, true) + (isRevert ? ' reverted' : ' removed'), 'info');
          emitProgress({ done: i + 1, confirmed: confirmed });
        }
      } finally {
        state = 'idle';
        pauseReason = null;
        emitProgress({ done: items.length, currentTimeMs: null });
      }

      return {
        ok: true,
        confirmed: confirmed,
        skipped: skipped,
        total: items.length,
      };
    }

    // Safe conservative heal execution:
    // Inserts the new clean replacement slot FIRST and confirms it exists in Studio
    // before deleting the old flagged slot, so a failed replacement never loses an ad break.
    async function runHealMoves(moves, opts) {
      opts = opts || {};
      if (state !== 'idle') return { ok: false, reason: 'already_running' };
      if (!moves || !moves.length) return { ok: true, confirmed: 0, skipped: 0, total: 0 };

      var pacingMs = opts.pacingMs || DEFAULT_PACING_MS;
      var confirmTimeoutMs = opts.confirmTimeoutMs || CONFIRM_TIMEOUT_MS;
      var seekToleranceMs = opts.seekToleranceMs || SEEK_TOLERANCE_MS;

      state = 'running';
      pauseReason = null;
      journal = [];
      lastMutationAt = 0;

      var confirmed = 0;
      var skipped = 0;

      emitProgress({
        mode: 'heal',
        done: 0,
        total: moves.length,
        confirmed: 0,
        skipped: 0,
        currentTimeMs: null,
      });

      try {
        for (var i = 0; i < moves.length; i++) {
          if (state === 'stopping') break;
          if (isTabHiddenFn()) pause('Tab became hidden');
          if (state === 'paused') {
            await waitWhilePaused();
            if (state === 'stopping') break;
          }

          var mv = moves[i];
          var fromMs = Math.round(mv.fromMs);
          var toMs = Math.round(mv.toMs);
          emitProgress({ done: i, currentTimeMs: toMs });

          var beforeSnap = await deps.getSnapshot();
          if (!beforeSnap || !beforeSnap.slots) {
            logFn('Editor unavailable; stopping heal run', 'error');
            break;
          }

          // Re-verify the original flagged manual slot is still present.
          var liveOriginal = null;
          for (var s = 0; s < beforeSnap.slots.length; s++) {
            var sl = beforeSnap.slots[s];
            if (sl.type === 'manual' && Math.abs(sl.timeMs - fromMs) <= 100) {
              liveOriginal = sl;
              break;
            }
          }
          if (!liveOriginal) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' skipped (original slot no longer present)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          // Phase 1: Insert clean replacement at toMs FIRST.
          var seekRes = await seekWithRetry(toMs);
          if (!seekRes || !seekRes.success) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' skipped (seek to replacement failed)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }
          if (Number.isFinite(seekRes.playheadMs) && Math.abs(seekRes.playheadMs - toMs) > seekToleranceMs) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' skipped (replacement playhead snapped out of range)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          await enforcePacing(pacingMs);
          if (state === 'stopping') break;
          if (isTabHiddenFn()) {
            pause('Tab became hidden before heal insert');
            i--;
            continue;
          }

          var insClick = await deps.clickInsert();
          lastMutationAt = nowFn();
          if (!insClick) {
            pause('Insert button unavailable during heal');
            i--;
            continue;
          }

          var insVerify = await waitForConfirmation(
            beforeSnap.slots,
            function (before, after) {
              return Slots.verifySingleInsert(before, after, toMs, seekToleranceMs);
            },
            confirmTimeoutMs
          );
          if (!insVerify.ok) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' kept (replacement insert unconfirmed; original preserved)', 'warn');
            skipped++;
            emitProgress({ skipped: skipped });
            if (i + 1 < moves.length) pause('Heal replacement unconfirmed');
            continue;
          }

          // Phase 2: Replacement is confirmed; now delete the old flagged slot.
          var midSnap = insVerify.snapshot;
          await enforcePacing(pacingMs);
          if (state === 'stopping') {
            journal.push({ action: 'insert', timeMs: insVerify.check.slot.timeMs, slot: insVerify.check.slot });
            break;
          }

          var delClick = await deps.clickDelete(liveOriginal);
          lastMutationAt = nowFn();
          if (!delClick) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' replacement added, but old flagged delete button missing', 'warn');
            journal.push({ action: 'insert', timeMs: insVerify.check.slot.timeMs, slot: insVerify.check.slot });
            skipped++;
            emitProgress({ skipped: skipped });
            continue;
          }

          var delVerify = await waitForConfirmation(
            midSnap.slots,
            function (before, after) {
              return Slots.verifySingleDelete(before, after, liveOriginal.timeMs, 100);
            },
            confirmTimeoutMs
          );
          if (!delVerify.ok) {
            logFn('  ' + Slots.formatMs(fromMs, true) + ' replacement added, old slot delete unconfirmed', 'warn');
            journal.push({ action: 'insert', timeMs: insVerify.check.slot.timeMs, slot: insVerify.check.slot });
            skipped++;
            emitProgress({ skipped: skipped });
            if (i + 1 < moves.length) pause('Heal delete unconfirmed');
            continue;
          }

          confirmed++;
          journal.push({ action: 'insert', timeMs: insVerify.check.slot.timeMs, slot: insVerify.check.slot });
          logFn('  Healed ' + Slots.formatMs(fromMs, true) + ' -> ' + Slots.formatMs(insVerify.check.slot.timeMs, true), 'info');
          emitProgress({ done: i + 1, confirmed: confirmed });
        }
      } finally {
        state = 'idle';
        pauseReason = null;
        emitProgress({ done: moves.length, currentTimeMs: null });
      }

      return { ok: true, confirmed: confirmed, skipped: skipped, total: moves.length };
    }

    async function revertLastRun(opts) {
      if (state !== 'idle') return { ok: false, reason: 'already_running' };
      var inserts = journal.filter(function (j) { return j.action === 'insert'; });
      if (!inserts.length) return { ok: false, reason: 'nothing_to_revert' };
      logFn('Reverting ' + inserts.length + ' confirmed additions from last run...', 'info');
      return await runDeletions(
        inserts.map(function (j) { return { timeMs: j.timeMs, slot: j.slot }; }),
        Object.assign({}, opts, { isRevert: true })
      );
    }

    return {
      getState: function () { return Object.assign({}, currentProgress, { state: state, pauseReason: pauseReason, canRevert: journal.length > 0 && state === 'idle' }); },
      getJournal: function () { return journal.slice(); },
      resetJournal: resetJournal,
      pause: pause,
      resume: resume,
      stop: stop,
      runInsertions: runInsertions,
      runDeletions: runDeletions,
      runHealMoves: runHealMoves,
      revertLastRun: revertLastRun,
    };
  }

  var api = {
    DEFAULT_PACING_MS: DEFAULT_PACING_MS,
    createExecutor: createExecutor,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollExecutor = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
