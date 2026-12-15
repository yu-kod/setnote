import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSend = vi.fn();
vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
  GetCommand: class {
    kind = "Get";
    constructor(public input: unknown) {}
  },
  PutCommand: class {
    kind = "Put";
    constructor(public input: unknown) {}
  },
  UpdateCommand: class {
    kind = "Update";
    constructor(public input: unknown) {}
  },
  DeleteCommand: class {
    kind = "Delete";
    constructor(public input: unknown) {}
  },
  QueryCommand: class {
    kind = "Query";
    constructor(public input: unknown) {}
  },
}));

const mockVerify = vi.fn();
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: { create: () => ({ verify: mockVerify }) },
}));

vi.mock("@aws-sdk/client-cognito-identity-provider", () => ({
  CognitoIdentityProviderClient: class {
    send = vi.fn();
  },
  SignUpCommand: class {},
  ConfirmSignUpCommand: class {},
  InitiateAuthCommand: class {},
}));

type SentCommand = { kind: string; input: Record<string, unknown> };

function sent(kind: string): SentCommand[] {
  return mockSend.mock.calls.map((c) => c[0] as SentCommand).filter((c) => c.kind === kind);
}

function buildSetlist(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    userId: "user1",
    name: "Set 1",
    status: "draft",
    updatedAt: "2026-12-01T00:00:00.000Z",
    likeCounts: { t1: 3 },
    tracks: [
      {
        id: "t1",
        title: "Wrong Song",
        artist: "wrong",
        songLink: "https://youtu.be/x",
        groupId: null,
      },
      { id: "t2", title: "Other", artist: "Someone", songLink: "", groupId: null },
    ],
    ...overrides,
  };
}

const validBody = { fromTitle: "Wrong Song", toTitle: "Correct Song", toArtist: "Right Artist" };

function post(path: string, body: unknown) {
  return import("../app").then(({ app }) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer valid-token" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.resetModules();
  mockSend.mockReset();
  mockVerify.mockReset();
  mockVerify.mockResolvedValue({ sub: "user1" });
});

