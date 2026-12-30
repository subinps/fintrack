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
function resolveWebOrigin(apiBaseUrl?: string | null): string {
  if (apiBaseUrl && /^https?:\/\//i.test(apiBaseUrl)) {
    try {
      const parsed = new URL(apiBaseUrl);
      if (!LOCAL_HOST_RE.test(parsed.hostname.toLowerCase())) {
        return parsed.origin;
      }
    } catch {
      return PUBLIC_DOCS_ORIGIN;
    }
  }
  return PUBLIC_DOCS_ORIGIN;
}

export function resolveDocsUrl(guideId?: string, apiBaseUrl?: string | null): string {
  const origin = resolveWebOrigin(apiBaseUrl);
  const path = guideId ? `/guide#${encodeURIComponent(guideId)}` : '/guide';
  return `${origin}${path}`;
}

export function resolveLegalUrl(page: 'terms' | 'privacy', apiBaseUrl?: string | null): string {
  const origin = resolveWebOrigin(apiBaseUrl);
  return `${origin}/${page}`;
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

/** Open Terms of Use or Privacy Policy in the browser. */
export async function openLegalPage(page: 'terms' | 'privacy'): Promise<void> {
  let apiBaseUrl: string | null = null;
  try {
    apiBaseUrl = await getApiBaseUrl();
  } catch {
    apiBaseUrl = null;
  }
  const url = resolveLegalUrl(page, apiBaseUrl);
  try {
    await Linking.openURL(url);
  } catch {
    notifyError(`Could not open ${page === 'terms' ? 'Terms of Use' : 'Privacy Policy'}. Visit ${url} in your browser.`);
  }
}
