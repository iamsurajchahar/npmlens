const SEARCH_URL = 'https://registry.npmjs.org/-/v1/search';

export async function findAlternatives(pkg, keywords) {
  if (!keywords?.length) return [];

  const q = keywords.slice(0, 3).join(' ');

  try {
    const res = await fetch(`${SEARCH_URL}?text=${encodeURIComponent(q)}&size=15&quality=0.6&popularity=0.3&maintenance=0.1`);
    if (!res.ok) return [];

    const { objects = [] } = await res.json();

    return objects
      .filter(o => o.package.name !== pkg)
      .slice(0, 5)
      .map(o => ({
        name: o.package.name,
        description: o.package.description || '',
        version: o.package.version,
        score: {
          quality: (o.score?.detail?.quality * 100 || 0).toFixed(0),
          popularity: (o.score?.detail?.popularity * 100 || 0).toFixed(0),
          maintenance: (o.score?.detail?.maintenance * 100 || 0).toFixed(0),
        },
        links: o.package.links || {},
      }));
  } catch {
    return [];
  }
}
