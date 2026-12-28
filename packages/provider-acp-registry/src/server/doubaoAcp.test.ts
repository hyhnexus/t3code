import type { AcpAdapterFlavor } from "@t3tools/provider-acp/server/adapter";
import { describe, expect, it } from "vite-plus/test";

import {
  isDoubaoAcpAgent,
  isDoubaoPseudoThoughtText,
  makeDoubaoPseudoThoughtFilter,
} from "./doubaoAcp.ts";

type SessionNotification = Parameters<NonNullable<AcpAdapterFlavor["ignoreSessionUpdate"]>>[0];

const thought = (text: string, messageId?: string, sessionId = "s1"): SessionNotification =>
  ({
    sessionId,
    update: {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text },
      ...(messageId === undefined ? {} : { messageId }),
    },
  }) as SessionNotification;

describe("isDoubaoAcpAgent", () => {
  it("recognizes direct binaries, registry ids, quoted args, and node wrappers", () => {
    expect(isDoubaoAcpAgent({ source: "local", agentId: "", commandPath: "C:\\tools\\doubao.exe", commandArgs: ["acp", "serve"] })).toBe(true);
    expect(isDoubaoAcpAgent({ source: "local", agentId: "", commandPath: "/usr/local/bin/doubao", commandArgs: ["acp", "serve"] })).toBe(true);
    expect(isDoubaoAcpAgent({
      source: "local",
      agentId: "",
      commandPath: "C:\\Program Files\\nodejs\\node.exe",
      commandArgs: ["C:\\wrapper\\Start-DoubaoAcp.mjs", "C:\\cli\\current\\doubao.exe"],
    })).toBe(true);
    expect(isDoubaoAcpAgent({
      source: "local",
      agentId: "",
      commandPath: "node",
      commandArgs: ["wrapper.mjs", "\"C:\\cli\\doubao.exe\""],
    })).toBe(true);
    expect(isDoubaoAcpAgent({ source: "registry", agentId: "doubao", commandPath: "", commandArgs: [] })).toBe(true);
  });

  it("does not match other agents or scripts that merely mention doubao in their filename", () => {
    expect(isDoubaoAcpAgent({ source: "local", agentId: "doubao", commandPath: "C:\\node\\node.exe", commandArgs: ["C:\\doubao-helper.js"] })).toBe(false);
    expect(isDoubaoAcpAgent({ source: "local", agentId: "", commandPath: "C:\\node\\node.exe", commandArgs: ["C:\\Start-DoubaoAcp.mjs"] })).toBe(false);
    expect(isDoubaoAcpAgent({ source: "registry", agentId: "kimi-code", commandPath: "", commandArgs: [] })).toBe(false);
  });
});

describe("makeDoubaoPseudoThoughtFilter", () => {
  it("drops real Doubao label, diff, and /1 result snapshot sequences", () => {
    const ignore = makeDoubaoPseudoThoughtFilter();
    expect(ignore(thought("Write file", "651:u1"))).toBe(true);
    expect(ignore(thought("\n--- /dev/null\n+++ b/file\n@@ -0,0 +1,1 @@\n+x", "651:u1"))).toBe(true);
    expect(ignore(thought("Write file C:\\work\\a.txt\nC:\\work\\a.txt\nDone.", "651:u1/1"))).toBe(true);
    expect(ignore(thought("Edit file", "p2"))).toBe(true);
    expect(ignore(thought("\n--- a\n+++ b\n+x", "p2"))).toBe(true);
    expect(ignore(thought("continuation diff hunk", "p2"))).toBe(true);
    expect(ignore(thought("Write file", "p3", "s1"))).toBe(true);
    expect(ignore(thought("\n--- a\n+++ b\n+x", "p3", "s1"))).toBe(true);
  });

  it("keeps genuine reasoning on candidate collision or cross-session reuse", () => {
    const ignore = makeDoubaoPseudoThoughtFilter();
    expect(ignore(thought("Write file", "shared-preview", "s1"))).toBe(true);
    expect(ignore(thought("Genuine reasoning in another session", "shared-preview", "s2"))).toBe(false);
    expect(ignore(thought("Write file", "cand", "s1"))).toBe(true);
    expect(ignore(thought(" is a tool we can explain.", "cand", "s1"))).toBe(false);
    expect(ignore(thought("More real reasoning", "cand", "s1"))).toBe(false);
    expect(ignore(thought("Write file", "rev", "s1"))).toBe(true);
    expect(ignore(thought("Genuine thought on rev/2", "rev/2", "s1"))).toBe(false);
    expect(ignore(thought("Let me think about the architecture.", "r1"))).toBe(false);
    expect(ignore(thought("Analysis of Write file diff\n--- a\n+++ b", "r2"))).toBe(false);
  });

  it("drops no-id pure diff and File operation diff snapshots without overmatching prose", () => {
    const ignore = makeDoubaoPseudoThoughtFilter();
    expect(ignore(thought("\n--- /dev/null\n+++ b/a\n+x"))).toBe(true);
    expect(isDoubaoPseudoThoughtText("File operation\n--- a\n+++ b\n+x")).toBe(true);
    expect(isDoubaoPseudoThoughtText("Write file is next in our plan:\nLet us inspect")).toBe(false);
    expect(
      ignore({
        sessionId: "s1",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc1",
          title: "Write file",
          kind: "edit",
          status: "in_progress",
        },
      } as unknown as SessionNotification),
    ).toBe(false);
  });
});
