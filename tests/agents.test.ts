import { describe, expect, test } from "bun:test";
import { connect, disconnect, isConnected } from "../src/cli/claude";
import { Agents, describeTool, fromClaude, fromOpenCode } from "../src/core/agents";

const T0 = Date.parse("2026-12-13T12:00:00Z");
const hook = (hook_event_name: string, extra: object = {}) =>
  fromClaude({ session_id: "a", cwd: "/home/me/shop", transcript_path: "/t.jsonl", hook_event_name, ...extra }, 42)!;
const tool = (tool_name: string, file_path: string, id = "1", extra: object = {}) =>
  hook("PreToolUse", { tool_name, tool_input: { file_path }, tool_use_id: id, ...extra });
const done = (id = "1") => hook("PostToolUse", { tool_use_id: id });

describe("agents", () => {
  test("show the file in hand, then thinking, then nothing", () => {
    const agents = new Agents();
    agents.handle(hook("SessionStart", { source: "startup" }), T0);
    expect(agents.view(T0)).toBeNull();
    agents.handle(hook("UserPromptSubmit"), T0);
    expect(agents.view(T0)?.label).toBe("Thinking…");
    agents.handle(tool("Read", "/home/me/shop/src/index.ts"), T0 + 10);
    expect(agents.view(T0 + 60_000)).toEqual({ agent: "claude", label: "Read index.ts", asks: false, paused: false, since: T0 });
    agents.handle(done(), T0 + 100);
    expect(agents.view(T0 + 200)?.label).toBe("Read index.ts");
    expect(agents.view(T0 + 5000)?.label).toBe("Thinking…");
    expect(agents.handle(hook("Stop"), T0 + 6000)).toEqual({ agent: "claude", kind: "done", project: "shop" });
    expect(agents.view(T0 + 6000)).toBeNull();
  });

  test("late news and helpers do not wake a finished agent", () => {
    const agents = new Agents();
    agents.handle(hook("UserPromptSubmit"), T0);
    agents.handle(tool("Read", "a.ts"), T0);
    agents.handle(hook("Stop"), T0);
    agents.handle(done(), T0);
    agents.handle(tool("Read", "b.ts", "2", { agent_id: "helper" }), T0);
    expect(agents.view(T0)).toBeNull();
  });

  test("asks once, and goes on after the answer", () => {
    const agents = new Agents();
    agents.handle(hook("UserPromptSubmit"), T0);
    agents.handle(tool("Write", "Hello.tsx"), T0);
    const asks = hook("Notification", { notification_type: "permission_prompt" });
    expect(agents.handle(asks, T0)?.kind).toBe("asks");
    expect(agents.handle(asks, T0)).toBeNull();
    expect(agents.view(T0)?.asks).toBe(true);
    agents.handle(done(), T0);
    expect(agents.view(T0)).toMatchObject({ asks: false, label: "Write Hello.tsx" });
    expect(agents.handle(tool("AskUserQuestion", "", "2"), T0)?.kind).toBe("asks");
  });

  test("killed and interrupted agents are noticed", () => {
    const line = (at: number) => `half a line"}\n${JSON.stringify({ type: "user", timestamp: new Date(at).toISOString(), message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } })}\n{"type":"other"}\n`;
    const agents = new Agents();
    agents.handle(hook("UserPromptSubmit"), T0);
    agents.check(() => true, () => line(T0 - 5000)); // an older one
    expect(agents.view(T0)).not.toBeNull();
    agents.check(() => true, () => line(T0 + 5000));
    expect(agents.view(T0)).toBeNull();
    agents.handle(hook("UserPromptSubmit"), T0);
    agents.check((pid) => pid !== 42, () => "");
    expect(agents.view(T0)).toBeNull();
  });

  test("labels", () => {
    expect(describeTool("Bash", { command: "TOKEN=secret curl x" })).toBe("Run command");
    expect(describeTool("Bash", { command: "/usr/bin/git push" })).toBe("Run git");
    expect(describeTool("Bash", { command: "ls", description: "List files" })).toBe("List files");
    expect(describeTool("WebFetch", { url: "https://me:pw@bun.sh/docs" })).toBe("Fetch bun.sh");
    expect(describeTool("mcp__notion__get_page", {})).toBe("notion get page");
    expect(describeTool("Grep", { pattern: "x".repeat(200) })).toHaveLength(60);
    expect(fromClaude({ hook_event_name: "PreCompact", session_id: "a" }, 1)).toBeNull();
    expect(fromClaude(null, 1)).toBeNull();
  });
});

test("connecting Claude Code leaves everything else alone", () => {
  const mine = { hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] }, theme: "dark" };
  const on = connect(mine, "/usr/bin/bun-island");
  expect(isConnected(mine)).toBe(false);
  expect(isConnected(on)).toBe(true);
  expect(connect(on, "/usr/bin/bun-island")).toEqual(on);
  expect((on.hooks as Record<string, unknown[]>).Stop).toHaveLength(2);
  expect(JSON.stringify(disconnect(on))).toBe(JSON.stringify(mine));
  expect(disconnect(connect({ theme: "dark" }, "/x"))).toEqual({ theme: "dark" });
  expect(() => connect({ hooks: 5 }, "/x")).toThrow();
});

