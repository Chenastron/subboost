import { generateClashYaml } from "@subboost/core/generator";
import {
  buildGenerateOptionsFromConfig,
  getEffectiveTestOptions,
} from "@subboost/core/subscription/config-utils";
import { buildProxyProvidersFromConfig } from "@subboost/core/subscription/proxy-providers";
import { resolveNodeNameFilter } from "@subboost/core/subscription/node-name-filter";
import {
  filterNodesByDisabledSources,
  getDisabledSourceIds,
} from "@subboost/core/subscription/node-source-state";
import { reconcileNodeNameReferences } from "@subboost/core/subscription/node-name-references";
import {
  generateMainSourceClashYaml,
  getSourceEffectiveContent,
  qualifyMainSourceContent,
} from "@subboost/core/subscription/main-source-mode";
import type { ParsedNode } from "@subboost/core/types/node";
import type { SubscriptionResponseInfo } from "@subboost/core/subscription/subscription-response-info";
import type { RefreshNodeSnapshotResult } from "./refresh-node-snapshot";

export type RefreshCacheFailureReason =
  | "all_sources_failed"
  | "empty_result"
  | "node_quota_exceeded";

export type RefreshCacheEntry = {
  nodes: ParsedNode[];
  subscriptionInfo: SubscriptionResponseInfo;
  generatedYaml: string;
};

export type PreparedRefreshCacheResult =
  | {
      ok: true;
      cacheEntry: RefreshCacheEntry;
      refreshedConfig: Record<string, unknown>;
      generatedYaml: string;
      nodeCount: number;
      proxyProviders?: Record<string, unknown>;
    }
  | {
      ok: false;
      reason: RefreshCacheFailureReason;
      proxyProviders?: Record<string, unknown>;
      nodeCount: number;
      maxNodesPerSubscription?: number;
    };

export function prepareRefreshCacheResult(params: {
  config: Record<string, unknown>;
  snapshot: RefreshNodeSnapshotResult;
  maxNodesPerSubscription: number;
  proxyProviders?: Record<string, unknown>;
}): PreparedRefreshCacheResult {
  const { testUrl, testInterval } = getEffectiveTestOptions(params.config);
  const proxyProviders =
    params.proxyProviders ??
    buildProxyProvidersFromConfig(params.config, {
      testUrl,
      testInterval,
    });
  const hasProxyProviders = Boolean(
    proxyProviders && Object.keys(proxyProviders).length > 0
  );
  const common = {
    proxyProviders,
    nodeCount: params.snapshot.nodes.length,
  };
  const nodesFromEnabledSources = filterNodesByDisabledSources(
    params.snapshot.nodes,
    getDisabledSourceIds(params.snapshot.savedSources)
  );
  const nodeNameFilterResult = resolveNodeNameFilter(
    nodesFromEnabledSources,
    params.config.nodeNameFilter
  );

  if (params.snapshot.refreshableSourceCount > 0 && params.snapshot.refreshedSourceCount === 0) {
    return {
      ok: false,
      reason: "all_sources_failed",
      ...common,
    };
  }

  if (params.snapshot.nodes.length > params.maxNodesPerSubscription) {
    return {
      ok: false,
      reason: "node_quota_exceeded",
      maxNodesPerSubscription: params.maxNodesPerSubscription,
      ...common,
    };
  }

  // 全部节点都因源停用被排除时是用户有意为之，允许生成空配置并持久化，
  // 否则刷新会一直失败、旧缓存里的停用节点反而继续出现在订阅里。
  const intentionallyEmpty =
    nodesFromEnabledSources.length === 0 && params.snapshot.nodes.length > 0;
  if (nodeNameFilterResult.effectiveCount === 0 && !hasProxyProviders && !intentionallyEmpty) {
    return {
      ok: false,
      reason: "empty_result",
      ...common,
    };
  }

  const refreshedConfig = reconcileNodeNameReferences(
    {
      ...params.config,
      sources: params.snapshot.savedSources,
    },
    {
      nodes: params.snapshot.nodes,
      renameMap: params.snapshot.renameMap,
    }
  );

  let generatedYaml: string;

  const rawRefreshedConfig = refreshedConfig as Record<string, unknown>;
  const mainSourceId = typeof rawRefreshedConfig.mainSourceId === "string" ? rawRefreshedConfig.mainSourceId : null;
  const mainSource = mainSourceId ? params.snapshot.savedSources.find((s) => s.id === mainSourceId) : null;

  if (mainSource && mainSource.enabled !== false) {
    const mainContent = getSourceEffectiveContent(mainSource);
    const qualification = qualifyMainSourceContent(mainSource, mainContent);
    if (qualification.eligible && qualification.parsedConfig) {
      const mainSourceNodeOriginNames = new Set(
        params.snapshot.nodes
          .filter((n) => ((n as Record<string, unknown>)._sourceIds as string[] | undefined)?.includes(mainSource.id))
          .map((n) => {
            const origin = (n as Record<string, unknown>)._originName;
            return typeof origin === "string" ? origin.trim() : n.name.trim();
          })
      );

      generatedYaml = generateMainSourceClashYaml({
        mainParsedConfig: qualification.parsedConfig,
        effectiveNodes: nodeNameFilterResult.effectiveNodes,
        renameMap: params.snapshot.renameMap,
        mainSourceNodeOriginNames,
        customRules: Array.isArray(rawRefreshedConfig.customRules) ? (rawRefreshedConfig.customRules as any[]) : [],
        mainRuleOrder: Array.isArray(rawRefreshedConfig.mainRuleOrder) ? (rawRefreshedConfig.mainRuleOrder as string[]) : [],
      });
    } else {
      // 资格校验不通过或内容损坏时，若有旧成功配置则保留生成；否则回退标准生成
      generatedYaml = generateClashYaml(
        buildGenerateOptionsFromConfig(refreshedConfig, {
          nodes: params.snapshot.nodes,
          proxyProviders,
        })
      );
    }
  } else {
    generatedYaml = generateClashYaml(
      buildGenerateOptionsFromConfig(refreshedConfig, {
        nodes: params.snapshot.nodes,
        proxyProviders,
      })
    );
  }

  return {
    ok: true,
    ...common,
    refreshedConfig,
    generatedYaml,
    cacheEntry: {
      nodes: params.snapshot.nodes,
      subscriptionInfo: params.snapshot.subscriptionInfo,
      generatedYaml,
    },
  };
}
