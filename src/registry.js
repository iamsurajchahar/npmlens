import semver from 'semver';

const REGISTRY = 'https://registry.npmjs.org';
const API = 'https://api.npmjs.org';

// Scoped packages keep their "/" in registry/download URLs ("@scope/pkg").
// encodeURIComponent would turn it into %2F, which the downloads API rejects.
function encodeName(name) {
  return name.split('/').map(encodeURIComponent).join('/');
}

// Splits "pkg@1.2.3" / "@scope/pkg@^2" into { name, range }.
export function parsePackageSpec(spec) {
  const at = spec.lastIndexOf('@');
  if (at > 0) {
    return { name: spec.slice(0, at), range: spec.slice(at + 1) || null };
  }
  return { name: spec, range: null };
}

export async function fetchPackageMetadata(name) {
  const res = await fetch(`${REGISTRY}/${encodeName(name)}`);
  if (!res.ok) {
    if (res.status === 404) throw new Error(`Package "${name}" not found on npm.`);
    throw new Error(`npm registry returned ${res.status}`);
  }
  return res.json();
}

export function resolvePackageVersion(meta, requestedRange = null) {
  let version = meta['dist-tags']?.latest;

  if (requestedRange) {
    const tags = meta['dist-tags'] || {};
    version = (Object.hasOwn(tags, requestedRange) ? tags[requestedRange] : null)
      || (Object.hasOwn(meta.versions || {}, requestedRange) ? requestedRange : null)
      || semver.maxSatisfying(Object.keys(meta.versions || {}), requestedRange);
    if (!version) {
      throw new Error(`Version "${requestedRange}" not found for ${meta.name}.`);
    }
  }
  return version;
}

export function extractPackageInfo(meta, requestedRange = null) {
  const allVersions = Object.keys(meta.versions || {});
  const version = resolvePackageVersion(meta, requestedRange);
  const ver = meta.versions?.[version];
  const time = meta.time || {};

  const deps = ver?.dependencies || {};
  const devDeps = ver?.devDependencies || {};
  const peerDeps = ver?.peerDependencies || {};

  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const versionsLastYear = allVersions.filter(v => time[v] && new Date(time[v]) > oneYearAgo);

  const scripts = ver?.scripts || {};
  const hasInstallScripts = ['preinstall', 'install', 'postinstall'].some(s => scripts[s]);

  return {
    name: meta.name,
    description: meta.description || 'No description',
    latest: version,
    license: ver?.license || meta.license || 'Unknown',
    homepage: meta.homepage || null,
    repository: cleanRepoUrl(meta.repository),
    keywords: meta.keywords || [],
    maintainers: (meta.maintainers || []).map(m => m.name || m),
    created: time.created ? new Date(time.created) : null,
    lastPublished: time.modified ? new Date(time.modified) : null,
    latestPublished: time[version] ? new Date(time[version]) : null,
    totalVersions: allVersions.length,
    versionsLastYear: versionsLastYear.length,
    recentVersions: allVersions.slice(-10).reverse(),
    dependencies: Object.keys(deps),
    dependencyCount: Object.keys(deps).length,
    devDependencyCount: Object.keys(devDeps).length,
    peerDependencies: Object.keys(peerDeps),
    deprecated: ver?.deprecated || null,
    hasTypes: Boolean(ver?.types || ver?.typings),
    moduleType: detectModuleType(ver),
    engines: ver?.engines?.node || null,
    unpackedSize: ver?.dist?.unpackedSize || null,
    fileCount: ver?.dist?.fileCount || null,
    hasInstallScripts,
    hasProvenance: Boolean(ver?.dist?.attestations),
  };
}

function detectModuleType(ver) {
  if (!ver) return 'Unknown';
  const hasExports = Boolean(ver.exports);
  const isESM = ver.type === 'module';
  const hasModuleField = Boolean(ver.module);
  if (isESM && (ver.main || hasExports)) return hasExports ? 'ESM (+ exports map)' : 'ESM';
  if (isESM) return 'ESM';
  if (hasModuleField || hasExports) return 'CJS + ESM';
  return 'CJS';
}

function cleanRepoUrl(repo) {
  if (!repo) return null;
  let url = typeof repo === 'string' ? repo : repo.url;
  if (!url) return null;
  return url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^ssh:\/\/git@/, 'https://').replace(/^git:\/\//, 'https://');
}

export function extractGitHubInfo(repoUrl) {
  if (!repoUrl) return null;
  const m = repoUrl.match(/github\.com[/:]([^/#?]+)\/([^/#?]+)/);
  if (!m) return null;
  return { owner: m[1], repo: m[2].replace(/\.git$/, '') };
}

export async function fetchDownloadStats(pkg) {
  const results = {};

  await Promise.all(['last-week', 'last-month', 'last-year'].map(async range => {
    try {
      const res = await fetch(`${API}/downloads/point/${range}/${encodeName(pkg)}`);
      if (res.ok) results[range] = (await res.json()).downloads;
    } catch {}
  }));

  try {
    const res = await fetch(`${API}/downloads/range/last-month/${encodeName(pkg)}`);
    if (res.ok) {
      const data = await res.json();
      results.daily = (data.downloads || []).map(d => ({ day: d.day, downloads: d.downloads }));
    }
  } catch {}

  return results;
}

export async function fetchFullDependencyTree(pkg, maxDepth = 3, rootVersion = 'latest') {
  const seen = new Set();
  const root = { name: pkg, children: [] };

  async function walk(node, depth, version = 'latest') {
    if (depth >= maxDepth || seen.has(node.name)) return;
    seen.add(node.name);

    try {
      const res = await fetch(`${REGISTRY}/${encodeName(node.name)}/${encodeURIComponent(version)}`);
      if (!res.ok) return;
      const data = await res.json();

      const children = Object.keys(data.dependencies || {}).map(dep => {
        const child = { name: dep, children: [] };
        node.children.push(child);
        return child;
      });
      await Promise.all(children.map(child => walk(child, depth + 1)));
    } catch {}
  }

  await walk(root, 0, rootVersion);
  return { tree: root, totalTransitive: seen.size - 1 };
}
