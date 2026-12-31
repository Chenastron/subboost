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
        {
          id: "s1",
          type: "url",
          content: "https://sub.test/1",
          lastParsedContent: "https://sub.test/1",
          sessionFetchedContent: validClashYaml,
        },
        {
          id: "s2",
          type: "url",
          content: "https://sub.test/2",
          lastParsedContent: "https://sub.test/2",
          sessionFetchedContent: validClashYaml,
        },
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
    expect(getState().sources[0].lastFetchedContent).toBe(validClashYaml.trim());
    expect(getState().sources[1].lastFetchedContent).toBeUndefined();

    // 切换为 s2（不覆盖 backup，且旧主源 s1 的 lastFetchedContent 清除，新主源 s2 保留）
    actions.setMainSourceId("s2");
    expect(getState().mainSourceId).toBe("s2");
    expect(getState().sources[0].isMain).toBe(false);
    expect(getState().sources[0].lastFetchedContent).toBeUndefined();
    expect(getState().sources[1].isMain).toBe(true);
    expect(getState().sources[1].lastFetchedContent).toBe(validClashYaml.trim());
    expect(getState().backupNonMainConfig).toMatchObject({
      template: "standard",
      dnsYaml: "# original dns",
    });

    // 取消主订阅模式（s2 的 lastFetchedContent 也被清除）
    actions.setMainSourceId(null);
    expect(getState().mainSourceId).toBeNull();
    expect(getState().backupNonMainConfig).toBeNull();
    expect(getState().sources[0].isMain).toBe(false);
    expect(getState().sources[1].isMain).toBe(false);
    expect(getState().sources[0].lastFetchedContent).toBeUndefined();
    expect(getState().sources[1].lastFetchedContent).toBeUndefined();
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

  it("throws when trying to set a URL source as main before content has been fetched", () => {
    const { getState } = createHarness({
      sources: [
        { id: "s1", type: "url", content: "https://sub.test/1", lastParsedContent: "https://sub.test/1" },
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

    expect(() => actions.setMainSourceId("s1")).toThrow("尚未获取到订阅内容");
  });

  it("transfers in-memory imported content to lastFetchedContent when designating source as main", () => {
    const { getState } = createHarness({
      sources: [
        {
          id: "s1",
          type: "url",
          content: "https://sub.test/1",
          lastParsedContent: "https://sub.test/1",
          lastFetchedContent: validClashYaml, // 刚在编辑会话内导入暂存
        },
        {
          id: "s2",
          type: "url",
          content: "https://sub.test/2",
          lastParsedContent: "https://sub.test/2",
          lastFetchedContent: validClashYaml,
        },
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

    actions.setMainSourceId("s1");
    expect(getState().mainSourceId).toBe("s1");
    expect(getState().sources.find((s: any) => s.id === "s1").lastFetchedContent).toBe(validClashYaml.trim());
    expect(getState().sources.find((s: any) => s.id === "s2").lastFetchedContent).toBeUndefined();
  });
});
