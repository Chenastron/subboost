import type { ConfigActions, ConfigState } from "../definitions";
import type { GetState, SetAndGenerateConfig, SetState } from "../store-types";
import { getSourceEffectiveContent, qualifyMainSourceContent } from "@subboost/core/subscription/main-source-mode";

export function createMainSourceActions(
  set: SetState,
  get: GetState,
  setAndGenerateConfig: SetAndGenerateConfig
): Pick<ConfigActions, "setMainSourceId" | "setMainRuleOrder"> {
  return {
    setMainSourceId: (id: string | null) => {
      const state = get();
      if (id === null) {
        // 取消主订阅模式：恢复之前保存的非节点配置，并清除旧主订阅源持久化的完整内容（保留内存状态里的内容供重新判定）
        setAndGenerateConfig((current) => {
          const restored = current.backupNonMainConfig ?? {};
          return {
            mainSourceId: null,
            backupNonMainConfig: null,
            sources: current.sources.map((s) => (s.isMain ? { ...s, isMain: false, lastFetchedContent: undefined } : s)),
            ...restored,
          };
        });
        return;
      }

      const target = state.sources.find((s) => s.id === id);
      if (!target) return;

      const qualification = qualifyMainSourceContent(target, getSourceEffectiveContent(target));
      if (!qualification.eligible) {
        throw new Error(qualification.reason || "该订阅源不符合设为主订阅的条件");
      }

      const targetEffectiveContent = getSourceEffectiveContent(target);

      setAndGenerateConfig((current) => {
        // 首次进入主订阅模式时保存进入前的非节点编辑配置；切换主订阅不覆盖这份保存
        let backup = current.backupNonMainConfig;
        if (!backup && !current.mainSourceId) {
          backup = {
            template: current.template,
            enabledProxyGroups: current.enabledProxyGroups,
            hiddenProxyGroups: current.hiddenProxyGroups,
            customProxyGroups: current.customProxyGroups,
            proxyGroupAdvanced: current.proxyGroupAdvanced,
            proxyGroupAdvancedModeEnabled: current.proxyGroupAdvancedModeEnabled,
            customRuleSets: current.customRuleSets,
            builtinRuleEdits: current.builtinRuleEdits,
            dialerProxyGroups: current.dialerProxyGroups,
            proxyGroupNameOverrides: current.proxyGroupNameOverrides,
            proxyGroupOrder: current.proxyGroupOrder,
            ruleOrder: current.ruleOrder,
            appliedTemplateId: current.appliedTemplateId,
            dnsYaml: current.dnsYaml,
            mixedPort: current.mixedPort,
            allowLan: current.allowLan,
            testUrl: current.testUrl,
            testInterval: current.testInterval,
            sharedHealthChecks: current.sharedHealthChecks,
            ruleProviderBaseUrl: current.ruleProviderBaseUrl,
            cnIpNoResolve: current.cnIpNoResolve,
            experimentalCnUseCnRuleSet: current.experimentalCnUseCnRuleSet,
            listenerPorts: current.listenerPorts,
            groupListeners: current.groupListeners,
          };
        }

        return {
          mainSourceId: id,
          backupNonMainConfig: backup,
          sources: current.sources.map((s) => {
            if (s.id === id) {
              return {
                ...s,
                isMain: true,
                ...(s.type === "url" && targetEffectiveContent ? { lastFetchedContent: targetEffectiveContent } : {}),
              };
            }
            return {
              ...s,
              isMain: false,
              lastFetchedContent: undefined,
            };
          }),
        };
      });
    },

    setMainRuleOrder: (order: string[]) => {
      setAndGenerateConfig(() => ({
        mainRuleOrder: order,
      }));
    },
  };
}
