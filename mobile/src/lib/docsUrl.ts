import { Linking } from 'react-native';
import { getApiBaseUrl } from './api';
import { notifyError } from './notify';

export const PUBLIC_DOCS_ORIGIN = 'https://fynd.money';

const LOCAL_HOST_RE = /^(localhost|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]+\.local)$/i;

/**
 * Resolve the documentation page URL for a guide section.
 * Uses the user's self-hosted server origin when pointing at a real host,
 * and falls back to https://fynd.money for local dev or Local Mode.
 */
export function resolveDocsUrl(guideId?: string, apiBaseUrl?: string | null): string {
  let origin = PUBLIC_DOCS_ORIGIN;
  if (apiBaseUrl && /^https?:\/\//i.test(apiBaseUrl)) {
    try {
      const parsed = new URL(apiBaseUrl);
      if (!LOCAL_HOST_RE.test(parsed.hostname.toLowerCase())) {
        origin = parsed.origin;
      }
    } catch {
      origin = PUBLIC_DOCS_ORIGIN;
    }
  }
  const path = guideId ? `/guide#${encodeURIComponent(guideId)}` : '/guide';
  return `${origin}${path}`;
}

/** Open the relevant section of the Fynd.Money user guide in the browser. */
export async function openDocsGuide(guideId?: string): Promise<void> {
  let apiBaseUrl: string | null = null;
  try {
    apiBaseUrl = await getApiBaseUrl();
  } catch {
    apiBaseUrl = null;
  }
  const url = resolveDocsUrl(guideId, apiBaseUrl);
  try {
    await Linking.openURL(url);
  } catch {
    notifyError(`Could not open the guide. Visit ${url} in your browser.`);
  }
}
