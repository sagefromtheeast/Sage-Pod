import type { RefreshAllResult } from './sync';

/** One line after a pull-to-refresh, so it never just stops spinning. */
export function refreshSummary({ refreshed, newEpisodes, failures }: RefreshAllResult): string {
  const failed = failures.length;
  if (refreshed === 0 && failed === 0) return 'No podcasts to refresh';
  if (refreshed === 0) return failed === 1 ? `Couldn't reach ${failures[0].title}` : `Couldn't reach your podcasts. Check your connection.`;
  const found =
    newEpisodes === 0 ? 'Up to date' : `${newEpisodes} new episode${newEpisodes === 1 ? '' : 's'}`;
  if (failed === 0) return found;
  return `${found} · couldn't reach ${failed === 1 ? failures[0].title : `${failed} podcasts`}`;
}