test("OpenCode", () => {
  const agents = new Agents();
  const tell = (type: string, extra: object = {}) => {
    const event = fromOpenCode({ type, session: "s", cwd: "/home/me/shop", pid: 7, ...extra });
    return event && agents.handle(event, T0);
  };
  const label = () => agents.view(T0)?.label;
  tell("session.execution.started");
  tell("session.tool.called", { id: "1", tool: "write", input: { path: "/a/Hello.tsx" } });
  expect(agents.view(T0)).toEqual({ agent: "opencode", label: "Write Hello.tsx", asks: false, paused: false, since: T0 });
  expect(tell("permission.asked")).toEqual({ agent: "opencode", kind: "asks", project: "shop" });
  expect(label()).toBe("OpenCode needs you");
  tell("permission.replied");
  expect(label()).toBe("Write Hello.tsx");
  // A helper shows its work, but its end is not the end.
  tell("session.tool.called", { id: "2", tool: "read", input: { path: "b.ts" }, helper: true });
  expect(label()).toBe("Read b.ts");
  expect(tell("session.execution.succeeded", { helper: true })).toBeNull();
  expect(label()).toBe("Read b.ts");
  tell("session.tool.called", { id: "3", tool: "question", input: {} });
  expect(tell("form.created")).toBeNull(); // the same question again
  tell("form.replied");
  expect(agents.view(T0)?.asks).toBe(false);
  expect(tell("session.execution.failed")?.kind).toBe("failed");
  expect(label()).toBeUndefined();
  expect(fromOpenCode({ type: "constructor", session: "s" })).toBeNull();
});

test("the details outlive the agent", () => {
  const agents = new Agents();
  expect(agents.detail(T0)).toBeNull();
  agents.handle(hook("UserPromptSubmit"), T0);
  agents.handle(tool("Read", "a.ts", "1"), T0 + 1000);
  agents.handle(done("1"), T0 + 1100);
  agents.handle(tool("Write", "b.ts", "2"), T0 + 2000);
  expect(agents.detail(T0 + 2000)).toMatchObject({ label: "Write b.ts", project: "shop", status: "working", steps: [{ label: "Read a.ts", at: T0 + 1000 }], others: [] });
  agents.handle(fromOpenCode({ type: "session.execution.started", session: "o", cwd: "/x/site" })!, T0 + 3000);
  expect(agents.detail(T0 + 3000)).toMatchObject({ agent: "opencode", others: [{ agent: "claude", project: "shop" }] });
  agents.handle(fromOpenCode({ type: "session.execution.interrupted", session: "o" })!, T0 + 3500);
  agents.handle(hook("Stop"), T0 + 4000);
  agents.handle(hook("SessionEnd"), T0 + 4500);
  expect(agents.detail(T0 + 5000)?.agent).toBe("claude"); // the last to finish
  agents.handle(hook("UserPromptSubmit"), T0 + 5000);
  agents.handle(hook("Stop"), T0 + 6000);
  agents.handle(hook("SessionEnd"), T0 + 6500);
  expect(agents.detail(T0 + 9000)).toMatchObject({ agent: "claude", status: "idle", outcome: "done", until: T0 + 6000 });
  expect(agents.leads(T0 + 7000)).toBe(true);
  expect(agents.leads(T0 + 60_000)).toBe(false);
});

test("a paused agent can be told to go on", () => {
  const agents = new Agents();
  agents.handle(hook("UserPromptSubmit"), T0);
  agents.handle({ ...hook("UserPromptSubmit"), kind: "resumable" }, T0);
  expect(agents.resume(T0)).toBeNull(); // it is working
  agents.handle(hook("Interrupt"), T0 + 1000);
  expect(agents.view(T0 + 2000)).toMatchObject({ label: "Claude paused", paused: true });
  expect(agents.leads(T0 + 2000)).toBe(true);
  expect(agents.detail(T0 + 2000)?.resume).toBe("ready");
  expect(agents.resume(T0 + 2000)).toBe("a");
  expect(agents.detail(T0 + 2100)?.resume).toBe("told");
  expect(agents.detail(T0 + 20_000)?.resume).toBe("ready"); // it did not
  agents.handle(hook("UserPromptSubmit"), T0 + 21_000);
  expect(agents.detail(T0 + 21_000)).toMatchObject({ resume: "no", status: "working" });
  agents.handle(hook("Interrupt"), T0 + 22_000);
  expect(agents.view(T0 + 600_000)).toBeNull(); // makes room, but its page still offers it
  expect(agents.detail(T0 + 600_000)?.resume).toBe("ready");
  agents.handle(hook("SessionEnd"), T0 + 600_000);
  expect(agents.detail(T0 + 600_000)?.resume).toBe("no");
  expect(agents.resume(T0 + 600_000)).toBeNull();
});
