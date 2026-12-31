import { describe, expect, it } from "vitest";
import { normalizeSavedSourcesForPersistence } from "./saved-sources";

describe("normalizeSavedSourcesForPersistence", () => {
  it("normalizes URL sources and preserves supported source metadata", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        {
          id: " src-1 ",
          type: "url",
          content: " https://example.com/sub&token=abc ",
          useProxyProviders: true,
          userinfoUrl: " https://info.example/user&token=abc ",
          userinfoUserAgent: " LocalAgent/1.0 ",
          subscriptionUserInfo: {
            upload: 1024,
            download: -1,
            total: 4096,
            expire: 1893456000,
          },
          tag: " premium ",
          nameTemplate: " {name} ",
          lastParsedContent: " https://old.example/sub&token=old ",
          lastParsedTag: " old-tag ",
          lastParsedNameTemplate: " old-{name} ",
          lastFetchedContent: " proxies: []\nrules: [] ",
          isMain: true,
        },
      ])
    ).toEqual([
      {
        id: "src-1",
        type: "url",
        content: "https://example.com/sub?token=abc",
        useProxyProviders: true,
        userinfoUrl: "https://info.example/user?token=abc",
        userinfoUserAgent: "LocalAgent/1.0",
        subscriptionUserInfo: {
          upload: 1024,
          total: 4096,
          expire: 1893456000,
        },
        tag: "premium",
        nameTemplate: "{name}",
        isMain: true,
        lastParsedContent: "https://old.example/sub?token=old",
        lastParsedTag: "old-tag",
        lastParsedNameTemplate: "old-{name}",
        lastFetchedContent: "proxies: []\nrules: []",
      },
    ]);
  });

  it("retains lastFetchedContent only on the main source and strips it from non-main sources", () => {
    const normalized = normalizeSavedSourcesForPersistence(
      [
        {
          id: "main-src",
          type: "url",
          content: "https://airport.test/main",
          lastFetchedContent: "proxies: [A]\nrules: [MATCH,DIRECT]",
          isMain: true,
        },
        {
          id: "second-src",
          type: "url",
          content: "https://airport.test/second",
          lastFetchedContent: "proxies: [B]\nrules: [MATCH,DIRECT]",
          isMain: false,
        },
      ],
      { mainSourceId: "main-src" }
    );

    expect(normalized).toEqual([
      {
        id: "main-src",
        type: "url",
        content: "https://airport.test/main",
        isMain: true,
        lastFetchedContent: "proxies: [A]\nrules: [MATCH,DIRECT]",
      },
      {
        id: "second-src",
        type: "url",
        content: "https://airport.test/second",
      },
    ]);
  });

  it("cleans up lastFetchedContent from all sources when there is no main source", () => {
    const normalized = normalizeSavedSourcesForPersistence([
      {
        id: "s1",
        type: "url",
        content: "https://airport.test/1",
        lastFetchedContent: "proxies: []\nrules: []",
      },
      {
        id: "s2",
        type: "url",
        content: "https://airport.test/2",
        lastFetchedContent: "proxies: []\nrules: []",
      },
    ]);

    expect(normalized[0].lastFetchedContent).toBeUndefined();
    expect(normalized[1].lastFetchedContent).toBeUndefined();
  });

  it("creates fallback URL sources when no saved sources are valid", () => {
    expect(
      normalizeSavedSourcesForPersistence([{ id: "bad", type: "url", content: "   " }], {
        fallbackUrls: [" https://fallback.example/sub ", "", 42],
      })
    ).toEqual([
      {
        id: "source_1",
        type: "url",
        content: "https://fallback.example/sub",
        lastParsedContent: "https://fallback.example/sub",
      },
    ]);
  });

  it("splits multi-line URL sources while keeping stable preferred ids", () => {
    expect(
      normalizeSavedSourcesForPersistence(
        [
          {
            id: "src-1",
            type: "url",
            content: "https://a.example/sub\n\n https://b.example/sub ",
            userinfoUserAgent: "Agent/1.0",
            tag: "tag-a",
            nameTemplate: "{name}",
          },
        ],
        {
          idFactory: () => "generated-id",
          splitUrlLines: true,
        }
      )
    ).toEqual([
      {
        id: "src-1",
        type: "url",
        content: "https://a.example/sub",
        userinfoUserAgent: "Agent/1.0",
        tag: "tag-a",
        nameTemplate: "{name}",
      },
      {
        id: "src-1-2",
        type: "url",
        content: "https://b.example/sub",
        userinfoUserAgent: "Agent/1.0",
        tag: "tag-a",
        nameTemplate: "{name}",
      },
    ]);
  });

  it("deduplicates repeated preferred ids across valid sources", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        { id: "same", type: "yaml", content: "proxies: []" },
        { id: "same", type: "nodes", content: "[]" },
      ]).map((source) => source.id)
    ).toEqual(["same", "same-2"]);
  });

  it("retains the form marker while preserving the three source storage types", () => {
    const sources = [
      { id: "form", type: "yaml", content: "proxies: []", formNodeSource: true },
      { id: "paste", type: "yaml", content: "proxies: []" },
      { id: "legacy", type: "nodes", content: "ss://node" },
      { id: "remote", type: "url", content: "https://example.com/sub" },
    ];
    expect(normalizeSavedSourcesForPersistence(sources)).toEqual(sources);
  });

  it("drops empty or invalid source subscription userinfo", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        {
          id: "empty",
          type: "yaml",
          content: "proxies: []",
          subscriptionUserInfo: { upload: -1, expire: 1 },
        },
        {
          id: "bad",
          type: "nodes",
          content: "trojan://secret@example.com:443#Node",
          subscriptionUserInfo: "upload=1",
        },
      ])
    ).toEqual([
      {
        id: "empty",
        type: "yaml",
        content: "proxies: []",
      },
      {
        id: "bad",
        type: "nodes",
        content: "trojan://secret@example.com:443#Node",
      },
    ]);
  });

  it("preserves source notes for every source type and drops blank notes", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        { id: "u", type: "url", content: "https://example.com/sub", note: "  主力机场，月底到期  " },
        { id: "y", type: "yaml", content: "proxies: []", note: "自建" },
        { id: "n", type: "nodes", content: "ss://x@example.com:8388#N", note: "   " },
        { id: "bad", type: "url", content: "https://example.com/sub2", note: 42 },
      ])
    ).toEqual([
      { id: "u", type: "url", content: "https://example.com/sub", note: "主力机场，月底到期" },
      { id: "y", type: "yaml", content: "proxies: []", note: "自建" },
      { id: "n", type: "nodes", content: "ss://x@example.com:8388#N" },
      { id: "bad", type: "url", content: "https://example.com/sub2" },
    ]);
  });

  it("preserves enabled=false and drops enabled=true/absent (default enabled)", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        { id: "off", type: "url", content: "https://example.com/sub", enabled: false },
        { id: "on", type: "yaml", content: "proxies: []", enabled: true },
        { id: "legacy", type: "nodes", content: "ss://x@example.com:8388#N" },
        { id: "bad", type: "url", content: "https://example.com/sub2", enabled: "false" },
      ])
    ).toEqual([
      { id: "off", type: "url", content: "https://example.com/sub", enabled: false },
      { id: "on", type: "yaml", content: "proxies: []" },
      { id: "legacy", type: "nodes", content: "ss://x@example.com:8388#N" },
      { id: "bad", type: "url", content: "https://example.com/sub2" },
    ]);
  });
});
