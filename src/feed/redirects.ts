/**
 * Redirects followed by hand, so a podcast's password goes only where it was
 * given. The platforms disagree here: Android's HTTP stack drops
 * `Authorization` when a redirect leaves the host, but iOS copies it onto the
 * new request, even to another host or to plain http. Walking the redirects
 * ourselves makes both behave like Android. Pure apart from the fetch it is
 * given, so it is tested.
 */

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 10;

/** The parts of a fetch response this needs; `expo/fetch` and the global one both fit. */
export type RedirectResponse = {
  status: number;
  headers: { get(name: string): string | null };
};

export type RedirectFetch<R extends RedirectResponse> = (
  url: string,
  init: { headers: Record<string, string>; redirect: 'manual'; signal?: AbortSignal; method?: string }
) => Promise<R>;

/**
 * Whether a password sent to `from` may go on to `to`: the same host, and
 * never from https down to plain http, where anyone on the network can read it.
 */
export function authorizationSurvives(from: string, to: string): boolean {
  let a: URL;
  let b: URL;
  try {
    a = new URL(from);
    b = new URL(to);
  } catch {
    return false;
  }
  if (a.hostname.toLowerCase() !== b.hostname.toLowerCase()) return false;
  return !(a.protocol === 'https:' && b.protocol === 'http:');
}

/** Where a redirect points, if it points anywhere a podcast app should go. */
export function redirectTarget(location: string | null, base: string): string | null {
  if (!location) return null;
  try {
    const next = new URL(location, base);
    return next.protocol === 'http:' || next.protocol === 'https:' ? next.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Fetches `url`, following up to ten redirects by hand. `authorization` goes
 * on the first request and on each later one only while every hop so far kept
 * it (same host, no downgrade); once dropped it stays dropped.
 */
export async function fetchFollowingRedirects<R extends RedirectResponse>(
  fetchFn: RedirectFetch<R>,
  url: string,
  options: { headers: Record<string, string>; authorization: string | null; signal?: AbortSignal; method?: string }
): Promise<{ response: R; url: string; authorization: string | null }> {
  let current = url;
  let authorization = options.authorization;
  for (let hop = 0; ; hop++) {
    const headers = authorization ? { ...options.headers, Authorization: authorization } : options.headers;
    const response = await fetchFn(current, { headers, redirect: 'manual', signal: options.signal, method: options.method });
    if (!REDIRECT_STATUSES.has(response.status)) return { response, url: current, authorization };
    const next = redirectTarget(response.headers.get('location'), current);
    if (!next) return { response, url: current, authorization };
    if (hop >= MAX_REDIRECTS) throw new Error('Too many redirects');
    if (authorization && !authorizationSurvives(current, next)) authorization = null;
    current = next;
  }
}
