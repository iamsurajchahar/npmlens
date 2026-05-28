const API = 'https://api.github.com';

function headers() {
  const h = { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'npm-xray' };
  if (process.env.GITHUB_TOKEN) h.Authorization = `token ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function ghFetch(url, asArray = false) {
  try {
    const res = await fetch(url, { headers: headers() });
    if (!res.ok) return asArray ? [] : null;
    return res.json();
  } catch {
    return asArray ? [] : null;
  }
}

export async function fetchGitHubData(owner, repo) {
  const base = `${API}/repos/${owner}/${repo}`;

  const [repoData, issues, pulls, commits, releases] = await Promise.all([
    ghFetch(base),
    ghFetch(`${base}/issues?state=open&per_page=1`, true),
    ghFetch(`${base}/pulls?state=open&per_page=1`, true),
    ghFetch(`${base}/commits?per_page=5`),
    ghFetch(`${base}/releases?per_page=5`),
  ]);

  if (!repoData) return null;

  const lastCommitDate = commits?.[0]?.commit?.committer?.date
    ? new Date(commits[0].commit.committer.date)
    : null;

  const openIssues = repoData.open_issues_count || 0;

  const closedRes = await ghFetch(
    `${API}/search/issues?q=repo:${owner}/${repo}+type:issue+is:closed&per_page=1`
  );
  const closed = closedRes?.total_count || 0;

  return {
    stars: repoData.stargazers_count || 0,
    forks: repoData.forks_count || 0,
    watchers: repoData.subscribers_count || 0,
    openIssues,
    closedIssues: closed,
    issueCloseRatio: closed > 0
      ? ((closed / (closed + openIssues)) * 100).toFixed(1)
      : 'N/A',
    hasOpenPRs: (pulls?.length || 0) > 0,
    lastCommitDate,
    lastPushed: repoData.pushed_at ? new Date(repoData.pushed_at) : null,
    archived: repoData.archived || false,
    defaultBranch: repoData.default_branch,
    license: repoData.license?.spdx_id || null,
    recentReleases: (releases || []).slice(0, 3).map(r => ({
      tag: r.tag_name,
      date: new Date(r.published_at),
      name: r.name,
    })),
  };
}
