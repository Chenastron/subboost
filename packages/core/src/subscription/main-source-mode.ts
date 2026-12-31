import { loadMihomoYaml } from "@subboost/core/config/yaml-schema";
import type { ParsedNode } from "@subboost/core/types/node";
import type { CustomRule, ProxyGroupRuleTarget } from "@subboost/core/types/config";
import { isCustomRuleType } from "@subboost/core/rules/custom-rule-utils";
import { normalizeCustomRuleValue } from "@subboost/core/rules/custom-rule-value";
import { supportsNoResolve } from "@subboost/core/rules/custom-rule-types";
import { ensureCustomRuleId } from "@subboost/core/rules/custom-rule-utils";
import { normalizeProxyGroupTargetRef } from "@subboost/core/proxy-group-targets";
import { configToYaml } from "@subboost/core/generator/yaml";

export interface MainSourceQualification {
  eligible: boolean;
  reason?: string;
  parsedConfig?: Record<string, unknown>;
}

export interface SavedSourceLike {
  id?: unknown;
  type?: unknown;
  content?: unknown;
  enabled?: unknown;
  useProxyProviders?: unknown;
  formNodeSource?: unknown;
  lastParsedContent?: unknown;
  lastFetchedContent?: unknown;
  sessionFetchedContent?: unknown;
}

