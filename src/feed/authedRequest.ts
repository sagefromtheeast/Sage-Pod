import { fetch as expoFetch } from 'expo/fetch';

import { basicAuthHeader, type FeedCredentials } from './auth';
import { fetchFollowingRedirects } from './redirects';

/**
 * A password-protected podcast's media URL, resolved through its redirects
 * before the player or a download is handed it, with the password kept only
 * if every hop allowed it (see `redirects.ts`). The player and the iOS
 * download task follow redirects themselves and, on iOS, would carry the
 * password to wherever they lead. Without credentials nothing is fetched.
 */
export async function resolveAuthenticated(
  url: string,
  credentials: FeedCredentials | null,
  userAgent: string
): Promise<{ url: string; authorization: string | null }> {
  if (!credentials) return { url, authorization: null };
  const authorization = basicAuthHeader(credentials);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    // One byte is enough to see where the file really is.
    const result = await fetchFollowingRedirects(expoFetch, url, {
      headers: { 'User-Agent': userAgent, Range: 'bytes=0-0' },
      authorization,
      signal: controller.signal,
    });
    controller.abort();
    return { url: result.url, authorization: result.authorization };
  } catch {
    // Offline or unreachable: playback will fail the same way, so keep today's
    // request rather than block it on the probe.
    return { url, authorization };
  } finally {
    clearTimeout(timeout);
  }
}
