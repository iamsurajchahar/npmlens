export async function fetchBundleSize(pkg) {
  try {
    const res = await fetch(`https://bundlephobia.com/api/size?package=${encodeURIComponent(pkg)}`);
    if (!res.ok) return null;
    const d = await res.json();
    return {
      size: d.size,
      gzip: d.gzip,
      dependencyCount: d.dependencyCount,
      hasJSModule: d.hasJSModule || false,
      hasJSNext: d.hasJSNext || false,
      hasSideEffects: d.hasSideEffects !== false,
    };
  } catch {
    return null;
  }
}

export function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  if (!bytes) return 'Unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
