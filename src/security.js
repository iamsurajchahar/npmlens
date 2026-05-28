export async function checkVulnerabilities(pkg, version) {
  const vulns = [];

  try {
    const res = await fetch('https://api.osv.dev/v1/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        package: { name: pkg, ecosystem: 'npm' },
        ...(version ? { version } : {}),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      for (const v of data.vulns || []) {
        vulns.push({
          id: v.id,
          summary: v.summary || 'No summary',
          severity: getSeverity(v),
          published: v.published ? new Date(v.published) : null,
          aliases: v.aliases || [],
          url: v.references?.find(r => r.type === 'ADVISORY')?.url
            || `https://osv.dev/vulnerability/${v.id}`,
        });
      }
    }
  } catch {}

  return vulns;
}

function getSeverity(v) {
  if (v.database_specific?.severity) return v.database_specific.severity;
  if (v.severity?.length) {
    const s = v.severity[0].score;
    if (s >= 9) return 'CRITICAL';
    if (s >= 7) return 'HIGH';
    if (s >= 4) return 'MODERATE';
    return 'LOW';
  }
  return 'UNKNOWN';
}

export function getSecurityScore(vulns) {
  if (!vulns.length) return { score: 100, label: 'No known vulnerabilities' };

  const critical = vulns.filter(v => v.severity === 'CRITICAL').length;
  const high = vulns.filter(v => v.severity === 'HIGH').length;
  const moderate = vulns.filter(v => v.severity === 'MODERATE').length;
  const score = Math.max(0, 100 - critical * 30 - high * 15 - moderate * 5);

  const parts = [];
  if (critical) parts.push(`${critical} critical`);
  if (high) parts.push(`${high} high`);
  if (moderate) parts.push(`${moderate} moderate`);

  return { score, label: parts.join(', ') };
}
