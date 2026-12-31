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
          lastParsedContent: mainClashYaml,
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
});
