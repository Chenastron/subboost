import { tryNormalizeSubscriptionUrlInput } from "@subboost/core/subscription/url-input";
import {
  hasSubscriptionUserInfo,
  normalizeSubscriptionUserInfo,
  type SubscriptionUserInfo,
} from "@subboost/core/subscription/subscription-userinfo";

export type SavedSourceType = "url" | "yaml" | "nodes";

export type SavedSource = {
  id: string;
  type: SavedSourceType;
  formNodeSource?: true;
  content: string;
  useProxyProviders?: boolean;
  userinfoUrl?: string;
  userinfoUserAgent?: string;
  subscriptionUserInfo?: SubscriptionUserInfo;
  tag?: string;
  nameTemplate?: string;
  // 用户备注：仅用于界面展示，不参与节点生成
  note?: string;
  // 启用开关：缺省/true 启用；false 时照常刷新存储，但节点不进节点管理与生成配置
  enabled?: boolean;
  // 主订阅标识：一个订阅下至多一个源为 true
  isMain?: boolean;
  lastParsedContent?: string;
  lastParsedTag?: string;
  lastParsedNameTemplate?: string;
  // URL 源抓取到的完整响应内容（YAML/配置），供主订阅模式作为骨架沿用
  lastFetchedContent?: string;
};

export type NormalizeSavedSourcesForPersistenceOptions = {
  fallbackUrls?: readonly unknown[];
  idFactory?: () => string;
  splitUrlLines?: boolean;
  mainSourceId?: string | null;
};

function toTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeUrlContent(value: string): string {
  return tryNormalizeSubscriptionUrlInput(value) ?? value;
}

function normalizeSavedSourceUserInfo(value: unknown): SubscriptionUserInfo | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const normalized = normalizeSubscriptionUserInfo(value as SubscriptionUserInfo);
  return hasSubscriptionUserInfo(normalized) ? normalized : undefined;
}

export function normalizeSavedSourcesForPersistence(
  rawSources: unknown,
  options: NormalizeSavedSourcesForPersistenceOptions = {}
): SavedSource[] {
  const out: SavedSource[] = [];
  const usedIds = new Set<string>();
  let fallbackIndex = 0;

  const nextGeneratedId = (): string => toTrimmedString(options.idFactory?.()) ?? `source_${++fallbackIndex}`;

  const nextId = (preferred?: string): string => {
    const base = toTrimmedString(preferred) ?? nextGeneratedId();
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }

    let i = 2;
    let candidate = `${base}-${i}`;
    while (usedIds.has(candidate)) {
      i += 1;
      candidate = `${base}-${i}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const buildSource = (
    record: Record<string, unknown>,
    type: SavedSourceType,
    content: string,
    preferredId?: string
  ): SavedSource => {
    const userinfoUrl = toTrimmedString(record.userinfoUrl);
    const userinfoUserAgent = toTrimmedString(record.userinfoUserAgent);
    const subscriptionUserInfo = normalizeSavedSourceUserInfo(record.subscriptionUserInfo);
    const tag = toTrimmedString(record.tag);
    const nameTemplate = toTrimmedString(record.nameTemplate);
    const note = toTrimmedString(record.note);
    const lastParsedContent = toTrimmedString(record.lastParsedContent);
    const lastParsedTag = toTrimmedString(record.lastParsedTag);
    const lastParsedNameTemplate = toTrimmedString(record.lastParsedNameTemplate);
    const lastFetchedContent = toTrimmedString(record.lastFetchedContent);

    return {
      id: nextId(preferredId),
      type,
      ...(type === "yaml" && record.formNodeSource === true ? { formNodeSource: true as const } : {}),
      content: type === "url" ? normalizeUrlContent(content) : content,
      ...(type === "url" && record.useProxyProviders === true ? { useProxyProviders: true } : {}),
      ...(type === "url" && userinfoUrl ? { userinfoUrl: normalizeUrlContent(userinfoUrl) } : {}),
      ...(type === "url" && userinfoUserAgent ? { userinfoUserAgent } : {}),
      ...(subscriptionUserInfo ? { subscriptionUserInfo } : {}),
      ...(tag ? { tag } : {}),
      ...(nameTemplate ? { nameTemplate } : {}),
      ...(note ? { note } : {}),
      ...(record.isMain === true ? { isMain: true } : {}),
      ...(record.enabled === false ? { enabled: false } : {}),
      ...(lastParsedContent
        ? { lastParsedContent: type === "url" ? normalizeUrlContent(lastParsedContent) : lastParsedContent }
        : {}),
      ...(lastParsedTag ? { lastParsedTag } : {}),
      ...(lastParsedNameTemplate ? { lastParsedNameTemplate } : {}),
      ...(type === "url" && lastFetchedContent ? { lastFetchedContent } : {}),
    };
  };

  if (Array.isArray(rawSources)) {
    for (const item of rawSources) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const type = record.type;
      const content = toTrimmedString(record.content);
      if ((type !== "url" && type !== "yaml" && type !== "nodes") || !content) continue;

      const preferredId = toTrimmedString(record.id);
      if (type === "url" && options.splitUrlLines) {
        const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        for (const line of lines) {
          out.push(buildSource(record, type, line, preferredId));
        }
        continue;
      }

      out.push(buildSource(record, type, content, preferredId));
    }
  }

  if (out.length > 0) {
    // 约束：lastFetchedContent 只保留在当前主订阅源上；非主源保存/导出时不带完整内容
    // 如果 options.mainSourceId 指定，优先使用；否则若某源 record.isMain === true 则为主源
    const explicitMainId = typeof options.mainSourceId === "string" ? options.mainSourceId.trim() : null;
    const effectiveMainSourceId = explicitMainId || out.find((s) => s.isMain)?.id || null;

    for (const source of out) {
      if (source.id !== effectiveMainSourceId) {
        delete source.lastFetchedContent;
      }
    }
    return out;
  }

  for (const rawUrl of options.fallbackUrls ?? []) {
    const content = toTrimmedString(rawUrl);
    if (!content) continue;
    const normalized = normalizeUrlContent(content);
    out.push({
      id: nextId(undefined),
      type: "url",
      content: normalized,
      lastParsedContent: normalized,
    });
  }

  return out;
}
