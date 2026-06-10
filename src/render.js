import chalk from 'chalk';
import Table from 'cli-table3';
import { formatBytes } from './bundlesize.js';

const tblChars = { top: '', 'top-mid': '', 'top-left': '', 'top-right': '', bottom: '', 'bottom-mid': '', 'bottom-left': '', 'bottom-right': '', left: '  ', 'left-mid': '', mid: '', 'mid-mid': '', right: '', 'right-mid': '' };
const tblStyle = { 'padding-left': 1, 'padding-right': 1, head: [], border: ['gray'] };

function colorFor(score) {
  if (score >= 80) return chalk.green;
  if (score >= 60) return chalk.greenBright;
  if (score >= 40) return chalk.yellow;
  if (score >= 20) return chalk.redBright;
  return chalk.red;
}

function bar(score, width = 20) {
  const filled = Math.round((score / 100) * width);
  const color = colorFor(score);
  return color('\u2588'.repeat(filled)) + chalk.gray('\u2591'.repeat(width - filled)) + ` ${score}/100`;
}

function sparkline(daily) {
  if (!daily?.length) return '';
  const blocks = '\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588';
  const max = Math.max(...daily.map(d => d.downloads));
  if (!max) return chalk.gray('no downloads');
  return daily.slice(-14).map(d => {
    const i = Math.min(7, Math.floor((d.downloads / max) * 7));
    return chalk.cyan(blocks[i]);
  }).join('');
}

function fmtNum(n) {
  if (n == null) return 'N/A';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
}

function trunc(s, len) {
  if (!s) return '';
  return s.length > len ? s.slice(0, len - 1) + '\u2026' : s;
}

function makeTable(opts = {}) {
  return new Table({ chars: tblChars, style: tblStyle, ...opts });
}

