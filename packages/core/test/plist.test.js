'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const { plist } = require('../src/kernel/plist');

test('macOS reads back every kind of value, with markup characters intact', () => {
  const fields = {
    Text: 'a & b <c>',
    Count: 60,
    On: true,
    Off: false,
    List: ['x', { Nested: 'y' }],
    Dict: { Hour: 3, 'K&V': 'z' },
  };
  const json = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input: plist(fields), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json), fields);
});

test('a missing value is refused rather than written as text', () => {
  assert.throws(() => plist({ Label: undefined }), TypeError);
  assert.throws(() => plist({ Label: null }), TypeError);
});
