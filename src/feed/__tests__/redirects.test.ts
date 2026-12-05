import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { authorizationSurvives, fetchFollowingRedirects, redirectTarget, type RedirectResponse } from '../redirects';

type Call = { url: string; authorization: string | undefined };

/** A fake server: each URL answers with a status and an optional Location. */
function server(routes: Record<string, [number, string?]>) {
  const calls: Call[] = [];
  const fetchFn = async (url: string, init: { headers: Record<string, string> }): Promise<RedirectResponse> => {
    calls.push({ url, authorization: init.headers.Authorization });
    const [status, location] = routes[url] ?? [404];
    return { status, headers: { get: (name: string) => (name.toLowerCase() === 'location' ? (location ?? null) : null) } };
  };
  return { calls, fetchFn };
}

describe('authorizationSurvives', () => {
  it('keeps it on the same host', () => {
    assert.equal(authorizationSurvives('https://a.test/feed', 'https://a.test/new-feed'), true);
    assert.equal(authorizationSurvives('http://a.test/feed', 'https://a.test/feed'), true);
  });
  it('drops it for another host or a downgrade to plain http', () => {
    assert.equal(authorizationSurvives('https://a.test/feed', 'https://cdn.test/feed'), false);
    assert.equal(authorizationSurvives('https://a.test/feed', 'http://a.test/feed'), false);
  });
});

describe('redirectTarget', () => {
  it('resolves relative locations and refuses other schemes', () => {
    assert.equal(redirectTarget('/b', 'https://a.test/a'), 'https://a.test/b');
    assert.equal(redirectTarget('javascript:alert(1)', 'https://a.test/a'), null);
    assert.equal(redirectTarget(null, 'https://a.test/a'), null);
  });
});

describe('fetchFollowingRedirects', () => {
  it('sends the password along a same-host redirect', async () => {
    const { calls, fetchFn } = server({ 'https://a.test/1': [301, '/2'], 'https://a.test/2': [200] });
    const result = await fetchFollowingRedirects(fetchFn, 'https://a.test/1', { headers: {}, authorization: 'Basic x' });
    assert.equal(result.url, 'https://a.test/2');
    assert.equal(result.authorization, 'Basic x');
    assert.deepEqual(calls.map((c) => c.authorization), ['Basic x', 'Basic x']);
  });

  it('never sends it to another host or over plain http, even if a later hop comes back', async () => {
    const { calls, fetchFn } = server({
      'https://a.test/1': [302, 'http://a.test/2'],
      'http://a.test/2': [302, 'https://cdn.test/3'],
      'https://cdn.test/3': [302, 'https://a.test/4'],
      'https://a.test/4': [200],
    });
    const result = await fetchFollowingRedirects(fetchFn, 'https://a.test/1', { headers: {}, authorization: 'Basic x' });
    assert.equal(result.url, 'https://a.test/4');
    assert.equal(result.authorization, null);
    assert.deepEqual(calls.map((c) => c.authorization), ['Basic x', undefined, undefined, undefined]);
  });

  it('gives up on a redirect loop', async () => {
    const { fetchFn } = server({ 'https://a.test/1': [302, '/1'] });
    await assert.rejects(fetchFollowingRedirects(fetchFn, 'https://a.test/1', { headers: {}, authorization: null }), /Too many/);
  });

  it('returns a redirect it can not follow as the answer', async () => {
    const { fetchFn } = server({ 'https://a.test/1': [302, 'ftp://a.test/x'] });
    const result = await fetchFollowingRedirects(fetchFn, 'https://a.test/1', { headers: {}, authorization: null });
    assert.equal(result.response.status, 302);
  });
});