export interface MainSourceRuleItem {
  id: string; // generated unique id, e.g. "main-rule-0", "main-rule-1"
  text: string; // raw rule string, e.g. "DOMAIN-SUFFIX,google.com,PROXY"
  type: string;
  payload: string;
  target: string;
  noResolve?: boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * 获取源用于主订阅判定的有效配置文本：
 * 1. URL 源：优先使用导入或刷新时抓取并保存的完整响应内容（lastFetchedContent）。
 *    若只有规范化 URL（lastParsedContent/content），则返回空字符串（说明尚未成功抓取或无有效内容）。
 *    兼容旧数据：若 lastParsedContent 并非 URL（例如测试 fixture 或手工存入了 YAML），则作为回退使用。
 * 2. 其它源（YAML/节点）：使用 lastParsedContent 或 content。
 */
export function getSourceEffectiveContent(source: SavedSourceLike): string {
  if (!source) return "";
  if (source.type === "url") {
    if (typeof source.lastFetchedContent === "string" && source.lastFetchedContent.trim()) {
      return source.lastFetchedContent.trim();
    }
    if (typeof source.sessionFetchedContent === "string" && source.sessionFetchedContent.trim()) {
      return source.sessionFetchedContent.trim();
    }
    const lastParsed = typeof source.lastParsedContent === "string" ? source.lastParsedContent.trim() : "";
    if (lastParsed && !/^https?:\/\//i.test(lastParsed) && (lastParsed.includes("\n") || lastParsed.includes(":"))) {
      return lastParsed;
    }
    return "";
  }
  const lastParsed = typeof source.lastParsedContent === "string" ? source.lastParsedContent.trim() : "";
  if (lastParsed) return lastParsed;
  return typeof source.content === "string" ? source.content.trim() : "";
}

/**
 * 检验一个源是否符合设为主订阅的资格：
 * 1. 源必须处于启用状态（enabled !== false）
 * 2. 不能是启用 proxy-providers 模式的源
 * 3. 不能是纯节点源（type === "nodes" 或 formNodeSource）
 * 4. 必须能解析为包含 proxy-groups 或 rules 等非节点配置段的完整 Clash/Mihomo YAML
 */
export function qualifyMainSourceContent(
  source: SavedSourceLike,
  content?: string
): MainSourceQualification {
  if (source.enabled === false) {
    return { eligible: false, reason: "已停用的源不能设为主订阅" };
  }
  if (source.useProxyProviders === true) {
    return { eligible: false, reason: "启用 proxy-providers 模式的源不能设为主订阅" };
  }
  if (source.type === "nodes" || source.formNodeSource === true) {
    return { eligible: false, reason: "纯节点源不能设为主订阅，主订阅必须提供完整配置" };
  }

  const effectiveContent = typeof content === "string" && content.trim() ? content : getSourceEffectiveContent(source);
  const rawContent = effectiveContent.trim();
  if (!rawContent) {
    return { eligible: false, reason: "尚未获取到订阅内容，请先成功导入后再设为主订阅" };
  }

  try {
    const loaded = loadMihomoYaml(rawContent);
    if (!isRecord(loaded)) {
      return { eligible: false, reason: "内容无法解析为有效的 Clash/Mihomo 配置对象" };
    }

    const hasProxyGroups = Array.isArray(loaded["proxy-groups"]) && loaded["proxy-groups"].length > 0;
    const hasRules = Array.isArray(loaded.rules) && loaded.rules.length > 0;
    const hasRuleProviders = isRecord(loaded["rule-providers"]) && Object.keys(loaded["rule-providers"]).length > 0;

    if (!hasProxyGroups && !hasRules && !hasRuleProviders) {
      return {
        eligible: false,
        reason: "配置中缺少 proxy-groups、rules 或 rule-providers 等完整配置段，不可作为主订阅",
      };
    }

    return { eligible: true, parsedConfig: loaded };
  } catch (error) {
    return {
      eligible: false,
      reason: `YAML 解析失败: ${error instanceof Error ? error.message : "未知错误"}`,
    };
  }
}

/**
 * 从主订阅的规则列表解析出结构化的规则条目
 */
export function parseMainSourceRuleItems(rules: unknown[]): MainSourceRuleItem[] {
  if (!Array.isArray(rules)) return [];
  const items: MainSourceRuleItem[] = [];

  for (let i = 0; i < rules.length; i++) {
    const raw = rules[i];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const parts = trimmed.split(",").map((s) => s.trim());
    const type = parts[0] || "";
    let payload = "";
    let target = "";
    let noResolve = false;

    if (type.toUpperCase() === "MATCH") {
      target = parts[1] || "";
    } else {
      payload = parts[1] || "";
      target = parts[2] || "";
      if (parts.length > 3 && parts[3].toLowerCase() === "no-resolve") {
        noResolve = true;
      }
    }

    items.push({
      id: `main-rule-${i}`,
      text: trimmed,
      type,
      payload,
      target,
      ...(noResolve ? { noResolve: true } : {}),
    });
  }

  return items;
}

/**
 * 规则身份标识构建与匹配：
 * 主订阅规则的身份是 `main-rule:<index>:<text>`，同时记录规范化指纹。
 * 自定义规则的身份是 `custom-rule:<id>`。
 */
export function getMainRuleKey(index: number, text: string): string {
  return `main-rule:${index}:${text.trim()}`;
}

export function isMainRuleKey(key: string): boolean {
  return key.startsWith("main-rule:");
}

export function isCustomRuleKey(key: string): boolean {
  return key.startsWith("custom-rule:");
}

export function isMatchRuleText(text: string): boolean {
  return text.trim().toUpperCase().startsWith("MATCH,");
}

export function normalizeRuleTarget(value: unknown): ProxyGroupRuleTarget | null {
  const ref = normalizeProxyGroupTargetRef(value);
  if (ref) return ref;
  return toTrimmedString(value);
}

export function normalizeCustomRules(value: unknown): CustomRule[] {
  if (!Array.isArray(value)) return [];

  const out: CustomRule[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (!isRecord(item)) continue;
    const type = item.type;
    if (typeof type !== "string" || !isCustomRuleType(type)) continue;

    const ruleValue = normalizeCustomRuleValue(type, toTrimmedString(item.value) ?? "");
    const target = normalizeRuleTarget(item.target);
    if (!ruleValue.ok || !target) continue;

    const noResolve = typeof item.noResolve === "boolean" ? item.noResolve : undefined;
    out.push(
      ensureCustomRuleId(
        {
          id: toTrimmedString(item.id) || undefined,
          type,
          value: ruleValue.value,
          target,
          ...(noResolve !== undefined ? { noResolve: noResolve && supportsNoResolve(type) } : {}),
        },
        index
      )
    );
  }

  return out;
}

export function formatCustomRuleText(rule: CustomRule): string {
  const noResolve = Boolean(rule.noResolve) && supportsNoResolve(rule.type);
  const target = typeof rule.target === "string" ? rule.target : rule.target.id;
  let text = `${rule.type},${rule.value},${target}`;
  if (noResolve) text += ",no-resolve";
  return text;
}

/**
 * 构建主订阅模式生效的最终规则列表：
 * 1. 主订阅自带的规则按顺序构成基础列表，每条规则赋予 `main-rule:${i}:${ruleText}`。
 * 2. 用户添加的 customRules，每条赋予 `custom-rule:${rule.id}`。
 * 3. 区分 preMatch 规则与 MATCH 兜底规则：
 *    - 如果主订阅包含 MATCH 规则，MATCH 规则恒定保持在最后；
 *    - 用户自定义规则即使误排在 MATCH 之后，也必须保全 MATCH 处于末尾（兜底语义不变）。
 * 4. 规则排序覆盖层（mainRuleOrder: string[]）：
 *    - 维护 preMatch 规则序列。
 *    - 主订阅新增的规则按相对位置出现；
 *    - 消失的规则自动丢弃；
 *    - 用户自加的规则保持位置。
 */
export function buildMainSourceEffectiveRules(options: {
  mainRawRules: unknown[];
  customRules: CustomRule[];
  mainRuleOrder?: string[];
}): {
  effectiveRules: string[];
  ruleEntries: Array<{
    key: string;
    text: string;
    isCustom: boolean;
    isMatch: boolean;
  }>;
} {
  const mainItems = parseMainSourceRuleItems(options.mainRawRules);
  const customRules = options.customRules;

  const mainPreMatch: Array<{ key: string; text: string; isCustom: boolean; isMatch: boolean }> = [];
  const mainMatches: Array<{ key: string; text: string; isCustom: boolean; isMatch: boolean }> = [];

  for (let i = 0; i < mainItems.length; i++) {
    const item = mainItems[i];
    const key = getMainRuleKey(i, item.text);
    const entry = { key, text: item.text, isCustom: false, isMatch: isMatchRuleText(item.text) };
    if (entry.isMatch) {
      mainMatches.push(entry);
    } else {
      mainPreMatch.push(entry);
    }
  }

  const customEntries = customRules.map((rule) => {
    const key = `custom-rule:${rule.id}`;
    const text = formatCustomRuleText(rule);
    return { key, text, isCustom: true, isMatch: isMatchRuleText(text) };
  });

  // 默认顺序：自定义规则置顶，紧跟主订阅 preMatch 规则，最后是 MATCH
  const defaultPreMatch = [...customEntries.filter((e) => !e.isMatch), ...mainPreMatch];
  const allMatchEntries = [...mainMatches, ...customEntries.filter((e) => e.isMatch)];

  const activePreMatchByKey = new Map<string, { key: string; text: string; isCustom: boolean; isMatch: boolean }>();
  for (const item of defaultPreMatch) {
    activePreMatchByKey.set(item.key, item);
  }

  let finalPreMatch: Array<{ key: string; text: string; isCustom: boolean; isMatch: boolean }> = [];

  if (Array.isArray(options.mainRuleOrder) && options.mainRuleOrder.length > 0) {
    const seen = new Set<string>();
    for (const key of options.mainRuleOrder) {
      const entry = activePreMatchByKey.get(key);
      if (entry && !seen.has(key)) {
        finalPreMatch.push(entry);
        seen.add(key);
      }
    }
    // 补齐未在排序覆盖层中的新规则（主订阅刷新新增的规则）
    for (const entry of defaultPreMatch) {
      if (!seen.has(entry.key)) {
        finalPreMatch.push(entry);
        seen.add(entry.key);
      }
    }
  } else {
    finalPreMatch = defaultPreMatch;
  }

  const allEntries = [...finalPreMatch, ...allMatchEntries];
  return {
    effectiveRules: allEntries.map((e) => e.text),
    ruleEntries: allEntries,
  };
}

export interface ProxyGroupLike {
  name: string;
  type?: string;
  proxies?: unknown[];
  use?: unknown[];
  [key: string]: unknown;
}

/**
 * 节点合并进主订阅代理组：
 * 规则要求：
 * - proxies 来自全部启用源（含主订阅自身）的合并结果，节点管理（改名、删除、过滤、标签等）继续生效。
 * - 主订阅代理组里对原节点名的引用必须跟随改名/去重后的最终节点名；引用已删除节点的成员要清理，不能生成悬空引用。
 * - 非主源的节点必须能在主订阅的代理组中被选用（不能只是出现在 proxies 里却进不了任何组）：
 *   具体机制设计：
 *   1. 识别主订阅中哪些代理组是用于承载节点的组（即原本包含主订阅节点的组，排除了纯 DIRECT/REJECT 或纯引其它组的组）；
 *   2. 将非主源且经过滤后的有效节点追加到这些代理组中（如果该组属于 select、url-test、fallback、load-balance 等选择型代理组）。
 *   3. 避免悬空引用：过滤掉不在当前生效节点列表且不在合法代理组名/DIRECT/REJECT 内的成员。
 */
export function reconcileMainSourceProxyGroups(options: {
  mainRawProxyGroups: unknown[];
  effectiveNodes: ParsedNode[];
  renameMap?: ReadonlyMap<string, string>;
  mainSourceNodeOriginNames: ReadonlySet<string>;
}): ProxyGroupLike[] {
  if (!Array.isArray(options.mainRawProxyGroups)) return [];

  const effectiveNodeNames = new Set(options.effectiveNodes.map((n) => n.name.trim()));
  const effectiveNodeNameList = Array.from(effectiveNodeNames);
  const nonMainNodeNames = options.effectiveNodes
    .filter((n) => {
      const origin = (n as Record<string, unknown>)._originName;
      const originStr = typeof origin === "string" ? origin.trim() : n.name.trim();
      return !options.mainSourceNodeOriginNames.has(originStr);
    })
    .map((n) => n.name.trim());

  // 收集所有代理组名称
  const groupNames = new Set<string>();
  for (const item of options.mainRawProxyGroups) {
    if (isRecord(item) && typeof item.name === "string" && item.name.trim()) {
      groupNames.add(item.name.trim());
    }
  }

  const builtinTargets = new Set(["DIRECT", "REJECT", "PASS", "COMPATIBLE", "no-resolve"]);

  const result: ProxyGroupLike[] = [];

  for (const item of options.mainRawProxyGroups) {
    if (!isRecord(item) || typeof item.name !== "string" || !item.name.trim()) continue;

    const group: ProxyGroupLike = { ...(item as ProxyGroupLike) };
    const rawProxies = Array.isArray(group.proxies) ? group.proxies : [];

    // 1. 映射重命名节点
    const mappedProxies: string[] = [];
    let hadMainNodeMember = false;

    for (const rawName of rawProxies) {
      if (typeof rawName !== "string") continue;
      const trimmed = rawName.trim();
      if (!trimmed) continue;

      // 如果存在重命名，则映射
      const remapped = options.renameMap?.get(trimmed) ?? trimmed;

      // 检查该成员是否在有效节点、有效代理组或内置目标中
      if (effectiveNodeNames.has(remapped)) {
        mappedProxies.push(remapped);
        hadMainNodeMember = true;
      } else if (groupNames.has(remapped) || builtinTargets.has(remapped)) {
        mappedProxies.push(remapped);
      }
      // 否则为悬空引用，丢弃
    }

    // 2. 如果该组原本包含节点成员，说明它是承载节点的业务代理组；
    //    将非主源节点补进该代理组，使非主源节点能够被主订阅的代理组选用。
    if (hadMainNodeMember && nonMainNodeNames.length > 0) {
      const existing = new Set(mappedProxies);
      for (const nodeName of nonMainNodeNames) {
        if (!existing.has(nodeName)) {
          mappedProxies.push(nodeName);
          existing.add(nodeName);
        }
      }
    }

    // 3. 特殊兜底：如果某代理组只引用了节点但所有节点都被删光导致 mappedProxies 为空，
    //    若有全局有效节点，则补入全部有效节点防止代理组为空报错；若全局亦无节点，则填 DIRECT。
    if (mappedProxies.length === 0 && rawProxies.length > 0) {
      if (effectiveNodeNameList.length > 0) {
        mappedProxies.push(...effectiveNodeNameList);
      } else {
        mappedProxies.push("DIRECT");
      }
    }

    group.proxies = mappedProxies;
    result.push(group);
  }

  return result;
}

/**
 * 完整生成主订阅模式下的最终配置对象
 * 例外规则：剥离主订阅里的 secret 与 external-controller。
 */
export function generateMainSourceClashConfig(options: {
  mainParsedConfig: Record<string, unknown>;
  effectiveNodes: ParsedNode[];
  renameMap?: ReadonlyMap<string, string>;
  mainSourceNodeOriginNames: ReadonlySet<string>;
  customRules: CustomRule[];
  mainRuleOrder?: string[];
}): Record<string, unknown> {
  const { mainParsedConfig } = options;

  // 1. 复制一份骨架，剥离控制面安全字段
  const skeleton: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(mainParsedConfig)) {
    if (k === "secret" || k === "external-controller") continue;
    skeleton[k] = v;
  }

