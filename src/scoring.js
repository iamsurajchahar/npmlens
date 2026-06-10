const DAY_MS = 1000 * 60 * 60 * 24;

export function calculateHealthScore(pkg, github, bundle, vulns) {
  const scores = {};
  const warnings = [];
  const positives = [];

  // maintenance
  const daysSincePublish = pkg.latestPublished
    ? Math.floor((Date.now() - pkg.latestPublished) / DAY_MS)
    : null;

  if (daysSincePublish !== null) {
    if (daysSincePublish > 730) {
      scores.maintenance = 10;
      warnings.push(`Last published ${fmtDays(daysSincePublish)} — likely abandoned`);
    } else if (daysSincePublish > 365) {
      scores.maintenance = 35;
      warnings.push(`Last published ${fmtDays(daysSincePublish)} — may be unmaintained`);
    } else if (daysSincePublish > 180) {
      scores.maintenance = 55;
      warnings.push(`Last published ${fmtDays(daysSincePublish)}`);
    } else if (daysSincePublish > 90) {
      scores.maintenance = 75;
    } else {
      scores.maintenance = 95;
      positives.push('Recently published');
    }
  } else {
    scores.maintenance = 50;
  }

  if (pkg.versionsLastYear >= 5) {
    scores.maintenance = Math.min(100, scores.maintenance + 10);
    positives.push(`${pkg.versionsLastYear} releases in the last year`);
  }

  // deps
  const depCount = pkg.dependencyCount;
  if (depCount === 0) {
    scores.dependencies = 100;
    positives.push('Zero dependencies');
  } else if (depCount <= 3) {
    scores.dependencies = 85;
    positives.push('Minimal dependencies');
  } else if (depCount <= 10) {
    scores.dependencies = 65;
  } else if (depCount <= 20) {
    scores.dependencies = 40;
    warnings.push(`${depCount} direct dependencies — heavy dependency tree`);
  } else {
    scores.dependencies = 20;
    warnings.push(`${depCount} direct dependencies — very heavy`);
  }

  // security
  if (!vulns.length) {
    scores.security = 100;
    positives.push('No known vulnerabilities');
  } else {
    const crit = vulns.filter(v => v.severity === 'CRITICAL').length;
    const high = vulns.filter(v => v.severity === 'HIGH').length;
    scores.security = Math.max(0, 100 - crit * 30 - high * 15 - (vulns.length - crit - high) * 5);
    warnings.push(`${vulns.length} known vulnerabilit${vulns.length === 1 ? 'y' : 'ies'} (${crit} critical, ${high} high)`);
  }

  // community
  if (github) {
    if (github.archived) {
      scores.community = 10;
      warnings.push('Repository is ARCHIVED');
    } else {
      let c = 50;
      if (github.stars > 10000) c += 25;
      else if (github.stars > 1000) c += 15;
      else if (github.stars > 100) c += 10;

      const ratio = parseFloat(github.issueCloseRatio);
      if (github.issueCloseRatio !== 'N/A' && ratio > 70) {
        c += 15;
        positives.push(`${github.issueCloseRatio}% issues closed`);
      } else if (github.issueCloseRatio !== 'N/A' && ratio < 30) {
        c -= 15;
        warnings.push(`Only ${github.issueCloseRatio}% issues closed — maintainer may not respond`);
      }

      if (github.lastCommitDate) {
        const daysSince = Math.floor((Date.now() - github.lastCommitDate) / DAY_MS);
        if (daysSince > 365) {
          c -= 20;
          warnings.push(`No commits in ${fmtDays(daysSince)}`);
        }
      }

      scores.community = Math.max(0, Math.min(100, c));
    }
  } else {
    scores.community = 40;
    warnings.push('No GitHub repository linked');
  }

  // bundle
  if (bundle) {
    const kb = bundle.gzip / 1024;
    if (kb < 5) {
      scores.size = 100;
      positives.push('Tiny bundle size');
    } else if (kb < 25) {
      scores.size = 80;
    } else if (kb < 100) {
      scores.size = 60;
      warnings.push(`Bundle adds ${kb.toFixed(1)}KB gzipped`);
    } else if (kb < 500) {
      scores.size = 35;
      warnings.push(`Large bundle: ${kb.toFixed(1)}KB gzipped`);
    } else {
      scores.size = 15;
      warnings.push(`Very large bundle: ${kb.toFixed(1)}KB gzipped`);
    }
  } else {
    scores.size = 50;
  }

  if (pkg.deprecated) {
    warnings.unshift(`DEPRECATED: ${pkg.deprecated}`);
    scores.maintenance = Math.min(scores.maintenance, 10);
  }

  if (pkg.hasInstallScripts) {
    warnings.push('Runs install scripts (preinstall/install/postinstall) — review before installing');
    scores.security = Math.max(0, scores.security - 10);
  }
  if (pkg.hasProvenance) positives.push('Published with provenance attestation');
  if (pkg.hasTypes) positives.push('Ships TypeScript types');

  const weights = { maintenance: 0.3, dependencies: 0.15, security: 0.25, community: 0.15, size: 0.15 };
  const overall = Math.round(
    Object.entries(weights).reduce((acc, [k, w]) => acc + (scores[k] || 50) * w, 0)
  );

  return { overall, scores, warnings, positives };
}

function fmtDays(d) {
  if (d > 730) return `${Math.floor(d / 365)} years ago`;
  if (d > 365) return 'over a year ago';
  if (d > 60) return `${Math.floor(d / 30)} months ago`;
  return `${d} days ago`;
}
