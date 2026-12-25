/**
 * 长会话打开的性能样本（#276）：合成的数据，不读用户的会话。
 *
 * 用法（应用包目录）：
 * - bun scripts/perf/chat-history.ts measure：量服务端分页，旧做法与现在的对照。
 * - bun scripts/perf/chat-history.ts seed <测试状态根> [回合数，缺省 400]：写一段长会话，给 `e2e/agent-history.e2e.ts` 在真实浏览器里量。
 */
import {mkdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {randomUUID} from "node:crypto";

import {createJsonlStore, defineProfile} from "@notnotype/nb-harness/kernel";
import type {JsonValue, LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";

import {logItem, PAGE_BYTES, pageOf, pageOfItems} from "nbook/plugins/agent/backend/frames";
import {MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

const paragraph = (index: number): string => `第 ${String(index)} 项合成审计记录：**核对金额与凭证**，保留每次更改的来由。\n\n`;

async function seed(stateRoot: string, turns: number): Promise<void> {
    const profile = defineProfile({id: MAIN_PROFILE, version: "1", name: "性能样本", description: "合成样本", system: "测试", tools: {required: []}});
    await using session = await createTestSession({profile});
    session.model.script("样本回复");
    await session.say("样本问题");
    const all = (await session.raw.log({afterSeq: 0})).events;
    const template = (await session.raw.path()).filter((event) => event.type !== "sessionCreated");
    const events: LogEvent[] = [];
    let parent: string | null = null;
    const at = Date.now() - turns * 1000;
    for (const event of all.filter((item) => ["sessionCreated", "profileChanged", "wakeGate"].includes(item.type))) {
        events.push({...event, seq: events.length + 1, at});
        if (event.scope === "path") parent = event.id;
    }
    for (let turn = 0; turn < turns; turn += 1) {
        for (let index = 0; index < template.length; index += 1) {
            const original = template[index]!;
            const data = {...original.data as Record<string, JsonValue>};
            if ("runId" in data) data.runId = `run-${String(turn)}`;
            if ("turnId" in data) data.turnId = `turn-${String(turn)}`;
            if ("request" in data) data.request = turn + 1;
            if (original.type === "input") data.text = `合成问题 ${String(turn)}`;
            if (original.type === "assistant") data.content = [{kind: "text", text: `合成回复 ${String(turn)}\n\n${Array.from({length: 100}, (_, part) => paragraph(part)).join("")}`}];
            const event = {...original, id: `t${String(turn)}-${String(index)}`, seq: events.length + 1, parent, at: at + turn * 1000, data} as LogEvent;
            events.push(event);
            parent = event.id;
        }
    }
    const last = events.at(-1)!;
    events.push({...last, id: "sample-title", seq: last.seq + 1, scope: "session", parent: null, type: "titleChanged", data: {title: "长对话性能样本"}} as LogEvent);
    const project = randomUUID();
    const projectRoot = resolve(stateRoot, "..", "book");
    const header = {...(await session.raw.snapshot()).header, id: "perf-chat-history", createdAt: at, project};
    await mkdir(stateRoot, {recursive: true});
    await mkdir(join(projectRoot, ".nbook"), {recursive: true});
    await mkdir(join(projectRoot, "notes"), {recursive: true});
    await writeFile(join(projectRoot, ".nbook", "project.json"), JSON.stringify({schema: 1, id: project}));
    await writeFile(join(projectRoot, "notes", "sample.md"), "# 合成性能样本\n");
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: project, name: "book", path: projectRoot}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings("http://127.0.0.1:9"), "nbook.network/catalogAutoUpdate": false}));
    const store = createJsonlStore({root: join(stateRoot, "agent", "sessions")});
    const created = await store.create(header, events);
    if (!created.ok) throw new Error(`sample create failed: ${created.code}`);
    await store.close(created.value);
    console.log(JSON.stringify({schema: 1, sessionId: header.id, turns, events: events.length, bytes: Buffer.byteLength(JSON.stringify(events)), stateRoot}));
}

/**
 * 服务端取路径的耗时：旧做法（`path`：每页都从叶子走到根、投影整段剩余再按字节截）与现在的（`pathPage`：从上一页停下的
 * 地方往回走，只投影放得进这一页的），各取完整条路径，另记第一页。
 */
function measure(): void {
    const events = Array.from({length: 2000}, (_, n) => ({id: `e${String(n)}`, seq: n + 1, at: 0, parent: n === 0 ? null : `e${String(n - 1)}`, scope: "path", kind: "conv", type: "assistant", version: 1, source: "kernel", data: {text: "中".repeat(2730)}}) as LogEvent);
    const byId = new Map(events.map((event) => [event.id, event]));
    const leaf = events.at(-1)!.id;
    const back = (from: string | null, limit: number): LogEvent[] => {
        const found: LogEvent[] = [];
        for (let next = from; next !== null && found.length < limit;) {
            const event = byId.get(next)!;
            found.push(event);
            next = event.parent;
        }
        return found;
    };
    const forward = (at: number | null): number | null => {
        const from = at ?? 0;
        const {items} = pageOf(back(leaf, Infinity).reverse().slice(from).map(logItem));
        return from + items.length < events.length ? from + items.length : null;
    };
    const backward = (at: string | null): string | null => {
        const page = back(at ?? leaf, at === null ? 128 : 1000);
        return page[pageOfItems(page).items.length - 1]!.parent;
    };
    const timing = <T>(read: (at: T | null) => T | null) => {
        const samples = Array.from({length: 6}, () => {
            const started = performance.now();
            let at = read(null);
            const firstMs = performance.now() - started;
            let pages = 1;
            for (; at !== null; pages += 1) at = read(at);
            return {firstMs: Math.round(firstMs), allMs: Math.round(performance.now() - started), pages};
        });
        // 第一次带着预热，不算。
        return samples.slice(1);
    };
    console.log(JSON.stringify({schema: 1, events: events.length, eventBytes: Buffer.byteLength(JSON.stringify(events[0])), pageBytes: PAGE_BYTES, path: timing(forward), pathPage: timing(backward)}));
}

const [mode, directory, count] = process.argv.slice(2);
if (mode === "measure") measure();
else if (mode === "seed" && directory !== undefined && /^\d+$/u.test(count ?? "400") && Number(count ?? 400) > 0) await seed(resolve(directory), Number(count ?? 400));
else throw new Error("usage: chat-history.ts measure | seed <test-state-root> [turns]");
