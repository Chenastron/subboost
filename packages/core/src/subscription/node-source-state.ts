import type { ParsedNode } from "../types/node";

export const ORIGIN_NAME_KEY = "_originName";
export const SOURCE_IDS_KEY = "_sourceIds";
// 用户给节点添加的备注。以下划线开头：生成配置时会被剥离，不会进入 Clash/mihomo 输出；
// 订阅刷新合并时作为本地字段保留（见 source-node-refresh 的 preservedExtra）。
export const NODE_NOTE_KEY = "_note";

export function makeUniqueName(baseName: string, used: Set<string>): string {
  const base = baseName.trim() || "未命名节点";
  if (!used.has(base)) return base;

  let i = 2;
  let candidate = `${base} (${i})`;
  while (used.has(candidate)) {
    i += 1;
    candidate = `${base} (${i})`;
  }
  return candidate;
}

export function withUniqueNodeNames(newNodes: ParsedNode[], usedNames: Set<string>): ParsedNode[] {
  const result: ParsedNode[] = [];
  for (const node of newNodes) {
    const base = (node.name || "").toString();
    const uniqueName = makeUniqueName(base, usedNames);
    usedNames.add(uniqueName);
    result.push(uniqueName === node.name ? node : ({ ...node, name: uniqueName } as ParsedNode));
  }
  return result;
}

export function getNodeOriginName(node: ParsedNode): string {
  const record = node as unknown as Record<string, unknown>;
  if (typeof record[ORIGIN_NAME_KEY] === "string" && record[ORIGIN_NAME_KEY].trim()) {
    return String(record[ORIGIN_NAME_KEY]);
  }
  return node.name;
}

export function normalizeNodeOriginName(node: ParsedNode): ParsedNode {
  const record = node as unknown as Record<string, unknown>;
  const origin = getNodeOriginName(node);
  return origin === record[ORIGIN_NAME_KEY]
    ? node
    : ({ ...record, [ORIGIN_NAME_KEY]: origin } as unknown as ParsedNode);
}

export function getNodeSourceIds(node: ParsedNode): string[] {
  const record = node as unknown as Record<string, unknown>;
  const raw = record[SOURCE_IDS_KEY];
  if (!Array.isArray(raw)) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function withNodeSourceId(node: ParsedNode, sourceId: string): ParsedNode {
  const sid = (sourceId || "").trim();
  if (!sid) return node;

  const record = node as unknown as Record<string, unknown>;
  const originName =
    typeof record[ORIGIN_NAME_KEY] === "string" && String(record[ORIGIN_NAME_KEY]).trim()
      ? String(record[ORIGIN_NAME_KEY])
      : node.name;

  const currentSourceIds = getNodeSourceIds(node);
  const nextSourceIds = currentSourceIds.includes(sid) ? currentSourceIds : [...currentSourceIds, sid];

  return ({
    ...record,
    [ORIGIN_NAME_KEY]: originName,
    [SOURCE_IDS_KEY]: nextSourceIds,
  } as unknown as ParsedNode);
}

export function withoutNodeSourceIds(node: ParsedNode, removedSourceIds: Set<string>): ParsedNode | null {
  const sourceIds = getNodeSourceIds(node);
  if (sourceIds.length === 0) return node;

  const nextSourceIds = sourceIds.filter((id) => !removedSourceIds.has(id));
  if (nextSourceIds.length === sourceIds.length) return node;
  if (nextSourceIds.length === 0) return null;

  const record = node as unknown as Record<string, unknown>;
  return ({ ...record, [SOURCE_IDS_KEY]: nextSourceIds } as unknown as ParsedNode);
}

export function keepOnlyValidNodeSourceIds(node: ParsedNode, validSourceIds: Set<string>): ParsedNode | null {
  const sourceIds = getNodeSourceIds(node);
  if (sourceIds.length === 0) return node;

  const nextSourceIds = sourceIds.filter((id) => validSourceIds.has(id));
  if (nextSourceIds.length === 0) return null;
  if (nextSourceIds.length === sourceIds.length) return node;

  const record = node as unknown as Record<string, unknown>;
  return ({ ...record, [SOURCE_IDS_KEY]: nextSourceIds } as unknown as ParsedNode);
}

export function getNodeNote(node: ParsedNode): string {
  const record = node as unknown as Record<string, unknown>;
  return typeof record[NODE_NOTE_KEY] === "string" ? String(record[NODE_NOTE_KEY]).trim() : "";
}

/** 设置/清空节点备注；备注为空时移除字段，避免留下空值。 */
export function withNodeNote(node: ParsedNode, note: string | null | undefined): ParsedNode {
  const record = node as unknown as Record<string, unknown>;
  const trimmed = typeof note === "string" ? note.trim() : "";
  if (!trimmed) {
    if (!(NODE_NOTE_KEY in record)) return node;
    const { [NODE_NOTE_KEY]: _removed, ...rest } = record;
    return rest as unknown as ParsedNode;
  }
  if (record[NODE_NOTE_KEY] === trimmed) return node;
  return ({ ...record, [NODE_NOTE_KEY]: trimmed } as unknown as ParsedNode);
}
