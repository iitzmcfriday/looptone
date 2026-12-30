import {
  pickSpotifyMatch,
  type SpotifyMatch,
  type SpotifySong,
  spotifyQuery,
  type Track,
} from "@looptone/core";

/** Searches at once: enough to be quick, few enough that YouTube keeps answering. */
const AT_ONCE = 4;

/** A match, null when YouTube has no such song, or "failed" when the search did not get through. */
export type Result = SpotifyMatch | null | "failed";

/**
 * Search for every song whose result is missing or failed, and return a result for each song, in
 * order. `onDone` hears how many are answered. Once `stopped` says so, no more searches start.
 */
export async function matchSpotify(
  songs: readonly SpotifySong[],
  before: readonly Result[],
  search: (query: string) => Promise<readonly Track[]>,
  onDone: (done: number) => void,
  stopped: () => boolean,
): Promise<Result[]> {
  const results: Result[] = songs.map((_, i) => (before[i] === undefined ? "failed" : before[i]));
  const todo = songs.flatMap((song, i) => (results[i] === "failed" ? [{ song, i }] : []));
  let done = songs.length - todo.length;
  const worker = async () => {
    for (let next = todo.shift(); next && !stopped(); next = todo.shift()) {
      try {
        const found = await search(spotifyQuery(next.song));
        results[next.i] = pickSpotifyMatch(next.song, found);
      } catch {
        results[next.i] = "failed";
      }
      onDone(++done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}
