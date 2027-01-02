import { describe, expect, it } from "vitest";
import {
  qualifyMainSourceContent,
  parseMainSourceRuleItems,
  buildMainSourceEffectiveRules,
  reconcileMainSourceProxyGroups,
  generateMainSourceClashConfig,
} from "./main-source-mode";
import type { ParsedNode } from "../types/node";

describe("main-source-mode", () => {
  describe("qualifyMainSourceContent", () => {
    it("rejects disabled sources", () => {
      const result = qualifyMainSourceContent({ id: "s1", enabled: false, content: "rules: []" });
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("已停用");
    });

    it("rejects proxy-providers sources", () => {
      const result = qualifyMainSourceContent({ id: "s1", useProxyProviders: true, content: "rules: []" });
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("proxy-providers");
    });

    it("rejects pure nodes sources", () => {
      const result = qualifyMainSourceContent({ id: "s1", type: "nodes", content: "ss://..." });
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("纯节点源");
    });

    it("rejects empty content", () => {
      const result = qualifyMainSourceContent({ id: "s1", type: "url", content: "  " });
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("尚未获取到订阅内容");
    });

    it("rejects content without non-proxy sections", () => {
      const result = qualifyMainSourceContent(
        { id: "s1", type: "url", content: "proxies:\n  - name: A\n    type: ss" },
        "proxies:\n  - name: A\n    type: ss"
      );
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("缺少 proxy-groups、rules 或 rule-providers");
    });

    it("accepts full clash yaml config with proxy-groups or rules", () => {
      const content = `
mixed-port: 7890
proxy-groups:
  - name: PROXY
    type: select
    proxies: [A]
rules:
  - MATCH,DIRECT
`;
      const result = qualifyMainSourceContent({ id: "s1", type: "url", content }, content);
      expect(result.eligible).toBe(true);
      expect(result.parsedConfig).toHaveProperty("proxy-groups");
    });

    it("qualifies URL source using realistic data shape (content/lastParsedContent is URL, lastFetchedContent is YAML)", () => {
      const clashYaml = `
proxy-groups:
  - name: PROXY
    type: select
    proxies: [A]
rules:
  - MATCH,DIRECT
`;
      const urlSource = {
        id: "s1",
        type: "url" as const,
        content: "https://airport.example/sub",
        lastParsedContent: "https://airport.example/sub",
        lastFetchedContent: clashYaml,
      };

      const result = qualifyMainSourceContent(urlSource);
      expect(result.eligible).toBe(true);
      expect(result.parsedConfig).toHaveProperty("proxy-groups");
    });

    it("qualifies URL source in editing session using sessionFetchedContent before being designated as main", () => {
      const clashYaml = `
proxy-groups:
  - name: PROXY
    type: select
    proxies: [A]
rules:
  - MATCH,DIRECT
`;
      const inSessionSource = {
        id: "s1",
        type: "url" as const,
        content: "https://airport.example/sub",
        lastParsedContent: "https://airport.example/sub",
        sessionFetchedContent: clashYaml,
      };

      const result = qualifyMainSourceContent(inSessionSource);
      expect(result.eligible).toBe(true);
      expect(result.parsedConfig).toHaveProperty("proxy-groups");
    });

    it("rejects URL source with realistic data shape when lastFetchedContent is empty or pure nodes", () => {
      const urlSourceEmpty = {
        id: "s1",
        type: "url" as const,
        content: "https://airport.example/sub",
        lastParsedContent: "https://airport.example/sub",
      };
      expect(qualifyMainSourceContent(urlSourceEmpty).eligible).toBe(false);
      expect(qualifyMainSourceContent(urlSourceEmpty).reason).toContain("尚未获取到订阅内容");

      const urlSourcePureNodes = {
        id: "s2",
        type: "url" as const,
        content: "https://airport.example/sub",
        lastParsedContent: "https://airport.example/sub",
        lastFetchedContent: "proxies:\n  - name: A\n    type: ss\n    server: a.test\n    port: 443",
      };
      expect(qualifyMainSourceContent(urlSourcePureNodes).eligible).toBe(false);
      expect(qualifyMainSourceContent(urlSourcePureNodes).reason).toContain("缺少 proxy-groups、rules 或 rule-providers");
    });
  });

  describe("parseMainSourceRuleItems & buildMainSourceEffectiveRules", () => {
    it("parses rule items properly", () => {
      const items = parseMainSourceRuleItems([
        "DOMAIN-SUFFIX,google.com,PROXY",
        "IP-CIDR,192.168.1.1/24,DIRECT,no-resolve",
        "MATCH,FINAL",
      ]);
      expect(items).toHaveLength(3);
      expect(items[0]).toMatchObject({ type: "DOMAIN-SUFFIX", payload: "google.com", target: "PROXY" });
      expect(items[1]).toMatchObject({ noResolve: true, target: "DIRECT" });
      expect(items[2]).toMatchObject({ type: "MATCH", target: "FINAL" });
    });

    it("combines custom rules with main source rules and preserves MATCH at the end", () => {
      const mainRawRules = [
        "DOMAIN-SUFFIX,youtube.com,PROXY",
        "MATCH,FINAL",
      ];
      const customRules = [
        { id: "c1", type: "DOMAIN-SUFFIX" as const, value: "custom.com", target: "PROXY" },
      ];

      const { effectiveRules, ruleEntries } = buildMainSourceEffectiveRules({
        mainRawRules,
        customRules,
      });

      expect(effectiveRules).toEqual([
        "DOMAIN-SUFFIX,custom.com,PROXY",
        "DOMAIN-SUFFIX,youtube.com,PROXY",
        "MATCH,FINAL",
      ]);
      expect(ruleEntries).toHaveLength(3);
      expect(ruleEntries[0].isCustom).toBe(true);
      expect(ruleEntries[1].isCustom).toBe(false);
      expect(ruleEntries[2].isMatch).toBe(true);
    });

    it("respects rule order overlay while keeping MATCH as fallback", () => {
      const mainRawRules = [
        "DOMAIN-SUFFIX,rule1.com,PROXY",
        "DOMAIN-SUFFIX,rule2.com,PROXY",
        "MATCH,FINAL",
      ];
      const customRules = [
        { id: "c1", type: "DOMAIN-SUFFIX" as const, value: "custom.com", target: "PROXY" },
      ];

      // Reorder rule2 before rule1 and custom rule between them
      const mainRuleOrder = [
        "main-rule:1:DOMAIN-SUFFIX,rule2.com,PROXY",
        "custom-rule:c1",
        "main-rule:0:DOMAIN-SUFFIX,rule1.com,PROXY",
      ];

      const { effectiveRules } = buildMainSourceEffectiveRules({
        mainRawRules,
        customRules,
        mainRuleOrder,
      });

      expect(effectiveRules).toEqual([
        "DOMAIN-SUFFIX,rule2.com,PROXY",
        "DOMAIN-SUFFIX,custom.com,PROXY",
        "DOMAIN-SUFFIX,rule1.com,PROXY",
        "MATCH,FINAL",
      ]);
    });
  });

  describe("reconcileMainSourceProxyGroups", () => {
    it("remaps renamed nodes, strips dangling references, and adds non-main nodes to groups", () => {
      const rawGroups = [
        {
          name: "PROXY",
          type: "select",
          proxies: ["Node A", "Dangling Node"],
        },
        {
          name: "DIRECT-ONLY",
          type: "select",
          proxies: ["DIRECT", "REJECT"],
        },
      ];

      const effectiveNodes = [
        { name: "Node A Renamed", _originName: "Node A" } as unknown as ParsedNode,
        { name: "Non Main Node 1", _originName: "Non Main Node 1" } as unknown as ParsedNode,
      ];

      const renameMap = new Map([["Node A", "Node A Renamed"]]);
      const mainSourceNodeOriginNames = new Set(["Node A"]);

      const reconciled = reconcileMainSourceProxyGroups({
        mainRawProxyGroups: rawGroups,
        effectiveNodes,
        renameMap,
        mainSourceNodeOriginNames,
      });

      expect(reconciled[0].proxies).toEqual(["Node A Renamed", "Non Main Node 1"]);
      // DIRECT-ONLY has no main node members, so non-main nodes are not added to it
      expect(reconciled[1].proxies).toEqual(["DIRECT", "REJECT"]);
    });
  });

  describe("generateMainSourceClashConfig", () => {
    it("strips secret and external-controller while preserving other sections", () => {
      const mainParsedConfig = {
        "mixed-port": 7890,
        "allow-lan": true,
        secret: "super-secret-password",
        "external-controller": "0.0.0.0:9090",
        dns: { enable: true },
        "proxy-groups": [
          { name: "PROXY", type: "select", proxies: ["Node A"] },
        ],
        rules: ["MATCH,DIRECT"],
      };

      const effectiveNodes = [
        { name: "Node A", _originName: "Node A" } as unknown as ParsedNode,
      ];

      const config = generateMainSourceClashConfig({
        mainParsedConfig,
        effectiveNodes,
        mainSourceNodeOriginNames: new Set(["Node A"]),
        customRules: [],
      });

      expect(config).not.toHaveProperty("secret");
      expect(config).not.toHaveProperty("external-controller");
      expect(config).toHaveProperty("mixed-port", 7890);
      expect(config).toHaveProperty("dns");
      expect(config).toHaveProperty("proxies");
      expect(config).toHaveProperty("proxy-groups");
      expect(config).toHaveProperty("rules");
    });

    it("preserves custom rule targeting main subscription proxy group in generated config", () => {
      const mainParsedConfig = {
        "proxy-groups": [
          { name: "🚀 主订阅代理组", type: "select", proxies: ["Node A"] },
        ],
        rules: ["MATCH,DIRECT"],
      };

      const effectiveNodes = [
        { name: "Node A", _originName: "Node A" } as unknown as ParsedNode,
      ];

      const config = generateMainSourceClashConfig({
        mainParsedConfig,
        effectiveNodes,
        mainSourceNodeOriginNames: new Set(["Node A"]),
        customRules: [
          {
            id: "c1",
            type: "DOMAIN-SUFFIX",
            value: "google.com",
            target: "🚀 主订阅代理组",
            noResolve: false,
          },
        ],
      });

      expect(config.rules).toContain("DOMAIN-SUFFIX,google.com,🚀 主订阅代理组");
    });

    it("preserves custom rule targeting a specific node directly in generated config", () => {
      const mainParsedConfig = {
        "proxy-groups": [
          { name: "PROXY", type: "select", proxies: ["Node A"] },
        ],
        rules: ["MATCH,DIRECT"],
      };

      const effectiveNodes = [
        { name: "Node A", _originName: "Node A" } as unknown as ParsedNode,
        { name: "Tailscale-Office", _originName: "Tailscale-Office" } as unknown as ParsedNode,
      ];

      const config = generateMainSourceClashConfig({
        mainParsedConfig,
        effectiveNodes,
        mainSourceNodeOriginNames: new Set(["Node A"]),
        customRules: [
          {
            id: "c2",
            type: "DOMAIN",
            value: "office.internal",
            target: "Tailscale-Office",
            noResolve: false,
          },
        ],
      });

      expect(config.rules).toContain("DOMAIN,office.internal,Tailscale-Office");
    });
  });
});
