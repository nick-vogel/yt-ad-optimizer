'use strict';

// Runs one headless Claude Code session on the signed-in plan, inside a fence, and ends all it started.

const { execFile, spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

// What a session gets of this process's environment. Everything else stays out: a token, what the
// session that started this one set, and ANTHROPIC_API_KEY, which would bill the API and not the plan.
const KEPT_ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|LANG|LC_\w+|TERM|COLORTERM|TZ|CLAUDE_CONFIG_DIR)$/;

function sessionEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => KEPT_ENV.test(name));
  return { ...Object.fromEntries(kept), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
}

/**
 * What a session may reach. It runs in `bypassPermissions`, as the real ones do, so the fence is made
 * of settings that hold in every mode: the file tools stay in the session's folder, and Bash stays in
 * Claude Code's sandbox, which writes only there and to its own temporary folder, and reaches no host
 * and no local port, such as the database of another project.
 * `closed` names the folders no tool may read: this repository, which holds the graders, and the results.
 */
function sessionSettings({ closed = [], home = os.homedir(), config = process.env.CLAUDE_CONFIG_DIR } = {}) {
  // The transcripts hold how earlier sessions solved the same work. The rest hold credentials.
  const paths = [
    ...(config ? [path.join(path.resolve(config), 'projects')] : []),
    ...['.claude/projects', '.codex', '.gemini', '.config', '.ssh', '.aws', '.gnupg', '.kube', '.docker', '.t3'].map((name) => path.join(home, name)),
    ...closed,
  ];
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], strictAllowlist: true, allowLocalBinding: false },
      filesystem: { denyRead: paths },
    },
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      // A rule for an absolute path starts with two slashes.
      deny: ['Edit(~/**)', ...paths.map((name) => 'Read(/' + name + '/**)')],
    },
  };
}

const defaults = { model: 'claude-opus-5-6', effort: 'high', turns: 80, minutes: 25 };

/** The `claude` arguments of a session. Its prompt goes to standard input. */
function sessionArgs({ model, effort, turns, user, systemPromptFile, closed }) {
  return [
    '-p',
    '--model', model,
    '--effort', effort,
    '--max-turns', String(turns),
    '--output-format', 'stream-json',
    '--verbose',
    '--no-session-persistence',
    // No MCP server: one signed in on this machine reaches real accounts.
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--permission-mode', 'bypassPermissions',
    // No tool that reaches the web, other sessions or the maintainer's phone.
    '--tools', 'Bash,Read,Edit,Write,Skill,Monitor,TaskStop',
    '--setting-sources', user ? 'user,project' : 'project',
    '--settings', JSON.stringify(sessionSettings({ closed })),
    ...(systemPromptFile ? ['--append-system-prompt-file', systemPromptFile] : []),
  ];
}

const read = (command, args) => spawnSync(command, args, { encoding: 'utf8', maxBuffer: Infinity }).stdout || '';
const markOf = (tree) => 'SESSION_FOLDER=' + tree;

/** The processes that work in the session's folder, or hold its mark in their environment. */
function markedBy(tree, pids) {
  const isInTree = (folder) => (folder + '/').startsWith(tree + '/');
  if (process.platform === 'linux') {
    return pids.filter((pid) => {
      try {
        if (isInTree(fs.readlinkSync('/proc/' + pid + '/cwd'))) return true;
        return fs.readFileSync('/proc/' + pid + '/environ', 'utf8').split('\0').includes(markOf(tree));
      } catch (_) {
        return false; // it has ended, or is another user's
      }
    });
  }
  // macOS shows no environment for its own programs, such as `sh`, and a server can change folder.
  const folders = read('lsof', ['-a', '-d', 'cwd', '-Fpn']).matchAll(/^p(\d+)\nfcwd\nn(.*)$/gm);
  const environments = read('ps', ['-axEww', '-o', 'pid=,command=']).split('\n');
  return [
    ...[...folders].filter(([, , folder]) => isInTree(folder)).map(([, pid]) => Number(pid)),
    ...environments.filter((line) => (line + ' ').includes(' ' + markOf(tree) + ' ')).map((line) => parseInt(line, 10)),
  ];
}

/** The process groups of a session: its own, and those of what it started, found by parent or mark. */
function groupsOf(child, tree) {
  const processes = read('ps', ['-axo', 'pid=,ppid=,pgid=']).trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number));
  const family = new Set([child.pid, ...markedBy(tree, processes.map(([pid]) => pid))]);
  const groups = new Set([child.pid]);
  // Until a pass finds no one new: `ps` does not list a parent before its children.
  for (let size = 0; size < family.size;) {
    size = family.size;
    for (const [pid, parent, group] of processes) {
      if (!family.has(pid) && !family.has(parent)) continue;
      family.add(pid);
      groups.add(group);
    }
  }
  const own = processes.find(([pid]) => pid === process.pid);
  groups.delete(own && own[2]);
  return groups;
}

/** Signals a process group, and answers whether any of it was still there. */
function signal(group, name) {
  try {
    return process.kill(-group, name);
  } catch (_) {
    return false;
  }
}

