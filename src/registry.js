const REGISTRY = 'https://registry.npmjs.org';
const API = 'https://api.npmjs.org';

export async function fetchPackageMetadata(name) {
  const res = await fetch(`${REGISTRY}/${encodeURIComponent(name)}`);
  if (!res.ok) {
    if (res.status === 404) throw new Error(`Package "${name}" not found on npm.`);
    throw new Error(`npm registry returned ${res.status}`);
  }
  return res.json();
}

export function extractPackageInfo(meta) {
  const latest = meta['dist-tags']?.latest;
  const ver = meta.versions?.[latest];
  const time = meta.time || {};

  const deps = ver?.dependencies || {};
  const devDeps = ver?.devDependencies || {};
  const peerDeps = ver?.peerDependencies || {};

  const allVersions = Object.keys(meta.versions || {});

  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const versionsLastYear = allVersions.filter(v => time[v] && new Date(time[v]) > oneYearAgo);

  return {
    name: meta.name,
    description: meta.description || 'No description',
    latest,
    license: ver?.license || meta.license || 'Unknown',
    homepage: meta.homepage || null,
    repository: cleanRepoUrl(meta.repository),
    keywords: meta.keywords || [],
    maintainers: (meta.maintainers || []).map(m => m.name || m),
    created: time.created ? new Date(time.created) : null,
    lastPublished: time.modified ? new Date(time.modified) : null,
    latestPublished: time[latest] ? new Date(time[latest]) : null,
    totalVersions: allVersions.length,
    versionsLastYear: versionsLastYear.length,
    recentVersions: allVersions.slice(-10).reverse(),
    dependencies: Object.keys(deps),
    dependencyCount: Object.keys(deps).length,
    devDependencyCount: Object.keys(devDeps).length,
    peerDependencies: Object.keys(peerDeps),
    deprecated: ver?.deprecated || null,
  };
}

function cleanRepoUrl(repo) {
  if (!repo) return null;
  let url = typeof repo === 'string' ? repo : repo.url;
  if (!url) return null;
  return url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^ssh:\/\/git@/, 'https://');
}

export function extractGitHubInfo(repoUrl) {
  if (!repoUrl) return null;
  const m = repoUrl.match(/github\.com[/:]([^/]+)\/([^/]+)/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

export async function fetchDownloadStats(pkg) {
  const results = {};

  await Promise.all(['last-week', 'last-month', 'last-year'].map(async range => {
    try {
      const res = await fetch(`${API}/downloads/point/${range}/${encodeURIComponent(pkg)}`);
      if (res.ok) results[range] = (await res.json()).downloads;
    } catch {}
  }));

  try {
    const res = await fetch(`${API}/downloads/range/last-month/${encodeURIComponent(pkg)}`);
    if (res.ok) {
      const data = await res.json();
      results.daily = (data.downloads || []).map(d => ({ day: d.day, downloads: d.downloads }));
    }
  } catch {}

  return results;
}

export async function fetchFullDependencyTree(pkg, maxDepth = 3) {
  const seen = new Set();
  const root = { name: pkg, children: [] };

  async function walk(node, depth) {
    if (depth >= maxDepth || seen.has(node.name)) return;
    seen.add(node.name);

    try {
      const res = await fetch(`${REGISTRY}/${encodeURIComponent(node.name)}/latest`);
      if (!res.ok) return;
      const data = await res.json();

      for (const dep of Object.keys(data.dependencies || {})) {
        const child = { name: dep, children: [] };
        node.children.push(child);
        await walk(child, depth + 1);
      }
    } catch {}
  }

  await walk(root, 0);
  return { tree: root, totalTransitive: seen.size - 1 };
}
