import { describe, expect, it } from "vitest";
import { parseCsv, parseSpotifyCsv, pickSpotifyMatch, spotifyQuery } from "./spotify";
import type { Track } from "./types";

const found = (id: string, title: string, artist: string, durationMs = 200_000): Track => ({
  id: id as Track["id"],
  title,
  artists: [{ id: "", name: artist }],
  durationMs,
  artworkUrl: "",
  kind: "official-audio",
});
const song = { title: "Mock Song", artists: ["Mock Artist"], durationMs: 200_000 };

describe("parseSpotifyCsv", () => {
  it("reads quoted fields, doubled quotes and line ends", () => {
    expect(parseCsv('\uFEFFa,"b,""c""\nd"\r\n\r\ne,\n')).toEqual([
      ["a", 'b,"c"\nd'],
      ["e", ""],
    ]);
  });

  it("reads an Exportify file and counts rows it can't use", () => {
    const csv = [
      '"Track Name","Artist Name(s)","Track Duration (ms)","Added At"',
      '"Mock Song","Mock Artist, Mock\\, The Band","200000","2020-01-02T03:04:05Z"',
      '"","Mock Artist","1",""',
    ].join("\n");
    expect(parseSpotifyCsv(csv)).toEqual({
      songs: [
        {
          title: "Mock Song",
          artists: ["Mock Artist", "Mock, The Band"],
          durationMs: 200_000,
          addedAt: Date.parse("2020-01-02T03:04:05Z"),
        },
      ],
      unreadable: 1,
    });
  });

  it("refuses another file", () => {
    expect(parseSpotifyCsv("name,phone\nMock,1")).toBeNull();
    expect(parseSpotifyCsv("")).toBeNull();
  });
});

describe("pickSpotifyMatch", () => {
  it("is sure of the same title, artist and length", () => {
    const right = found("b", "Mock Song (2011 Remaster)", "MockArtist", 201_000);
    const picked = pickSpotifyMatch(song, [found("a", "Mock Song (Live)", "Mock Artist"), right]);
    expect(picked).toEqual({ track: right, sure: true });
  });

  it("asks about another length, version or artist", () => {
    for (const other of [
      found("a", "Mock Song", "Mock Artist", 260_000),
      found("a", "Mock Song (Remix)", "Mock Artist"),
      found("a", "Mock Song", "Another Artist"),
    ])
      expect(pickSpotifyMatch(song, [other])).toEqual({ track: other, sure: false });
  });

  it("finds nothing under another title, or with neither artist nor length", () => {
    expect(pickSpotifyMatch(song, [found("a", "Mock Song Two", "Mock Artist")])).toBeNull();
    expect(pickSpotifyMatch(song, [found("a", "Mock Song", "Another", 1000)])).toBeNull();
  });

  it("searches for the first artist and the title without its ending", () => {
    expect(spotifyQuery({ ...song, title: "Mock Song - Remastered" })).toBe(
      "Mock Artist Mock Song",
    );
  });
});
