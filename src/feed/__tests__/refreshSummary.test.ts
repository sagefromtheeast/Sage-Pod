import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { refreshSummary } from '../refreshSummary';

const failure = (title: string) => ({ feedId: 1, title, message: 'Could not reach the feed.' });

describe('refreshSummary', () => {
  it('says what a refresh found', () => {
    assert.equal(refreshSummary({ refreshed: 5, newEpisodes: 0, failures: [] }), 'Up to date');
    assert.equal(refreshSummary({ refreshed: 5, newEpisodes: 1, failures: [] }), '1 new episode');
    assert.equal(refreshSummary({ refreshed: 5, newEpisodes: 3, failures: [] }), '3 new episodes');
  });

  it('names what it could not reach', () => {
    assert.equal(refreshSummary({ refreshed: 4, newEpisodes: 2, failures: [failure('Deep Time')] }), "2 new episodes · couldn't reach Deep Time");
    assert.equal(
      refreshSummary({ refreshed: 3, newEpisodes: 0, failures: [failure('A'), failure('B')] }),
      "Up to date · couldn't reach 2 podcasts"
    );
  });

  it('points at the connection when nothing answered', () => {
    assert.equal(
      refreshSummary({ refreshed: 0, newEpisodes: 0, failures: [failure('A'), failure('B')] }),
      "Couldn't reach your podcasts. Check your connection."
    );
    assert.equal(refreshSummary({ refreshed: 0, newEpisodes: 0, failures: [failure('A')] }), "Couldn't reach A");
    assert.equal(refreshSummary({ refreshed: 0, newEpisodes: 0, failures: [] }), 'No podcasts to refresh');
  });
});
