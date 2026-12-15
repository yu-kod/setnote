import { describe, it, expect } from "vitest";
import { renameTracks } from "./trackRename";

const to = { title: "Correct Song", artist: "Right Artist" };

describe("renameTracks", () => {
  it("rewrites only title and artist of tracks whose trimmed title matches", () => {
    const tracks = [
      {
        id: "t1",
        title: " Wrong Song ",
        artist: "wrong",
        songLink: "https://youtu.be/x",
        customFields: [{ id: "c", label: "BPM", value: "128" }],
        groupId: "g1",
      },
      { id: "t2", title: "Other", artist: "Someone" },
    ];

    const result = renameTracks(tracks, "Wrong Song", to);

    expect(result.changed).toBe(true);
    expect(result.tracks).toEqual([
      {
        id: "t1",
        title: "Correct Song",
        artist: "Right Artist",
        songLink: "https://youtu.be/x",
        customFields: [{ id: "c", label: "BPM", value: "128" }],
        groupId: "g1",
      },
      { id: "t2", title: "Other", artist: "Someone" },
    ]);
  });

  it("does not mutate the input tracks", () => {
    const tracks = [{ id: "t1", title: "Wrong Song", artist: "" }];

    renameTracks(tracks, "Wrong Song", to);

    expect(tracks[0]).toEqual({ id: "t1", title: "Wrong Song", artist: "" });
  });

  it("rewrites every occurrence within one setlist", () => {
    const tracks = [
      { id: "t1", title: "Wrong Song" },
      { id: "t2", title: "Wrong Song" },
    ];

    const result = renameTracks(tracks, "Wrong Song", to);

    expect(result.tracks.map((t) => t.title)).toEqual(["Correct Song", "Correct Song"]);
  });

  it("reports no change when nothing matches", () => {
    const tracks = [{ id: "t1", title: "Other", artist: "x" }];

    const result = renameTracks(tracks, "Wrong Song", to);

    expect(result.changed).toBe(false);
    expect(result.tracks).toEqual(tracks);
  });

  it("reports no change when matching tracks already have the target values", () => {
    const tracks = [{ id: "t1", title: "Correct Song", artist: "Right Artist" }];

    const result = renameTracks(tracks, "Correct Song", to);

    expect(result.changed).toBe(false);
  });

  it("treats missing tracks or titles as no match", () => {
    expect(renameTracks(undefined, "Wrong Song", to)).toEqual({ tracks: [], changed: false });
    expect(renameTracks([{ id: "t1" }], "Wrong Song", to).changed).toBe(false);
  });
});