/** Ends a session and all it started: asks first, and insists after five seconds. */
async function endGroups(child, tree) {
  const began = Date.now();
  const asked = new Set();
  // Looks again each time, since a session can start a command while it ends. Ten seconds in all:
  // nothing ends a process that is stuck in the kernel.
  for (let waited = 0; waited < 10000; waited = Date.now() - began) {
    const left = [...asked].filter((group) => signal(group, waited < 5000 ? 0 : 'SIGKILL'));
    const found = [...groupsOf(child, tree)].filter((group) => !asked.has(group) && signal(group, 'SIGTERM'));
    found.forEach((group) => asked.add(group));
    if (!left.length && !found.length) break;
    await sleep(100);
  }
  // A process that got away can hold the streams open for good, and `close` waits for them.
  const late = Date.now() + 5000;
  while (!(child.stdout.closed && child.stderr.closed) && Date.now() < late) await sleep(50);
  child.stdout.destroy();
  child.stderr.destroy();
}

const running = new Map();
const ending = new Map();
let stopping = false;

function end(child, tree) {
  if (!ending.has(child)) ending.set(child, endGroups(child, tree));
  return ending.get(child);
}

const isStopping = () => stopping;

/** Ends every session still running, and answers once they are gone. No other can start after it. */
async function stopSessions() {
  stopping = true;
  await Promise.all([...running].map(([child, { tree }]) => end(child, tree)));
  await Promise.all([...running.values()].map(({ ended }) => ended));
}

/**
 * Throws unless the CLI says, before anything starts, that the signed-in Claude plan pays in this folder.
 * The first event of a session cannot tell: it says "none" for a cloud provider too.
 */
async function requirePlan({ command, cwd, env }) {
  const { error, stdout } = await new Promise((resolve) => {
    execFile(command, ['auth', 'status'], { cwd, env, timeout: 30000 }, (failed, out) => resolve({ error: failed, stdout: out }));
  });
  let status;
  try {
    status = JSON.parse(stdout);
  } catch (_) {
    throw new Error('`claude auth status` did not say who pays' + (error ? ': ' + error.message.split('\n')[0] : ''));
  }
  const { loggedIn, authMethod, apiProvider, apiKeySource = 'none', subscriptionType } = status;
  if (error || loggedIn !== true || authMethod !== 'claude.ai' || apiProvider !== 'firstParty' || apiKeySource !== 'none' || !subscriptionType) {
    // Not the whole status: it holds the address of the account.
    throw new Error('no session started, because a signed-in Claude plan would not pay for it: '
      + JSON.stringify({ loggedIn, authMethod, apiProvider, apiKeySource, subscriptionType }));
  }
}

/** What one line of a stream says about the payer: 'plan', another payer, or undefined. */
function payerIn(line) {
  if (!/"init"|"rate_limit_event"/.test(line)) return undefined;
  let event;
  try {
    event = JSON.parse(line);
  } catch (_) {
    return undefined;
  }
  if (event.type === 'system' && event.subtype === 'init') {
    return event.apiKeySource === 'none' ? 'plan' : event.apiKeySource || 'an unnamed source';
  }
  if (event.type === 'rate_limit_event' && event.rate_limit_info && event.rate_limit_info.isUsingOverage) return 'usage credits';
  return undefined;
}

/**
 * Runs one session in `cwd`, a folder of its own, since what works in there ends with the session.
 * Answers its stream, or undefined when `stopSessions` ended it. Throws, and stops every other
 * session, when anything but the signed-in plan pays for it or the stream never says who does.
 */
async function runSession({ command = 'claude', args, cwd, prompt, minutes }) {
  if (stopping) return undefined;
  const began = Date.now();
  const tree = fs.realpathSync.native(cwd);
  // Every session on a computer shares one temporary folder unless it is given its own. Two that pick
  // the same name there read or delete each other's work. Short, because a socket's path has a limit.
  const temporary = fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/private/tmp' : os.tmpdir(), 'mrm-'));
  const env = { ...sessionEnv(), SESSION_FOLDER: tree, TMPDIR: temporary, CLAUDE_CODE_TMPDIR: temporary };
  const removeTemporary = () => fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  try {
    await requirePlan({ command, cwd, env });
  } catch (error) {
    removeTemporary();
    throw error;
  }
  if (stopping) {
    removeTemporary();
    return undefined;
  }
  const child = spawn(command, args, {
    cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true,
  });
  const failure = new Promise((resolve) => child.on('error', resolve));
  const closed = new Promise((resolve) => child.on('close', () => resolve()));
  // A session that ends by itself can leave a server behind too.
  child.on('exit', () => { end(child, tree); });
  const ended = Promise.race([failure, closed.then(() => end(child, tree))]).finally(() => {
    running.delete(child);
    removeTemporary();
  });
  running.set(child, { tree, ended });
  let stream = '';
  let stderr = '';
  let paidBy;
  let readTo = 0;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; end(child, tree); }, minutes * 60000);
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stream += chunk;
    // Whole lines only: a chunk can end inside one.
    for (let end = stream.indexOf('\n', readTo); end !== -1; end = stream.indexOf('\n', readTo)) {
      const payer = payerIn(stream.slice(readTo, end));
      readTo = end + 1;
      if (payer && (!paidBy || paidBy === 'plan')) paidBy = payer;
    }
    if (paidBy && paidBy !== 'plan') stopSessions();
  });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const error = await ended;
  clearTimeout(timer);
  if (error) throw error;
  if (paidBy && paidBy !== 'plan') throw new Error('the session was billed to ' + paidBy + ', not to the plan');
  if (stopping) return undefined;
  if (!paidBy) throw new Error('the session never said who pays: ' + (stderr || stream).slice(0, 300));
  return { stream, stderr, timedOut, seconds: Math.round((Date.now() - began) / 1000) };
}

module.exports = { defaults, isStopping, runSession, sessionArgs, sessionEnv, sessionSettings, stopSessions };
