import { describe, expect, it } from "vitest";
import { SUBSCRIPTION_IMPORT_USER_AGENTS } from "./user-agents";

describe("SUBSCRIPTION_IMPORT_USER_AGENTS", () => {
  it("matches the default order and content of commit 5d70028", () => {
    expect(SUBSCRIPTION_IMPORT_USER_AGENTS).toEqual([
      "v2rayN/7.20.4",
      "mihomo/1.19.24",
      "clash-verge/v2.5.2",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    ]);
  });
});
