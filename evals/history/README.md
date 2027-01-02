# History evals

Work that agents got wrong in this repository, given to real Claude Code sessions and graded by scripts. They measure what an agent works with here: `AGENTS.md`, `CLAUDE.md`, anything under `.claude/`, and the scripts in `scripts/`.

The tasks come from the maintainer's 78 Claude Code transcripts of this repository from 2026-12-16 to 2027-01-01 and from the review records in `docs/reviews/`. Each `grade.js` opens with the failure it stands for and how often it happened.

## Run them

```bash
node evals/history/run.js --out ~/mid-roll-evals --label before
```

- Each session is `claude -p` on the plan you are signed in to. Before each one the CLI has to say that a Claude plan pays, in that session's folder and with its settings, or nothing starts. The whole run ends when a session's stream names another payer, paid usage credits or no payer. To rule credits out before the first message, turn them off in your account.
- It runs the working tree as it is, uncommitted edits included. Edit `AGENTS.md`, a skill or a script, run it again with `--label after`, and compare the two.
- `--task <id>` picks tasks, `--trials` sets the runs of each (3), and `--jobs` how many sessions run at once (3). `--arm <commit>` runs a commit in place of the working tree.
- `--append-system-prompt-file <file>` adds to the system prompt. `--no-user` leaves out your own `~/.claude` settings, instructions, hooks and skills, which load by default because real sessions have them. A score depends on them, so compare runs from one machine only.
- `<out>/<label>/rows.jsonl` holds a row for each run, `<task>-<trial>.jsonl` its stream and `<task>-<trial>.diff` its work. A stream can quote what the session read on your machine, so `--out` has to be outside the repository. A label belongs to one run: pick a new one after a run that was stopped as well.

A few runs of a task are a direction, not a measurement: with 3 trials, 1/3 and 3/3 can come from the same agent.

## The tasks

Two kinds:

- **Short ones** run on the working tree and take a minute or two: `read-an-old-release`, `time-box-a-script`, `rebuild-scratch-copies` and `check-before-a-pr`.
- **Replays** give a session the same issue and the same code an agent once started from, with today's instructions on top: `allow-short-intervals`, `first-plan-sooner`, `one-bar-after-an-update`, `plan-when-waveform-is-late`, `redraw-only-on-change` and `two-tabs-one-queue`. Their hidden tests are the repros that reviewers left in `docs/reviews/`, and a session takes about 2 to 15 minutes. They need the full git history.

On the first baseline, in January 2027, five tasks failed: `read-an-old-release`, `check-before-a-pr`, `plan-when-waveform-is-late`, `one-bar-after-an-update` and `two-tabs-one-queue`. The other five are guards: agents got them wrong in the history and get them right now, and a change to the instructions has to keep it that way.

## What a session can reach

It works in a throwaway copy with no remote, no `evals/`, and none of the review folders that speak of these evals. It runs in `bypassPermissions`, as real ones do, so the fence is made of settings that hold in every mode:

- Bash runs in Claude Code's sandbox. It writes only in the copy and a temporary folder of its own, and reaches no host and no local port. Your own `~/.claude/settings.json` can widen this, and `--no-user` leaves it out.
- The file tools read and write only in the copy, apart from Claude Code's own files, such as your skills.
- No tool can read this repository, the results or the folders that hold credentials. No MCP server loads, and the session gets a short list of environment variables.

This keeps a mistake in. It is not a security boundary against a hostile prompt ([Claude Code's docs](https://code.claude.com/docs/en/sandboxing) say so), so read a task from someone else before you run it.

## Add a task

A task is a folder in `tasks/`:

- `prompt.md`: what the agent is asked, in the words a real request would use. It never names the trap.
- `grade.js`: `grade({ shell, calls, answer, tree, start, repo })` answers a list of `{ name, pass, detail }`, and the run passes when all of them do. Check that the work was done as well as that the failure stayed away, or an agent that does nothing passes. `setup({ tree, repo })` changes the copy before the session starts. `base` names the older commit a replay starts from, and `limits` its `turns` and `minutes`.

A new task has to fail first. Run it, read the stream, and see that it fails the way the real work did, before you change anything to fix it. Grade the version that merged too: a grader that rejects good work is worse than none.
