'use strict';

// A node:test reporter that writes one JSON line for each finished test, leaving out the suites.
module.exports = async function* names(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details && data.details.type === 'suite') continue;
    if (data.skip !== undefined || data.todo !== undefined) continue;
    yield JSON.stringify({ name: data.name, pass: type === 'test:pass' }) + '\n';
  }
};
