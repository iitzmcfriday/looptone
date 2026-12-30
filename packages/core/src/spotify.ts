// A Spotify playlist, as the CSV file Exportify makes of it (github.com/watsonbox/exportify), and
// which YouTube song stands for each of its songs.
import { coreTitle, lengthMatches, normalize, versionWords } from "./ladder";
import type { Track } from "./types";

export type SpotifySong = {
  title: string;
  artists: string[];
  /** 0 when the file does not say. */
  durationMs: number;
  /** When it was added to the playlist. Absent when the file does not say. */
  addedAt?: number;
};

/** `sure` is false when the person should look: another length, version or artist. */
export type SpotifyMatch = { track: Track; sure: boolean };

/** The rows of a CSV file: quoted fields may hold commas, line ends and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f !== "")) rows.push(row);
    row = [];
    field = "";
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i] as string;
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") field += c;
  }
  endRow();
  return rows;
}

/** Exportify joins artists with commas, and writes a comma inside a name as "\,". */
const artistList = (field: string) =>
  field
    .split(/(?<!\\)[,;]/)
    .map((name) => name.replaceAll("\\,", ",").trim())
    .filter(Boolean);

/**
 * The songs of an Exportify file with English column names. Null when it is not one. Rows without
 * a title or an artist are counted in `unreadable`.
 */
export function parseSpotifyCsv(text: string): { songs: SpotifySong[]; unreadable: number } | null {
  const [header, ...rows] = parseCsv(text);
  if (!header) return null;
  const names = header.map((h) => h.trim().toLowerCase());
  const column = (...wanted: string[]) => names.findIndex((n) => wanted.includes(n));
  const title = column("track name");
  const artist = column("artist name(s)", "artist name");
  if (title < 0 || artist < 0) return null;
  const duration = column("track duration (ms)", "duration (ms)");
  const added = column("added at");

  const songs: SpotifySong[] = [];
  for (const row of rows) {
    const song = {
      title: (row[title] ?? "").trim(),
      artists: artistList(row[artist] ?? ""),
      durationMs: Number(row[duration]) || 0,
    };
    if (!song.title || song.artists.length === 0) continue;
    const addedAt = Date.parse(row[added] ?? "");
    songs.push(addedAt > 0 ? { ...song, addedAt } : song);
  }
  return { songs, unreadable: rows.length - songs.length };
}

export const spotifyQuery = (song: SpotifySong): string =>
  `${song.artists[0]} ${coreTitle(song.title) || song.title}`;

const titleKey = (title: string) => normalize(coreTitle(title)) || normalize(title);
const letters = (name: string) => normalize(name).replaceAll(" ", "");

const sameArtist = (song: SpotifySong, track: Track) => {
  const wanted = new Set(song.artists.map(letters));
  return track.artists.some((a) => wanted.has(letters(a.name)));
};

/**
 * The search result that is this song, or null when none is. It needs the same title, and then the
 * same artist or the same length. Of those, the closest wins: version, then artist, then length.
 */
export function pickSpotifyMatch(song: SpotifySong, found: readonly Track[]): SpotifyMatch | null {
  const title = titleKey(song.title);
  const version = versionWords(song.title).join();
  let best: { track: Track; score: number } | null = null;
  for (const track of found) {
    if (titleKey(track.title) !== title) continue;
    const artist = sameArtist(song, track);
    const length = lengthMatches(song.durationMs, track.durationMs);
    if (!artist && !length) continue;
    const score =
      (versionWords(track.title).join() === version ? 4 : 0) + (artist ? 2 : 0) + (length ? 1 : 0);
    if (!best || score > best.score) best = { track, score };
  }
  if (!best) return null;
  return { track: best.track, sure: best.score === 7 || (best.score === 6 && !song.durationMs) };
}