describe("POST /api/analytics/track-rename/preview", () => {
  const path = "/api/analytics/track-rename/preview";

  it("returns 401 without a valid token", async () => {
    mockVerify.mockRejectedValue(new Error("bad token"));

    const res = await post(path, validBody);

    expect(res.status).toBe(401);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it.each([
    ["missing fromTitle", { toTitle: "a", toArtist: "" }],
    ["blank toTitle", { fromTitle: "a", toTitle: "   ", toArtist: "" }],
    ["non-string artist", { fromTitle: "a", toTitle: "b", toArtist: 1 }],
    ["too long title", { fromTitle: "a", toTitle: "x".repeat(201), toArtist: "" }],
  ])("returns 400 for %s without touching the DB", async (_label, body) => {
    const res = await post(path, body);

    expect(res.status).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("lists only the user's setlists that would change, across all query pages", async () => {
    mockSend
      .mockResolvedValueOnce({
        Items: [buildSetlist(), buildSetlist({ id: "s2", tracks: [{ id: "x", title: "Other" }] })],
        LastEvaluatedKey: { id: "s2" },
      })
      .mockResolvedValueOnce({
        Items: [buildSetlist({ id: "s3", name: "Live", status: "published" })],
      });

    const res = await post(path, validBody);

    expect(res.status).toBe(200);
    expect((await res.json()) as Record<string, unknown>).toEqual({
      setlists: [
        { id: "s1", name: "Set 1", status: "draft" },
        { id: "s3", name: "Live", status: "published" },
      ],
    });
    const queries = sent("Query");
    expect(queries).toHaveLength(2);
    expect(queries[0]!.input).toMatchObject({
      IndexName: "gsi-userId",
      ExpressionAttributeValues: { ":uid": "user1" },
    });
    expect(queries[1]!.input).toMatchObject({ ExclusiveStartKey: { id: "s2" } });
  });

  it("never writes to the DB", async () => {
    mockSend.mockResolvedValueOnce({ Items: [buildSetlist()] });

    await post(path, validBody);

    expect(sent("Update")).toHaveLength(0);
    expect(sent("Put")).toHaveLength(0);
  });

  it("returns an empty list when the user has no setlists", async () => {
    mockSend.mockResolvedValueOnce({});

    const res = await post(path, validBody);

    expect(await res.json()).toEqual({ setlists: [] });
  });

  it("trims input before matching", async () => {
    mockSend.mockResolvedValueOnce({ Items: [buildSetlist()] });

    const res = await post(path, { ...validBody, fromTitle: "  Wrong Song " });

    expect(((await res.json()) as Record<string, unknown>).setlists).toHaveLength(1);
  });
});

describe("POST /api/analytics/track-rename", () => {
  const path = "/api/analytics/track-rename";

  // Query → (Get → Update)* の順に応答を積む。
  function arrange(querySetlists: unknown[], freshById: Record<string, unknown | undefined> = {}) {
    mockSend.mockImplementation(async (cmd: SentCommand) => {
      if (cmd.kind === "Query") return { Items: querySetlists };
      if (cmd.kind === "Get") {
        const id = (cmd.input.Key as { id: string }).id;
        const item =
          id in freshById
            ? freshById[id]
            : (querySetlists as { id: string }[]).find((s) => s.id === id);
        return { Item: item };
      }
      return {};
    });
  }

  it("returns 401 without a valid token", async () => {
    mockVerify.mockRejectedValue(new Error("bad token"));

    const res = await post(path, validBody);

    expect(res.status).toBe(401);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid body without touching the DB", async () => {
    const res = await post(path, { fromTitle: "", toTitle: "b", toArtist: "" });

    expect(res.status).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("returns 400 for a non-JSON body", async () => {
    const { app } = await import("../app");
    const res = await app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer valid-token" },
      body: "{not json",
    });

    expect(res.status).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rewrites only title/artist of matching tracks and keeps every other field", async () => {
    arrange([buildSetlist()]);

    const res = await post(path, validBody);

    expect(res.status).toBe(200);
    expect((await res.json()) as Record<string, unknown>).toEqual({
      updated: [{ id: "s1", name: "Set 1", status: "draft" }],
      conflicts: [],
    });
    const [update] = sent("Update");
    expect(update!.input).toMatchObject({
      Key: { id: "s1" },
      UpdateExpression: "SET tracks = :tracks, updatedAt = :now",
    });
    // likeCounts・name・status などは UpdateExpression に含めない＝触らない。
    expect(update!.input.UpdateExpression).not.toMatch(/likeCounts|status|name/);
    expect((update!.input.ExpressionAttributeValues as Record<string, unknown>)[":tracks"]).toEqual(
      [
        {
          id: "t1",
          title: "Correct Song",
          artist: "Right Artist",
          songLink: "https://youtu.be/x",
          groupId: null,
        },
        { id: "t2", title: "Other", artist: "Someone", songLink: "", groupId: null },
      ]
    );
  });

  it("re-reads each setlist with a consistent read before writing", async () => {
    arrange([buildSetlist()]);

    await post(path, validBody);

    const [get] = sent("Get");
    expect(get!.input).toMatchObject({ Key: { id: "s1" }, ConsistentRead: true });
  });

  it("guards each write with owner and updatedAt conditions (optimistic lock)", async () => {
    arrange([buildSetlist()]);

    await post(path, validBody);

    const [update] = sent("Update");
    expect(update!.input.ConditionExpression).toBe("userId = :uid AND updatedAt = :prev");
    expect(update!.input.ExpressionAttributeValues).toMatchObject({
      ":uid": "user1",
      ":prev": "2026-12-01T00:00:00.000Z",
    });
  });

  it("uses attribute_not_exists for legacy setlists without updatedAt", async () => {
    arrange([buildSetlist({ updatedAt: undefined })]);

    await post(path, validBody);

    const [update] = sent("Update");
    expect(update!.input.ConditionExpression).toBe(
      "userId = :uid AND attribute_not_exists(updatedAt)"
    );
    expect(update!.input.ExpressionAttributeValues).not.toHaveProperty(":prev");
  });

  it("does not touch setlists without the track", async () => {
    arrange([buildSetlist({ id: "s2", tracks: [{ id: "x", title: "Other" }] })]);

    const res = await post(path, validBody);

    expect(((await res.json()) as Record<string, unknown>).updated).toEqual([]);
    expect(sent("Get")).toHaveLength(0);
    expect(sent("Update")).toHaveLength(0);
  });

  it("skips a setlist that is owned by someone else on re-read", async () => {
    arrange([buildSetlist()], { s1: buildSetlist({ userId: "intruder" }) });

    const res = await post(path, validBody);

    expect(((await res.json()) as Record<string, unknown>).updated).toEqual([]);
    expect(sent("Update")).toHaveLength(0);
  });

  it("skips a setlist that was deleted or already fixed since the query", async () => {
    arrange([buildSetlist(), buildSetlist({ id: "s2" })], {
      s1: undefined,
      s2: buildSetlist({ id: "s2", tracks: [{ id: "t1", title: "Other" }] }),
    });

    const res = await post(path, validBody);

    expect(((await res.json()) as Record<string, unknown>).updated).toEqual([]);
    expect(sent("Update")).toHaveLength(0);
  });

  it("writes tracks computed from the fresh copy, not the stale query result", async () => {
    const fresh = buildSetlist({
      updatedAt: "2026-12-02T00:00:00.000Z",
      tracks: [
        { id: "t9", title: "New Track", artist: "a" },
        { id: "t1", title: "Wrong Song", artist: "wrong" },
      ],
    });
    arrange([buildSetlist()], { s1: fresh });

    await post(path, validBody);

    const [update] = sent("Update");
    const values = update!.input.ExpressionAttributeValues as Record<string, unknown>;
    expect(values[":prev"]).toBe("2026-12-02T00:00:00.000Z");
    expect(values[":tracks"]).toEqual([
      { id: "t9", title: "New Track", artist: "a" },
      { id: "t1", title: "Correct Song", artist: "Right Artist" },
    ]);
  });

  it("reports conflicted setlists and keeps updating the rest", async () => {
    arrange([buildSetlist(), buildSetlist({ id: "s2", name: "Set 2" })]);
    const base = mockSend.getMockImplementation()!;
    mockSend.mockImplementation(async (cmd: SentCommand) => {
      if (cmd.kind === "Update" && (cmd.input.Key as { id: string }).id === "s1") {
        throw Object.assign(new Error("changed"), { name: "ConditionalCheckFailedException" });
      }
      return base(cmd);
    });

    const res = await post(path, validBody);

    expect(res.status).toBe(200);
    expect((await res.json()) as Record<string, unknown>).toEqual({
      updated: [{ id: "s2", name: "Set 2", status: "draft" }],
      conflicts: [{ id: "s1", name: "Set 1", status: "draft" }],
    });
  });

  it("fails loudly on unexpected DB errors", async () => {
    arrange([buildSetlist()]);
    const base = mockSend.getMockImplementation()!;
    mockSend.mockImplementation(async (cmd: SentCommand) => {
      if (cmd.kind === "Update") throw new Error("throttled");
      return base(cmd);
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await post(path, validBody);

    expect(res.status).toBe(500);
  });
});
