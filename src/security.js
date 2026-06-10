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
  if (v.database_specific?.severity) return v.database_specific.severity.toUpperCase();
  for (const s of v.severity || []) {
    const score = typeof s.score === 'number' ? s.score : cvssBaseScore(s.score);
    if (score === null) continue;
    if (score >= 9) return 'CRITICAL';
    if (score >= 7) return 'HIGH';
    if (score >= 4) return 'MODERATE';
    return 'LOW';
  }
  return 'UNKNOWN';
}

// OSV reports CVSS as a vector string (e.g. "CVSS:3.1/AV:N/AC:L/...").
// Computes the CVSS v3.x base score from the vector.
export function cvssBaseScore(vector) {
  if (typeof vector !== 'string') return null;
  const numeric = parseFloat(vector);
  if (!Number.isNaN(numeric) && String(numeric) === vector.trim()) return numeric;
  if (!/^CVSS:3\.[01]\//.test(vector)) return null;

  const m = {};
  for (const part of vector.split('/').slice(1)) {
    const [k, val] = part.split(':');
    m[k] = val;
  }

  const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[m.AV];
  const AC = { L: 0.77, H: 0.44 }[m.AC];
  const UI = { N: 0.85, R: 0.62 }[m.UI];
  const CIA = { H: 0.56, L: 0.22, N: 0 };
  const C = CIA[m.C], I = CIA[m.I], A = CIA[m.A];
  const changed = m.S === 'C';
  const PR = changed
    ? { N: 0.85, L: 0.68, H: 0.5 }[m.PR]
    : { N: 0.85, L: 0.62, H: 0.27 }[m.PR];

  if ([AV, AC, PR, UI, C, I, A].some(x => x === undefined)) return null;

  const iss = 1 - (1 - C) * (1 - I) * (1 - A);
  const impact = changed
    ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15)
    : 6.42 * iss;
  if (impact <= 0) return 0;

  const exploitability = 8.22 * AV * AC * PR * UI;
  const raw = changed
    ? Math.min(1.08 * (impact + exploitability), 10)
    : Math.min(impact + exploitability, 10);
  return Math.ceil(raw * 10) / 10;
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