  // 2. 注入节点
  skeleton.proxies = options.effectiveNodes;

  // 3. 处理代理组
  const rawProxyGroups = Array.isArray(mainParsedConfig["proxy-groups"]) ? mainParsedConfig["proxy-groups"] : [];
  skeleton["proxy-groups"] = reconcileMainSourceProxyGroups({
    mainRawProxyGroups: rawProxyGroups,
    effectiveNodes: options.effectiveNodes,
    renameMap: options.renameMap,
    mainSourceNodeOriginNames: options.mainSourceNodeOriginNames,
  });

  // 4. 处理规则
  const rawRules = Array.isArray(mainParsedConfig.rules) ? mainParsedConfig.rules : [];
  const { effectiveRules } = buildMainSourceEffectiveRules({
    mainRawRules: rawRules,
    customRules: options.customRules,
    mainRuleOrder: options.mainRuleOrder,
  });
  skeleton.rules = effectiveRules;

  return skeleton;
}

export function generateMainSourceClashYaml(options: {
  mainParsedConfig: Record<string, unknown>;
  effectiveNodes: ParsedNode[];
  renameMap?: ReadonlyMap<string, string>;
  mainSourceNodeOriginNames: ReadonlySet<string>;
  customRules: CustomRule[];
  mainRuleOrder?: string[];
}): string {
  const config = generateMainSourceClashConfig(options);
  return configToYaml(config as Parameters<typeof configToYaml>[0]);
}
