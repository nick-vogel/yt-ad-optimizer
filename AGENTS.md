# Mid-Roll Manager

A Manifest V3 browser extension in plain JavaScript. The browser loads this folder as it is, so there is no `package.json`, no dependency and no build step.

## Before a pull request

Run both checks that CI runs (`.github/workflows/ci.yml`):

```bash
git ls-files -z '*.js' | xargs -0 node -e 'for (const file of process.argv.slice(1)) vm.compileFunction(fs.readFileSync(file, "utf8").replace(/^#!.*/, ""), [], { filename: file })'
node --test tests/*.test.js
```

`git ls-files` lists tracked files only, so `git add` a new file first.

## Reading another version

Put braces around a variable that a colon follows: `git show "${tag}:content.js"`. zsh reads `$tag:c`, `$tag:l`, `$tag:s` and others as modifiers, even inside double quotes, and eats part of the path.

## Work that outlives what it was for

`content.js` and `lib/studio-ui.js` run in a page that Studio changes at any moment, next to other Studio tabs, and after an update next to an old copy of the script. Before you commit a change there, list every timer, `await` and storage write on the paths you touched, the ones that were there before included, and check each:

- **A timer that is queued.** Studio shows the next video in the same panel, and a timer armed for the last one still fires. `resetEditorSession` has to clear it. Raising a sequence number only stops work that has already begun.
- **The code after an `await`.** By then the video, the panel or the settings can be different, a run can have started, or the script can be the old one after an update, which `page-bridge.js` still answers. Check again before you draw, plan or store.
- **A write to storage.** All Studio tabs share it. Two tabs on different videos of one queue each see the other's video as current, so a redraw only reads. Write when the user acts, or when this tab moves to another video, and expect another tab to have changed or ended the queue since you read it.

Prove each with a test where the change happens in the middle of the wait. A test that something does not happen also passes on code that can't do it at all, so show in the same test that it does happen when it should. Then run your new tests on the old code: each has to fail there.
