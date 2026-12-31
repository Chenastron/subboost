import { describe, expect, it } from "vitest";
import { prepareRefreshCacheResult } from "./refresh-cache-result";
import type { RefreshNodeSnapshotResult } from "./refresh-node-snapshot";
import type { ParsedNode } from "@subboost/core/types/node";

describe("prepareRefreshCacheResult with main source", () => {
  const mainClashYaml = `
mixed-port: 7890
allow-lan: true
secret: "exposed-airport-secret"
external-controller: "0.0.0.0:9090"
dns:
  enable: true
  nameserver:
    - 1.1.1.1
proxy-groups:
  - name: PROXY
    type: select
    proxies:
      - Main Node 1
rules:
  - DOMAIN-SUFFIX,google.com,PROXY
  - MATCH,DIRECT
`;

  it("generates YAML from main source skeleton, strips secret/external-controller, and merges nodes", () => {
    const mainNode: ParsedNode = {
      name: "Main Node 1",
      type: "ss",
      server: "main.test",
      port: 443,
      _originName: "Main Node 1",
      _sourceIds: ["src-main"],
    } as unknown as ParsedNode;

    const secondaryNode: ParsedNode = {
      name: "Secondary Node",
      type: "ss",
      server: "secondary.test",
      port: 443,
      _originName: "Secondary Node",
      _sourceIds: ["src-2"],
    } as unknown as ParsedNode;

    const snapshot: RefreshNodeSnapshotResult = {
      nodes: [mainNode, secondaryNode],
      subscriptionInfo: {},
      savedSources: [
        {
          id: "src-main",
          type: "url",
          content: "https://airport.test/clash.yaml",
          lastParsedContent: "https://airport.test/clash.yaml",
          lastFetchedContent: mainClashYaml,
          isMain: true,
        },
        {
          id: "src-2",
          type: "url",
          content: "https://other.test/sub",
        },
      ],
      attemptedUrlFetch: true,
      usedUrlFetch: true,
      refreshableSourceCount: 2,
      refreshedSourceCount: 2,
      refreshedUrlSourceCount: 2,
      refreshedStaticSourceCount: 0,
      detachedSourceCount: 0,
      failedSourceCount: 0,
      failedSources: [],
    };

    const config = {
      mainSourceId: "src-main",
      customRules: [
        { id: "c1", type: "DOMAIN-KEYWORD", value: "mycustom", target: "PROXY" },
      ],
    };

    const result = prepareRefreshCacheResult({
      config,
      snapshot,
      maxNodesPerSubscription: 100,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.generatedYaml).not.toContain("exposed-airport-secret");
    expect(result.generatedYaml).not.toContain("external-controller");
    expect(result.generatedYaml).toContain("mixed-port: 7890");
    expect(result.generatedYaml).toContain("nameserver:");
    expect(result.generatedYaml).toContain("DOMAIN-KEYWORD,mycustom,PROXY");
    expect(result.generatedYaml).toContain("DOMAIN-SUFFIX,google.com,PROXY");
    // Secondary node is included in the group
    expect(result.generatedYaml).toContain("Secondary Node");
  });

  it("preserves previous successful skeleton when source refresh fails", () => {
    const mainNode: ParsedNode = {
      name: "Main Node 1",
      type: "ss",
      server: "main.test",
      port: 443,
      _originName: "Main Node 1",
      _sourceIds: ["src-main"],
    } as unknown as ParsedNode;

    // 快照中 src-main 保留上次成功的 lastFetchedContent，但无新更新
    const snapshot: RefreshNodeSnapshotResult = {
      nodes: [mainNode],
      subscriptionInfo: {},
      savedSources: [
        {
          id: "src-main",
          type: "url",
          content: "https://airport.test/clash.yaml",
          lastParsedContent: "https://airport.test/clash.yaml",
          lastFetchedContent: mainClashYaml,
          isMain: true,
        },
      ],
      attemptedUrlFetch: true,
      usedUrlFetch: false,
      refreshableSourceCount: 1,
      refreshedSourceCount: 1,
      refreshedUrlSourceCount: 0,
      refreshedStaticSourceCount: 0,
      detachedSourceCount: 0,
      failedSourceCount: 0,
      failedSources: [],
    };

    const config = {
      mainSourceId: "src-main",
      customRules: [],
    };

    const result = prepareRefreshCacheResult({
      config,
      snapshot,
      maxNodesPerSubscription: 100,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.generatedYaml).toContain("mixed-port: 7890");
    expect(result.generatedYaml).toContain("DOMAIN-SUFFIX,google.com,PROXY");
  });

  it("updates skeleton when source refresh fetches updated content", () => {
    const updatedYaml = mainClashYaml.replace("mixed-port: 7890", "mixed-port: 9999");
    const mainNode: ParsedNode = {
      name: "Main Node 1",
      type: "ss",
      server: "main.test",
      port: 443,
      _originName: "Main Node 1",
      _sourceIds: ["src-main"],
    } as unknown as ParsedNode;

    const snapshot: RefreshNodeSnapshotResult = {
      nodes: [mainNode],
      subscriptionInfo: {},
      savedSources: [
        {
          id: "src-main",
          type: "url",
          content: "https://airport.test/clash.yaml",
          lastParsedContent: "https://airport.test/clash.yaml",
          lastFetchedContent: updatedYaml,
          isMain: true,
        },
      ],
      attemptedUrlFetch: true,
      usedUrlFetch: true,
      refreshableSourceCount: 1,
      refreshedSourceCount: 1,
      refreshedUrlSourceCount: 1,
      refreshedStaticSourceCount: 0,
      detachedSourceCount: 0,
      failedSourceCount: 0,
      failedSources: [],
    };

    const config = {
      mainSourceId: "src-main",
    };

    const result = prepareRefreshCacheResult({
      config,
      snapshot,
      maxNodesPerSubscription: 100,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.generatedYaml).toContain("mixed-port: 9999");
  });

  it("does not persist lastFetchedContent for non-main sources when refreshing snapshot", async () => {
    const mainNode: ParsedNode = {
      name: "Main Node",
      type: "ss",
      server: "main.test",
      port: 443,
      _originName: "Main Node",
      _sourceIds: ["src-main"],
    } as unknown as ParsedNode;

    const secondNode: ParsedNode = {
      name: "Second Node",
      type: "ss",
      server: "second.test",
      port: 443,
      _originName: "Second Node",
      _sourceIds: ["src-second"],
    } as unknown as ParsedNode;

    const { refreshNodeSnapshot } = await import("./refresh-node-snapshot");
    const snapshot = await refreshNodeSnapshot({
      config: {
        mainSourceId: "src-main",
        sources: [
          { id: "src-main", type: "url", content: "https://airport.test/main", isMain: true },
          { id: "src-second", type: "url", content: "https://airport.test/second", isMain: false },
        ],
      },
      urls: [],
      storedNodes: [],
      fetchUrlNodes: async (source) => {
        if (source.id === "src-main") {
          return { ok: true, content: mainClashYaml, nodes: [mainNode] };
        }
        return { ok: true, content: "proxies: []\nrules: []", nodes: [secondNode] };
      },
    });

    const mainSaved = snapshot.savedSources.find((s) => s.id === "src-main");
    const secondSaved = snapshot.savedSources.find((s) => s.id === "src-second");
    expect(mainSaved?.lastFetchedContent).toBe(mainClashYaml.trim());
    expect(secondSaved?.lastFetchedContent).toBeUndefined();
  });
});
