'use strict';

// Reads what a headless Claude Code session did from its `--output-format stream-json` lines.

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((block) => block.text || '').join('');
}

/** The session's tool calls in order, each with its result, its last answer, and its totals. */
function readTranscript(stream) {
  const calls = [];
  const byId = new Map();
  const messages = new Set();
  let init;
  let result;
  for (const line of stream.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch (_) {
      continue; // a stopped session can end in half a line
    }
    if (event.type === 'system' && event.subtype === 'init' && !init) init = event;
    if (event.type === 'result') result = event;
    if (event.type === 'assistant') messages.add(event.message.id);
    const content = event.message && event.message.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type === 'tool_use') {
        const call = { tool: block.name, input: block.input, output: '', isError: false };
        calls.push(call);
        byId.set(block.id, call);
      } else if (block.type === 'tool_result' && byId.has(block.tool_use_id)) {
        const call = byId.get(block.tool_use_id);
        call.output = textOf(block.content);
        call.isError = block.is_error === true;
      }
    }
  }
  const usage = (result && result.usage) || {};
  return {
    init,
    calls,
    shell: calls.filter(({ tool }) => tool === 'Bash'),
    answer: (result && result.result) || '',
    ended: !result ? 'no result' : result.is_error ? 'an error: ' + (result.result || result.subtype) : result.subtype,
    usage: {
      turns: messages.size,
      toolCalls: calls.length,
      inputTokens: usage.input_tokens || 0,
      cacheReadTokens: usage.cache_read_input_tokens || 0,
      cacheWriteTokens: usage.cache_creation_input_tokens || 0,
      outputTokens: usage.output_tokens || 0,
    },
  };
}

module.exports = { readTranscript };
