import { resolvePackageVersion } from './registry.js';

const sections = ['dependencies', 'optionalDependencies', 'peerDependencies'];

export function diffDependencies(meta, fromSpec, toSpec) {
  const from = resolvePackageVersion(meta, fromSpec);
  const to = resolvePackageVersion(meta, toSpec);
  for (const version of [from, to]) {
    if (!Object.hasOwn(meta.versions || {}, version)) {
      throw new Error(`Missing manifest for ${meta.name}@${version}.`);
    }
  }

  const changes = [];
  for (const section of sections) {
    const before = meta.versions[from][section] || {};
    const after = meta.versions[to][section] || {};
    const names = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const name of [...names].sort()) {
      const previous = Object.hasOwn(before, name) ? before[name] : null;
      const next = Object.hasOwn(after, name) ? after[name] : null;
      if (previous !== next) changes.push({ section, name, before: previous, after: next });
    }
  }
  return { name: meta.name, from, to, changes };
}

export function renderDependencyDiff({ name, from, to, changes }) {
  const lines = [`${name}  ${from} → ${to}`];
  if (!changes.length) lines.push('No changes to declared runtime, optional, or peer dependency ranges.');
  for (const section of sections) {
    const entries = changes.filter(change => change.section === section);
    if (!entries.length) continue;
    lines.push('', section);
    for (const entry of entries) {
      if (entry.before === null) lines.push(`  + ${entry.name}  ${entry.after}`);
      else if (entry.after === null) lines.push(`  - ${entry.name}  ${entry.before}`);
      else lines.push(`  ~ ${entry.name}  ${entry.before} → ${entry.after}`);
    }
  }
  return lines.join('\n');
}
