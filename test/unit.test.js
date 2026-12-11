import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parsePackageSpec, extractGitHubInfo, extractPackageInfo, fetchFullDependencyTree } from '../src/registry.js';
import { cvssBaseScore, getSecurityScore } from '../src/security.js';
import { formatBytes } from '../src/bundlesize.js';
import { calculateHealthScore } from '../src/scoring.js';

test('parsePackageSpec handles plain names', () => {
  assert.deepEqual(parsePackageSpec('express'), { name: 'express', range: null });
});

test('parsePackageSpec handles name@version', () => {
  assert.deepEqual(parsePackageSpec('lodash@4.17.20'), { name: 'lodash', range: '4.17.20' });
});

test('parsePackageSpec handles scoped packages', () => {
  assert.deepEqual(parsePackageSpec('@babel/core'), { name: '@babel/core', range: null });
  assert.deepEqual(parsePackageSpec('@babel/core@7.0.0'), { name: '@babel/core', range: '7.0.0' });
});

test('dependency tree starts at the selected release, including for scoped packages', async (t) => {
  const manifests = {
    'https://registry.npmjs.org/%40demo/pkg/1.0.0': { dependencies: { legacy: '^1' } },
    'https://registry.npmjs.org/%40demo/pkg/latest': { dependencies: { modern: '^2' } },
    'https://registry.npmjs.org/legacy/latest': { dependencies: { nested: '^1' } },
  };
  t.mock.method(globalThis, 'fetch', async (url) => ({
    ok: Object.hasOwn(manifests, url),
    json: async () => manifests[url],
  }));

  const pinned = await fetchFullDependencyTree('@demo/pkg', 2, '1.0.0');
  assert.deepEqual(pinned.tree.children, [{ name: 'legacy', children: [{ name: 'nested', children: [] }] }]);

  const current = await fetchFullDependencyTree('@demo/pkg', 1);
  assert.deepEqual(current.tree.children, [{ name: 'modern', children: [] }]);
});

test('extractGitHubInfo parses standard URLs', () => {
  assert.deepEqual(extractGitHubInfo('https://github.com/expressjs/express'), { owner: 'expressjs', repo: 'express' });
});

test('extractGitHubInfo strips fragments and .git', () => {
  assert.deepEqual(extractGitHubInfo('https://github.com/owner/repo#readme'), { owner: 'owner', repo: 'repo' });
  assert.deepEqual(extractGitHubInfo('https://github.com/owner/repo.git'), { owner: 'owner', repo: 'repo' });
});

test('extractGitHubInfo handles git: shorthand', () => {
  assert.deepEqual(extractGitHubInfo('git@github.com:owner/repo'), { owner: 'owner', repo: 'repo' });
});

test('extractGitHubInfo returns null for non-GitHub URLs', () => {
  assert.equal(extractGitHubInfo('https://gitlab.com/owner/repo'), null);
  assert.equal(extractGitHubInfo(null), null);
});

test('cvssBaseScore computes a critical CVSS 3.1 vector', () => {
  // CVE-2021-44228 (Log4Shell) style vector: 10.0
  const score = cvssBaseScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H');
  assert.equal(score, 10);
});

test('cvssBaseScore computes a medium CVSS 3.1 vector', () => {
  const score = cvssBaseScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N');
  assert.equal(score, 4.3);
});

test('cvssBaseScore handles numeric strings and garbage', () => {
  assert.equal(cvssBaseScore('7.5'), 7.5);
  assert.equal(cvssBaseScore('not-a-vector'), null);
  assert.equal(cvssBaseScore(undefined), null);
});

test('getSecurityScore is 100 with no vulns', () => {
  assert.deepEqual(getSecurityScore([]), { score: 100, label: 'No known vulnerabilities' });
});

test('formatBytes formats sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(null), 'Unknown');
});

test('extractPackageInfo resolves a requested version', () => {
  const meta = {
    name: 'fake',
    'dist-tags': { latest: '2.0.0' },
    versions: {
      '1.0.0': { dependencies: { a: '1.0.0' } },
      '2.0.0': { dependencies: {} },
    },
    time: { created: '2020-01-01', modified: '2024-01-01', '1.0.0': '2020-01-01', '2.0.0': '2024-01-01' },
  };
  assert.equal(extractPackageInfo(meta).latest, '2.0.0');
  assert.equal(extractPackageInfo(meta, '1.0.0').latest, '1.0.0');
  assert.equal(extractPackageInfo(meta, '^1').latest, '1.0.0');
  assert.throws(() => extractPackageInfo(meta, '3.0.0'), /not found/);
});

test('extractPackageInfo flags install scripts', () => {
  const meta = {
    name: 'fake',
    'dist-tags': { latest: '1.0.0' },
    versions: { '1.0.0': { scripts: { postinstall: 'node evil.js' } } },
    time: {},
  };
  assert.equal(extractPackageInfo(meta).hasInstallScripts, true);
});

test('calculateHealthScore penalizes deprecated packages', () => {
  const pkg = {
    name: 'old', dependencyCount: 0, versionsLastYear: 0, peerDependencies: [],
    latestPublished: new Date(), deprecated: 'use something else',
    hasInstallScripts: false, hasProvenance: false, hasTypes: false,
  };
  const health = calculateHealthScore(pkg, null, null, []);
  assert.equal(health.scores.maintenance, 10);
  assert.ok(health.warnings.some(w => w.startsWith('DEPRECATED')));
});

test('calculateHealthScore rewards healthy packages', () => {
  const pkg = {
    name: 'good', dependencyCount: 0, versionsLastYear: 6, peerDependencies: [],
    latestPublished: new Date(), deprecated: null,
    hasInstallScripts: false, hasProvenance: true, hasTypes: true,
  };
  const github = { archived: false, stars: 20000, issueCloseRatio: '95.0', lastCommitDate: new Date() };
  const bundle = { gzip: 2048 };
  const health = calculateHealthScore(pkg, github, bundle, []);
  assert.ok(health.overall >= 90, `expected >= 90, got ${health.overall}`);
  assert.ok(health.positives.includes('Ships TypeScript types'));
  assert.ok(health.positives.includes('Published with provenance attestation'));
});