export function renderReport(pkg, downloads, depTree, github, bundle, vulns, alts, health) {
  const out = [];
  const hr = chalk.gray('\u2500'.repeat(65));

  out.push('');
  out.push(chalk.bold.cyan(`  \u{1F50D} npmlens: ${pkg.name}@${pkg.latest}`));
  out.push(chalk.gray(`  ${pkg.description}`));
  out.push(hr);

  // score overview
  out.push('');
  out.push(chalk.bold('  HEALTH SCORE'));
  out.push(`  ${bar(health.overall, 30)}`);
  out.push('');

  const st = makeTable();
  st.push(
    { 'Maintenance': bar(health.scores.maintenance) },
    { 'Security': bar(health.scores.security) },
    { 'Dependencies': bar(health.scores.dependencies) },
    { 'Community': bar(health.scores.community) },
    { 'Bundle Size': bar(health.scores.size) },
  );
  out.push(st.toString());

  if (health.warnings.length) {
    out.push('');
    out.push(chalk.bold.red('  \u26A0  WARNINGS'));
    health.warnings.forEach(w => out.push(chalk.red(`    \u2022 ${w}`)));
  }

  if (health.positives.length) {
    out.push('');
    out.push(chalk.bold.green('  \u2713  POSITIVES'));
    health.positives.forEach(p => out.push(chalk.green(`    \u2022 ${p}`)));
  }

  out.push('', hr);

  // pkg info
  out.push(chalk.bold('  PACKAGE INFO'));
  const info = makeTable({ colWidths: [18, 45], wordWrap: true });
  info.push(
    { 'License': pkg.license },
    { 'Maintainers': pkg.maintainers.join(', ') || 'Unknown' },
    { 'Created': pkg.created?.toLocaleDateString() || 'Unknown' },
    { 'Last Publish': pkg.latestPublished?.toLocaleDateString() || 'Unknown' },
    { 'Total Versions': String(pkg.totalVersions) },
    { 'Releases/Year': String(pkg.versionsLastYear) },
  );
  if (pkg.deprecated) info.push({ 'DEPRECATED': chalk.red(pkg.deprecated) });
  out.push(info.toString());

  // module info
  out.push('', hr);
  out.push(chalk.bold('  MODULE INFO'));
  const mi = makeTable();
  mi.push(
    { 'Module Format': pkg.moduleType },
    { 'TypeScript': pkg.hasTypes ? chalk.green('Bundled types') : chalk.gray('No bundled types') },
    { 'Node Engines': pkg.engines || 'Any' },
    { 'Install Size': formatBytes(pkg.unpackedSize) },
    { 'Files': pkg.fileCount != null ? String(pkg.fileCount) : 'Unknown' },
    { 'Install Scripts': pkg.hasInstallScripts ? chalk.yellow('Yes ⚠') : chalk.green('None') },
    { 'Provenance': pkg.hasProvenance ? chalk.green('Attested ✓') : chalk.gray('No') },
  );
  out.push(mi.toString());

  // downloads
  out.push('', hr);
  out.push(chalk.bold('  DOWNLOADS'));
  const dl = makeTable();
  dl.push(
    { 'Weekly': fmtNum(downloads['last-week']) },
    { 'Monthly': fmtNum(downloads['last-month']) },
    { 'Yearly': fmtNum(downloads['last-year']) },
  );
  out.push(dl.toString());
  if (downloads.daily) out.push(`  Trend (14d): ${sparkline(downloads.daily)}`);

  // bundle
  if (bundle) {
    out.push('', hr);
    out.push(chalk.bold('  BUNDLE SIZE'));
    const bs = makeTable();
    bs.push(
      { 'Minified': formatBytes(bundle.size) },
      { 'Gzipped': formatBytes(bundle.gzip) },
      { 'Tree-shakeable': bundle.hasJSModule ? chalk.green('Yes') : chalk.yellow('No') },
      { 'Side Effects': bundle.hasSideEffects ? chalk.yellow('Yes') : chalk.green('None') },
    );
    out.push(bs.toString());
  }

  // deps
  out.push('', hr);
  out.push(chalk.bold('  DEPENDENCIES'));
  out.push(`  Direct: ${chalk.bold(String(pkg.dependencyCount))}   |   Transitive: ${chalk.bold(String(depTree.totalTransitive))}`);
  if (pkg.peerDependencies.length) {
    out.push(`  Peer: ${pkg.peerDependencies.join(', ')}`);
  }
  if (depTree.tree.children.length) {
    out.push('', chalk.gray('  Dependency tree (depth 3):'));
    printTree(depTree.tree, out, '  ', true);
  }

  // github
  if (github) {
    out.push('', hr);
    out.push(chalk.bold('  GITHUB'));
    const gh = makeTable();
    gh.push(
      { 'Stars': `${fmtNum(github.stars)} \u2B50` },
      { 'Forks': fmtNum(github.forks) },
      { 'Open Issues': fmtNum(github.openIssues) },
      { 'Issue Close %': `${github.issueCloseRatio}%` },
      { 'Last Commit': github.lastCommitDate?.toLocaleDateString() || 'Unknown' },
      { 'Archived': github.archived ? chalk.red('Yes') : chalk.green('No') },
    );
    out.push(gh.toString());
    if (github.recentReleases.length) {
      out.push(chalk.gray('  Recent releases:'));
      github.recentReleases.forEach(r =>
        out.push(chalk.gray(`    ${r.tag} — ${r.date.toLocaleDateString()}`))
      );
    }
  }

  // security
  out.push('', hr);
  out.push(chalk.bold('  SECURITY'));
  if (!vulns.length) {
    out.push(chalk.green('  \u2713 No known vulnerabilities'));
  } else {
    vulns.forEach(v => {
      const c = v.severity === 'CRITICAL' ? chalk.bgRed.white
        : v.severity === 'HIGH' ? chalk.red
        : v.severity === 'MODERATE' ? chalk.yellow : chalk.gray;
      out.push(`  ${c(`[${v.severity}]`)} ${v.summary}`);
      out.push(chalk.gray(`    ${v.id} — ${v.url}`));
    });
  }

  // alternatives
  if (alts.length) {
    out.push('', hr);
    out.push(chalk.bold('  ALTERNATIVES'));
    const at = makeTable({
      head: ['Package', 'Quality', 'Popularity', 'Maintenance'].map(h => chalk.cyan(h)),
      colWidths: [22, 10, 12, 13],
      wordWrap: true,
    });
    alts.forEach(a => at.push([
      `${chalk.bold(a.name)}\n${chalk.gray(trunc(a.description, 30))}`,
      `${a.score.quality}%`,
      `${a.score.popularity}%`,
      `${a.score.maintenance}%`,
    ]));
    out.push(at.toString());
  }

  // verdict
  out.push('', hr);
  out.push(chalk.bold('  VERDICT'));
  if (health.overall >= 80)
    out.push(chalk.green.bold('  \u2713 This package looks healthy. Safe to install.'));
  else if (health.overall >= 60)
    out.push(chalk.yellow.bold('  \u26A0 This package is decent but has some concerns. Review warnings above.'));
  else if (health.overall >= 40)
    out.push(chalk.redBright.bold('  \u26A0 This package has significant concerns. Consider alternatives.'));
  else
    out.push(chalk.red.bold('  \u2718 This package has serious issues. Strongly consider alternatives.'));

  out.push('', hr, '');
  return out.join('\n');
}

