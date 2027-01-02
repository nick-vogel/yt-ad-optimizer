'use strict';

const path = require('node:path');

// A node:test reporter that writes one JSON line for each finished test, leaving out the suites. `ran` is
// false for one that failed before its own code did, such as a file that cannot load.
const REACHED = ['testCodeFailure', 'testTimeoutFailure'];

module.exports = async function* names(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details && data.details.type === 'suite') continue;
    if (data.skip !== undefined || data.todo !== undefined) continue;
    const pass = type === 'test:pass';
    const file = data.file ? path.relative(process.cwd(), data.file) : '';
    const isFile = path.resolve(data.name) === data.file;
    const ran = pass || (!isFile && REACHED.includes(data.details && data.details.error && data.details.error.failureType));
    yield JSON.stringify({ name: data.name, file, pass, ran }) + '\n';
  }
};
