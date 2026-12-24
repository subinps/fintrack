import type { GuideFeature } from './types';

function collect(value: unknown, out: string[]) {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collect(item, out);
  }
}

export function searchText(feature: GuideFeature) {
  const parts: string[] = [];
  collect(feature, parts);
  return parts.join(' ').toLowerCase();
}

export function matchesQuery(feature: GuideFeature, query: string, haystack: string) {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  if (feature.id === 'global-faq' && query.trim().length > 0) return true;
  return tokens.every((token) => haystack.includes(token));
}