export function renderCompare(results) {
  const out = [];
  const hr = chalk.gray('─'.repeat(65));

  out.push('');
  out.push(chalk.bold.cyan(`  ⚖ npmlens compare: ${results.map(r => r.pkg.name).join(' vs ')}`));
  out.push(hr, '');

  const t = makeTable({
    head: ['', ...results.map(r => chalk.bold.cyan(trunc(r.pkg.name, 18)))],
    colWidths: [18, ...results.map(() => 20)],
    wordWrap: true,
  });

  const ago = d => d ? d.toLocaleDateString() : 'Unknown';
  t.push(
    ['Health Score', ...results.map(r => colorFor(r.health.overall)(`${r.health.overall}/100`))],
    ['Version', ...results.map(r => r.pkg.latest)],
    ['Weekly DLs', ...results.map(r => fmtNum(r.downloads['last-week']))],
    ['Gzipped', ...results.map(r => r.bundle ? formatBytes(r.bundle.gzip) : 'Unknown')],
    ['Install Size', ...results.map(r => formatBytes(r.pkg.unpackedSize))],
    ['Direct Deps', ...results.map(r => String(r.pkg.dependencyCount))],
    ['Vulnerabilities', ...results.map(r => r.vulns.length ? chalk.red(String(r.vulns.length)) : chalk.green('0'))],
    ['Stars', ...results.map(r => r.github ? fmtNum(r.github.stars) : 'N/A')],
    ['Last Publish', ...results.map(r => ago(r.pkg.latestPublished))],
    ['License', ...results.map(r => r.pkg.license)],
    ['TypeScript', ...results.map(r => r.pkg.hasTypes ? chalk.green('Yes') : 'No')],
    ['Module', ...results.map(r => r.pkg.moduleType)],
  );
  out.push(t.toString());

  const best = results.reduce((a, b) => (b.health.overall > a.health.overall ? b : a));
  out.push('', hr);
  out.push(chalk.bold('  VERDICT'));
  out.push(chalk.green.bold(`  ✓ ${best.pkg.name} has the highest health score (${best.health.overall}/100).`));
  out.push('', hr, '');
  return out.join('\n');
}

function printTree(node, out, prefix, isRoot) {
  if (isRoot) out.push(`${prefix}${chalk.bold(node.name)}`);
  node.children.forEach((child, i) => {
    const last = i === node.children.length - 1;
    out.push(`${prefix}${last ? '\u2514\u2500 ' : '\u251C\u2500 '}${child.name}`);
    if (child.children.length)
      printTree(child, out, prefix + (last ? '   ' : '\u2502  '), false);
  });
}
