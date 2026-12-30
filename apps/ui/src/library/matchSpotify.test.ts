import type { Track } from "@looptone/core";
import { describe, expect, it } from "vitest";
import { matchSpotify } from "./matchSpotify";

const songs = [1, 2, 3].map((n) => ({
  title: `Mock Song ${n}`,
  artists: ["Mock Artist"],
  durationMs: 0,
}));

describe("matchSpotify", () => {
  it("keeps the order, and searches again only for what failed", async () => {
    const asked: string[] = [];
    let down = true;
    const search = async (query: string): Promise<Track[]> => {
      asked.push(query);
      if (down && query.endsWith("2")) throw new Error("offline");
      return [];
    };
    const first = await matchSpotify(
      songs,
      [],
      search,
      () => {},
      () => false,
    );
    expect(first).toEqual([null, "failed", null]);

    down = false;
    asked.length = 0;
    const done: number[] = [];
    const again = await matchSpotify(
      songs,
      first,
      search,
      (n) => done.push(n),
      () => false,
    );
    expect(again).toEqual([null, null, null]);
    expect(asked).toEqual(["Mock Artist Mock Song 2"]);
    expect(done).toEqual([3]);
  });

  it("starts no search once stopped", async () => {
    const search = async (): Promise<Track[]> => {
      throw new Error("must not be asked");
    };
    const results = await matchSpotify(
      songs,
      [],
      search,
      () => {},
      () => true,
    );
    expect(results).toEqual(["failed", "failed", "failed"]);
  });
});
