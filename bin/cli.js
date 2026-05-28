#!/usr/bin/env node

import { program } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import { fetchPackageMetadata, extractPackageInfo, extractGitHubInfo, fetchDownloadStats, fetchFullDependencyTree } from '../src/registry.js';
import { fetchGitHubData } from '../src/github.js';
import { fetchBundleSize } from '../src/bundlesize.js';
import { checkVulnerabilities } from '../src/security.js';
import { findAlternatives } from '../src/alternatives.js';
import { calculateHealthScore } from '../src/scoring.js';
import { renderReport } from '../src/render.js';

program
  .name('npmlens')
  .description('Know everything about an npm package before you install it')
  .version('1.0.3')
  .argument('<package>', 'package name to analyze')
  .option('--no-alternatives', 'skip alternative suggestions')
  .option('--no-tree', 'skip dependency tree')
  .option('--depth <n>', 'dependency tree depth', '3')
  .option('--json', 'output JSON')
  .action(async (packageName, opts) => {
    console.log('');
    const spinner = ora({ text: `Analyzing ${chalk.bold(packageName)}...`, color: 'cyan' }).start();

    try {
      spinner.text = `Fetching metadata for ${chalk.bold(packageName)}...`;
      const meta = await fetchPackageMetadata(packageName);
      const pkg = extractPackageInfo(meta);
      const ghInfo = extractGitHubInfo(pkg.repository);

      spinner.text = 'Gathering data...';
      const [downloads, depTree, github, bundle, vulns, alts] = await Promise.all([
        fetchDownloadStats(packageName),
        opts.tree ? fetchFullDependencyTree(packageName, parseInt(opts.depth)) : Promise.resolve({ tree: { name: packageName, children: [] }, totalTransitive: 0 }),
        ghInfo ? fetchGitHubData(ghInfo.owner, ghInfo.repo) : Promise.resolve(null),
        fetchBundleSize(packageName),
        checkVulnerabilities(packageName, pkg.latest),
        opts.alternatives ? findAlternatives(packageName, pkg.keywords) : Promise.resolve([]),
      ]);

      const health = calculateHealthScore(pkg, github, bundle, vulns);
      spinner.stop();

      if (opts.json) {
        console.log(JSON.stringify({ package: pkg, downloads, dependencyTree: depTree, github, bundle, vulnerabilities: vulns, alternatives: alts, health }, null, 2));
      } else {
        console.log(renderReport(pkg, downloads, depTree, github, bundle, vulns, alts, health));
      }
    } catch (err) {
      spinner.fail(chalk.red(err.message));
      process.exit(1);
    }
  });

program.parse();
