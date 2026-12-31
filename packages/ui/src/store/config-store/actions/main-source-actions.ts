import type { ConfigActions, ConfigState } from "../definitions";
import type { GetState, SetAndGenerateConfig, SetState } from "../store-types";
import { qualifyMainSourceContent } from "@subboost/core/subscription/main-source-mode";

export function createMainSourceActions(
  set: SetState,
  get: GetState,
  setAndGenerateConfig: SetAndGenerateConfig
): Pick<ConfigActions, "setMainSourceId" | "setMainRuleOrder"> {
  return {
    setMainSourceId: (id: string | null) => {
      const state = get();
      if (id === null) {
        // 取消主订阅模式：恢复之前保存的非节点配置
        setAndGenerateConfig((current) => {
          const restored = current.backupNonMainConfig ?? {};
          return {
            mainSourceId: null,
            backupNonMainConfig: null,
            sources: current.sources.map((s) => (s.isMain ? { ...s, isMain: false } : s)),
            ...restored,
          };
        });
        return;
      }

      const target = state.sources.find((s) => s.id === id);
      if (!target) return;

      const qualification = qualifyMainSourceContent(target, target.lastParsedContent || target.content);
      if (!qualification.eligible) {
        throw new Error(qualification.reason || "该订阅源不符合设为主订阅的条件");
      }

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
          sources: current.sources.map((s) => ({ ...s, isMain: s.id === id })),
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
