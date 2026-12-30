import { parseSpotifyCsv, type SpotifySong, type Track } from "@looptone/core";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { postPlaylist, postTracks, putLike, searchSongs } from "../api";
import { artistNames, formatDuration, songCount } from "../format";
import { matchSpotify, type Result } from "../library/matchSpotify";
import { useLibrary } from "../library/useLibrary";
import type { Notify } from "../player/usePlayer";

/** The most songs the server takes in one request. */
const BATCH = 1000;

type Picked = { name: string; songs: SpotifySong[]; unreadable: number };
type Props = { notify: Notify; onClose: () => void };

const spotifyText = (song: SpotifySong) => `${song.title} · ${song.artists.join(", ")}`;

/** A Spotify playlist from an Exportify file: find each song, let the person check, and save. */
export function SpotifyImport({ notify, onClose }: Props) {
  const library = useLibrary();
  const [file, setFile] = useState<Picked | null>(null);
  const [problem, setProblem] = useState("");
  const [name, setName] = useState("");
  const [liked, setLiked] = useState(false);
  const [done, setDone] = useState(0);
  const [results, setResults] = useState<Result[] | null>(null);
  /** Songs the person unticked, by their place in the file. */
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [saving, setSaving] = useState(false);
  /** Goes up when a file is picked or the card closes, which ends the searching before it. */
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const match = async (songs: SpotifySong[], before: readonly Result[]) => {
    const mine = ++run.current;
    const stopped = () => run.current !== mine;
    setResults(null);
    const found = await matchSpotify(
      songs,
      before,
      searchSongs,
      (n) => !stopped() && setDone(n),
      stopped,
    );
    if (!stopped()) setResults(found);
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    const read = parseSpotifyCsv(await picked.text());
    if (!read || read.songs.length === 0) {
      setProblem(
        "This isn't an Exportify playlist file, or it has no songs. In Exportify, set the language to English and export again.",
      );
      return;
    }
    const base = picked.name.replace(/\.csv$/i, "").replaceAll("_", " ");
    setProblem("");
    setName(base);
    setLiked(/^liked( songs)?$/i.test(base));
    setLeft(new Set());
    setDone(0);
    setFile({ name: base, ...read });
    await match(read.songs, []);
  };

  const rows = (file && results ? file.songs : []).map((song, i) => ({
    song,
    i,
    result: results?.[i] ?? null,
  }));
  const check = rows.flatMap((r) =>
    r.result && r.result !== "failed" && !r.result.sure ? [{ ...r, track: r.result.track }] : [],
  );
  const missing = rows.filter((r) => r.result === null);
  const failed = rows.filter((r) => r.result === "failed");
  const chosen: { track: Track; addedAt?: number }[] = [];
  const ids = new Set<string>();
  for (const { song, i, result } of rows) {
    if (!result || result === "failed" || left.has(i) || ids.has(result.track.id)) continue;
    ids.add(result.track.id);
    chosen.push({
      track: result.track,
      ...(song.addedAt === undefined ? {} : { addedAt: song.addedAt }),
    });
  }

  const tick = (i: number) => {
    const next = new Set(left);
    if (!next.delete(i)) next.add(i);
    setLeft(next);
  };

  const save = async () => {
    if (!file) return;
    setSaving(true);
    try {
      if (liked) {
        for (const { track, addedAt } of chosen)
          await putLike(addedAt === undefined ? { track } : { track, likedAt: addedAt });
      } else {
        const tracks = chosen.map((c) => c.track);
        const made = await postPlaylist({
          name: name.trim().slice(0, 200) || "Spotify playlist",
          tracks: tracks.slice(0, BATCH),
        });
        for (let at = BATCH; at < tracks.length; at += BATCH)
          await postTracks(made.id, { tracks: tracks.slice(at, at + BATCH) });
      }
      notify(`Imported ${songCount(chosen.length)}`);
      onClose();
    } catch {
      setSaving(false);
      notify("Couldn't save all of the import. Check your library, then try again.", "error");
    } finally {
      library.reload();
    }
  };

  return (
    <section className="import" aria-label="Import from Spotify">
      <div className="import-card">
        <label className="spotify-pick">
          <span>
            Export a playlist at exportify.net with its language set to English, then pick the CSV
            file here.
          </span>
          <input
            type="file"
            accept=".csv,text/csv,text/comma-separated-values"
            disabled={saving}
            onChange={pick}
          />
        </label>
        {problem && <p role="alert">{problem}</p>}

        {file && !results && (
          <p role="status">
            Finding songs: {done} of {file.songs.length}. Stay on this screen.
          </p>
        )}

        {file && results && (
          <>
            <p role="status">
              {songCount(chosen.length)} ready from {file.songs.length}.
              {file.unreadable > 0 && ` ${file.unreadable} rows in the file had no song.`}
            </p>

            {check.length > 0 && (
              <div>
                <h3>Check these ({check.length})</h3>
                <ul className="spotify-songs">
                  {check.map(({ song, i, track }) => (
                    <li key={i}>
                      <label>
                        <input type="checkbox" checked={!left.has(i)} onChange={() => tick(i)} />
                        <span>
                          {spotifyText(song)}
                          {song.durationMs > 0 && ` (${formatDuration(song.durationMs)})`}
                          <br />
                          <span className="muted">
                            Found: {track.title} · {artistNames(track)} (
                            {formatDuration(track.durationMs)})
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {missing.length > 0 && (
              <div>
                <h3>Not found ({missing.length})</h3>
                <ul className="spotify-songs">
                  {missing.map(({ song, i }) => (
                    <li key={i}>{spotifyText(song)}</li>
                  ))}
                </ul>
              </div>
            )}

            {failed.length > 0 && (
              <p role="alert">
                {songCount(failed.length)} couldn't be searched. Check your internet connection.{" "}
                <button
                  type="button"
                  className="chip-btn"
                  disabled={saving}
                  onClick={() => match(file.songs, results)}
                >
                  Try those again
                </button>
              </p>
            )}

            <label>
              <input type="checkbox" checked={liked} onChange={(e) => setLiked(e.target.checked)} />{" "}
              Add to Liked songs instead of a new playlist
            </label>
            {!liked && (
              <input
                className="import-name"
                type="text"
                aria-label="Playlist name"
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </>
        )}

        <div className="import-actions">
          {file && results && (
            <button
              type="button"
              className="pink-btn"
              disabled={saving || chosen.length === 0}
              onClick={save}
            >
              {saving ? "Importing…" : `Import ${songCount(chosen.length)}`}
            </button>
          )}
          <button
            type="button"
            className="ghost-btn import-cancel"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </section>
  );
}
