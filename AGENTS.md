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
