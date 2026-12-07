import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffDependencies, renderDependencyDiff } from '../src/dependency-diff.js';

const meta = {
  name: '@example/app',
  'dist-tags': { latest: '2.0.0' },
  versions: {
    '1.0.0': {
      dependencies: { moved: '1', kept: '1', updated: '^1' },
      devDependencies: { test: '1' },
      peerDependencies: { removed: '1' },
    },
    '2.0.0': {
      dependencies: { updated: '^2', kept: '1', added: '3' },
      optionalDependencies: { moved: '1', constructor: '*' },
    },
  },
};

test('diff resolves ranges and tags and reports ordered manifest changes', () => {
  const diff = diffDependencies(meta, '^1', 'latest');
  assert.deepEqual(diff, {
    name: meta.name, from: '1.0.0', to: '2.0.0',
    changes: [
      { section: 'dependencies', name: 'added', before: null, after: '3' },
      { section: 'dependencies', name: 'moved', before: '1', after: null },
      { section: 'dependencies', name: 'updated', before: '^1', after: '^2' },
      { section: 'optionalDependencies', name: 'constructor', before: null, after: '*' },
      { section: 'optionalDependencies', name: 'moved', before: null, after: '1' },
      { section: 'peerDependencies', name: 'removed', before: '1', after: null },
    ],
  });
  const report = renderDependencyDiff(diff);
  assert.match(report, /\+ added  3/);
  assert.match(report, /~ updated  \^1 → \^2/);
  assert.match(report, /- removed  1/);
});

test('diff reports an empty comparison when selectors resolve to the same release', () => {
  const diff = diffDependencies(meta, '2.0.0', 'latest');
  assert.deepEqual(diff.changes, []);
  assert.match(renderDependencyDiff(diff), /No changes/);
});

test('diff reports unavailable versions and dangling tags', () => {
  assert.throws(() => diffDependencies(meta, 'constructor', 'latest'), /not found/);
  assert.throws(() => diffDependencies(meta, '^3', 'latest'), /not found/);
  const dangling = { ...meta, 'dist-tags': { next: '3.0.0' } };
  assert.throws(() => diffDependencies(dangling, '1.0.0', 'next'), /Missing manifest/);
});
