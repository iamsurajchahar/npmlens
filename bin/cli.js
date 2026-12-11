#!/usr/bin/env node

import { program } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import { fetchPackageMetadata, extractPackageInfo, extractGitHubInfo, fetchDownloadStats, fetchFullDependencyTree, parsePackageSpec } from '../src/registry.js';
import { fetchGitHubData } from '../src/github.js';
import { fetchBundleSize } from '../src/bundlesize.js';
import { checkVulnerabilities } from '../src/security.js';
import { findAlternatives } from '../src/alternatives.js';
import { calculateHealthScore } from '../src/scoring.js';
import { renderReport, renderCompare } from '../src/render.js';
import { diffDependencies, renderDependencyDiff } from '../src/dependency-diff.js';

async function analyzePackage(spec, { tree = false, depth = 3, alternatives = false } = {}) {
  const { name, range } = parsePackageSpec(spec);
  const meta = await fetchPackageMetadata(name);
  const pkg = extractPackageInfo(meta, range);
  const ghInfo = extractGitHubInfo(pkg.repository);

  const [downloads, depTree, github, bundle, vulns, alts] = await Promise.all([
    fetchDownloadStats(name),
    tree ? fetchFullDependencyTree(name, depth, pkg.latest) : Promise.resolve({ tree: { name, children: [] }, totalTransitive: 0 }),
    ghInfo ? fetchGitHubData(ghInfo.owner, ghInfo.repo) : Promise.resolve(null),
    fetchBundleSize(range ? `${name}@${pkg.latest}` : name),
    checkVulnerabilities(name, pkg.latest),
    alternatives ? findAlternatives(name, pkg.keywords) : Promise.resolve([]),
  ]);

  const health = calculateHealthScore(pkg, github, bundle, vulns);
  return { pkg, downloads, depTree, github, bundle, vulns, alts, health };
}

program
  .name('npmlens')
  .description('Know everything about an npm package before you install it')
  .version('1.1.0');

program
  .command('analyze', { isDefault: true })
  .description('analyze a package (default command)')
  .argument('<package>', 'package to analyze (supports name@version)')
  .option('--no-alternatives', 'skip alternative suggestions')
  .option('--no-tree', 'skip dependency tree')
  .option('--depth <n>', 'dependency tree depth (1-6)', '3')
  .option('--json', 'output JSON')
  .option('--fail-under <score>', 'exit with code 1 if health score is below <score> (for CI)')
  .action(async (packageSpec, opts) => {
    const depth = parseInt(opts.depth, 10);
    if (Number.isNaN(depth) || depth < 1 || depth > 6) {
      console.error(chalk.red('Error: --depth must be a number between 1 and 6.'));
      process.exit(1);
    }

    console.log('');
    const spinner = ora({ text: `Analyzing ${chalk.bold(packageSpec)}...`, color: 'cyan' }).start();

    try {
      const r = await analyzePackage(packageSpec, {
        tree: opts.tree,
        depth,
        alternatives: opts.alternatives,
      });
      spinner.stop();

      if (opts.json) {
        console.log(JSON.stringify({ package: r.pkg, downloads: r.downloads, dependencyTree: r.depTree, github: r.github, bundle: r.bundle, vulnerabilities: r.vulns, alternatives: r.alts, health: r.health }, null, 2));
      } else {
        console.log(renderReport(r.pkg, r.downloads, r.depTree, r.github, r.bundle, r.vulns, r.alts, r.health));
      }

      if (opts.failUnder !== undefined) {
        const threshold = parseFloat(opts.failUnder);
        if (Number.isNaN(threshold)) {
          console.error(chalk.red('Error: --fail-under must be a number.'));
          process.exit(1);
        }
        if (r.health.overall < threshold) {
          console.error(chalk.red(`Health score ${r.health.overall} is below threshold ${threshold}.`));
          process.exit(1);
        }
      }
    } catch (err) {
      spinner.fail(chalk.red(err.message));
      process.exit(1);
    }
  });

program
  .command('compare')
  .description('compare two or more packages side by side')
  .argument('<packages...>', 'packages to compare (2-4)')
  .option('--json', 'output JSON')
  .action(async (packages, opts) => {
    if (packages.length < 2 || packages.length > 4) {
      console.error(chalk.red('Error: compare takes between 2 and 4 packages.'));
      process.exit(1);
    }

    console.log('');
    const spinner = ora({ text: `Comparing ${packages.map(p => chalk.bold(p)).join(', ')}...`, color: 'cyan' }).start();

    try {
      const results = await Promise.all(packages.map(p => analyzePackage(p)));
      spinner.stop();

      if (opts.json) {
        console.log(JSON.stringify(results.map(r => ({ package: r.pkg, downloads: r.downloads, github: r.github, bundle: r.bundle, vulnerabilities: r.vulns, health: r.health })), null, 2));
      } else {
        console.log(renderCompare(results));
      }
    } catch (err) {
      spinner.fail(chalk.red(err.message));
      process.exit(1);
    }
  });

program
  .command('diff')
  .description('show changes to declared dependencies between two releases')
  .argument('<package>', 'npm package name')
  .argument('<from>', 'starting version, range, or dist-tag')
  .argument('<to>', 'target version, range, or dist-tag')
  .option('--json', 'output JSON')
  .action(async (name, from, to, opts) => {
    try {
      const meta = await fetchPackageMetadata(name);
      const diff = diffDependencies(meta, from, to);
      console.log(opts.json ? JSON.stringify(diff, null, 2) : renderDependencyDiff(diff));
    } catch (err) {
      console.error(chalk.red(err.message));
      process.exitCode = 1;
    }
  });

await program.parseAsync();
