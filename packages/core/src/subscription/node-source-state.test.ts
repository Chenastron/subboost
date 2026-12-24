import { describe, expect, it } from "vitest";
import type { ParsedNode } from "../types/node";
import {
  NODE_NOTE_KEY,
  ORIGIN_NAME_KEY,
  SOURCE_IDS_KEY,
  getNodeNote,
  getNodeOriginName,
  getNodeSourceIds,
  keepOnlyValidNodeSourceIds,
  makeUniqueName,
  normalizeNodeOriginName,
  withNodeNote,
  withNodeSourceId,
  withUniqueNodeNames,
  withoutNodeSourceIds,
} from "./node-source-state";

function node(name: string, patch: Record<string, unknown> = {}): ParsedNode {
  return {
    name,
    type: "ss",
    server: "ss.example.com",
    port: 8388,
    cipher: "aes-128-gcm",
    password: "secret",
    ...patch,
  } as ParsedNode;
}

describe("node source state helpers", () => {
  it("makes unique node names and preserves unchanged nodes by identity", () => {
    const used = new Set(["Node", "Node (2)", "未命名节点"]);
    expect(makeUniqueName(" Node ", used)).toBe("Node (3)");
    expect(makeUniqueName(" ", used)).toBe("未命名节点 (2)");

    const first = node("Fresh");
    const result = withUniqueNodeNames([first, node("Fresh"), node("")], new Set<string>());
    expect(result[0]).toBe(first);
    expect(result.map((item) => item.name)).toEqual(["Fresh", "Fresh (2)", "未命名节点"]);
  });

  it("normalizes origin names and source ids conservatively", () => {
    const sourceNode = node("Renamed", {
      [ORIGIN_NAME_KEY]: " Origin ",
      [SOURCE_IDS_KEY]: [" a ", "", "a", 1, "b"],
    });

    expect(getNodeOriginName(sourceNode)).toBe(" Origin ");
    expect(getNodeOriginName(node("Plain", { [ORIGIN_NAME_KEY]: " " }))).toBe("Plain");
    expect(normalizeNodeOriginName(sourceNode)).toBe(sourceNode);
    expect(normalizeNodeOriginName(node("Plain"))).toMatchObject({
      [ORIGIN_NAME_KEY]: "Plain",
    });
    expect(getNodeSourceIds(sourceNode)).toEqual(["a", "b"]);
    expect(getNodeSourceIds(node("Plain", { [SOURCE_IDS_KEY]: "bad" }))).toEqual([]);
  });

  it("adds, removes, and filters source ids without losing unrelated nodes", () => {
    const base = node("Node");
    expect(withNodeSourceId(base, " ")).toBe(base);

    const withA = withNodeSourceId(base, " source-a ");
    const withDuplicate = withNodeSourceId(withA, "source-a");
    const withB = withNodeSourceId(withA, "source-b");

    expect(getNodeSourceIds(withA)).toEqual(["source-a"]);
    expect(withDuplicate).toEqual(withA);
    expect(getNodeSourceIds(withB)).toEqual(["source-a", "source-b"]);
    expect(withoutNodeSourceIds(base, new Set(["source-a"]))).toBe(base);
    expect(withoutNodeSourceIds(withB, new Set(["source-c"]))).toBe(withB);
    expect(withoutNodeSourceIds(withB, new Set(["source-b"]))).toMatchObject({
      [SOURCE_IDS_KEY]: ["source-a"],
    });
    expect(withoutNodeSourceIds(withA, new Set(["source-a"]))).toBeNull();
    expect(keepOnlyValidNodeSourceIds(base, new Set(["source-a"]))).toBe(base);
    expect(keepOnlyValidNodeSourceIds(withB, new Set(["source-a", "source-b"]))).toBe(withB);
    expect(keepOnlyValidNodeSourceIds(withB, new Set(["source-b"]))).toMatchObject({
      [SOURCE_IDS_KEY]: ["source-b"],
    });
    expect(keepOnlyValidNodeSourceIds(withA, new Set(["source-b"]))).toBeNull();
  });

  it("sets, trims and clears node notes", () => {
    const base = node("Alpha");
    expect(getNodeNote(base)).toBe("");

    const noted = withNodeNote(base, "  看 Netflix 用  ");
    expect(getNodeNote(noted)).toBe("看 Netflix 用");
    expect(noted).toMatchObject({ [NODE_NOTE_KEY]: "看 Netflix 用" });
    expect(withNodeNote(noted, "看 Netflix 用")).toBe(noted);

    const cleared = withNodeNote(noted, "   ");
    expect(getNodeNote(cleared)).toBe("");
    expect(cleared).not.toHaveProperty(NODE_NOTE_KEY);
    expect(withNodeNote(cleared, null)).toBe(cleared);
  });
});
