import { describe, expect, it } from "vitest";
import { createHarness } from "../source-actions.test-utils";
import { createMainSourceActions } from "./main-source-actions";

describe("createMainSourceActions", () => {
  const validClashYaml = `
proxy-groups:
  - name: PROXY
    type: select
    proxies: [A]
rules:
  - MATCH,DIRECT
`;

  it("sets and cancels main source while preserving non-main backup config", () => {
    const { getState } = createHarness({
      template: "standard",
      dnsYaml: "# original dns",
      sources: [
        { id: "s1", type: "url", content: "https://sub.test/1", lastParsedContent: validClashYaml },
        { id: "s2", type: "url", content: "https://sub.test/2", lastParsedContent: validClashYaml },
      ],
    });

    const set = (patch: any) => {
      const next = typeof patch === "function" ? patch(getState()) : patch;
      Object.assign(getState(), next);
    };
    const setAndGenerateConfig = (updater: any) => {
      const next = updater(getState());
      Object.assign(getState(), next);
    };

    const actions = createMainSourceActions(set, getState, setAndGenerateConfig);

    // 设置 s1 为主订阅
    actions.setMainSourceId("s1");
    expect(getState().mainSourceId).toBe("s1");
    expect(getState().backupNonMainConfig).toMatchObject({
      template: "standard",
      dnsYaml: "# original dns",
    });
    expect(getState().sources[0].isMain).toBe(true);

    // 切换为 s2（不覆盖 backup）
    actions.setMainSourceId("s2");
    expect(getState().mainSourceId).toBe("s2");
    expect(getState().sources[0].isMain).toBe(false);
    expect(getState().sources[1].isMain).toBe(true);
    expect(getState().backupNonMainConfig).toMatchObject({
      template: "standard",
      dnsYaml: "# original dns",
    });

    // 取消主订阅模式
    actions.setMainSourceId(null);
    expect(getState().mainSourceId).toBeNull();
    expect(getState().backupNonMainConfig).toBeNull();
    expect(getState().sources[0].isMain).toBe(false);
    expect(getState().sources[1].isMain).toBe(false);
    expect(getState().template).toBe("standard");
    expect(getState().dnsYaml).toBe("# original dns");
  });

  it("throws when trying to set an ineligible source as main", () => {
    const { getState } = createHarness({
      sources: [
        { id: "s1", type: "nodes", content: "ss://..." },
      ],
    });

    const set = (patch: any) => {
      const next = typeof patch === "function" ? patch(getState()) : patch;
      Object.assign(getState(), next);
    };
    const setAndGenerateConfig = (updater: any) => {
      const next = updater(getState());
      Object.assign(getState(), next);
    };

    const actions = createMainSourceActions(set, getState, setAndGenerateConfig);

    expect(() => actions.setMainSourceId("s1")).toThrow("纯节点源不能设为主订阅");
  });
});
