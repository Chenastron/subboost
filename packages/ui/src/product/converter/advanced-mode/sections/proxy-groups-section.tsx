"use client";

import * as React from "react";
import { Layers } from "lucide-react";
import { Badge } from "@subboost/ui/components/ui/badge";
import { PROXY_GROUP_MODULES } from "@subboost/core/generator/proxy-groups";
import { useConfigStore } from "@subboost/ui/store/config-store";
import { SectionHeader } from "../section-header";
import { ProxyGroupsCategories } from "./proxy-groups-categories";
import { ProxyGroupsCustomRoutingRules } from "./proxy-groups-custom-routing-rules";

export function ProxyGroupsSection({
  isExpanded,
  onToggle,
}: {
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const { enabledProxyGroups, hiddenProxyGroups, mainSourceId } = useConfigStore();
  const isMainSourceMode = Boolean(mainSourceId);
  const hiddenIds = new Set(hiddenProxyGroups);
  const enabledCount = enabledProxyGroups.filter((id) => !hiddenIds.has(id)).length;
  const totalCount = PROXY_GROUP_MODULES.filter((module) => !hiddenIds.has(module.id)).length;

  return (
    <div>
      <SectionHeader
        icon={Layers}
        title="分流代理组"
        isExpanded={isExpanded}
        onToggle={onToggle}
        badge={
          isMainSourceMode ? (
            <Badge variant="outline" className="ml-auto border-amber-500/40 bg-amber-500/10 text-amber-300">
              主订阅接管中
            </Badge>
          ) : (
            <Badge variant="outline" className="ml-auto border-blue-500/50 bg-blue-500/10 text-blue-300">
              {enabledCount}/{totalCount}
            </Badge>
          )
        }
      />

      {isExpanded && (
        <div className="mt-2 space-y-2 pl-6">
          {isMainSourceMode ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
                当前已设为主订阅模式：代理组结构完全实时沿用主订阅，无需也无法在此编辑代理组。如需添加自加规则，可使用下方的自定义分流规则入口。
              </div>
              <ProxyGroupsCustomRoutingRules />
            </div>
          ) : (
            <ProxyGroupsCategories />
          )}
        </div>
      )}
    </div>
  );
}
