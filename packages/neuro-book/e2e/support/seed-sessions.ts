/**
 * 在状态根里批量造会话（`files-explorer-sessions.e2e.ts` 的分批、范围与“第 200 个之后”几例用）；由 Bun 跑：
 *
 *   bun e2e/support/seed-sessions.ts <规格文件>
 *
 * 经界面一个个建会话太慢，也造不出指定的活动时间。这里用产品自己的会话存储（`createJsonlStore`）写日志与索引，与服务端
 * 建会话落盘的是同一份格式；存储用 `bun:ffi` 拿文件锁，Playwright 的 Node 进程里导不进来，所以单独起一个 Bun。
 * 要在服务端启动之前跑：它启动时扫一次索引。
 */

import {readFile} from "node:fs/promises";

import {createJsonlStore} from "@notnotype/nb-harness/kernel";
import type {LogEvent, SessionHeader} from "@notnotype/nb-harness/kernel/contracts";

export interface SeededSession {
    readonly id: string;
    readonly title: string;
    readonly description?: string;
    /** 作品 id（`projects.json` 里的那个）。 */
    readonly project: string;
    /** 建会话与最后活动的时刻（毫秒）。 */
    readonly at: number;
    readonly archived?: boolean;
    readonly background?: boolean;
    /** 子会话：父会话的 id。 */
    readonly parent?: string;
    /** 归某个插件常驻持有。 */
    readonly owned?: boolean;
}

export interface SeedSpec {
    /** `<状态根>/agent/sessions`。 */
    readonly root: string;
    readonly sessions: readonly SeededSession[];
}

function eventsOf(session: SeededSession): LogEvent[] {
    const specs: readonly {type: string; scope: "path" | "session"; data: unknown}[] = [
        {type: "sessionCreated", scope: "path", data: {initial: {}}},
        {type: "titleChanged", scope: "session", data: {title: session.title, by: "user"}},
        ...(session.description === undefined ? [] : [{type: "descriptionChanged", scope: "session" as const, data: {description: session.description}}]),
        ...(session.archived === true ? [{type: "archived", scope: "session" as const, data: {archived: true}}] : []),
    ];
    return specs.map((spec, index) => ({
        id: `e${String(index + 1)}`,
        seq: index + 1,
        at: session.at,
        parent: null,
        scope: spec.scope,
        kind: "ctrl",
        type: spec.type,
        version: 1,
        source: "kernel",
        data: spec.data,
    }) as LogEvent);
}

async function seed(spec: SeedSpec): Promise<void> {
    const store = createJsonlStore({root: spec.root});
    for (const session of spec.sessions) {
        const header: SessionHeader = {
            format: 1,
            id: session.id,
            createdAt: session.at,
            profile: "nbook.agent.main",
            project: session.project,
            questions: "user",
            ...(session.background === true ? {background: true as const} : {}),
            ...(session.parent === undefined ? {} : {caller: {kind: "session" as const, id: session.parent, callId: "seeded"}}),
            ...(session.owned === true ? {owner: {plugin: "test.owner", id: "seeded"}} : {}),
        };
        const created = await store.create(header, eventsOf(session));
        if (!created.ok) throw new Error(`造会话 ${session.id} 失败：${created.code}`);
        await store.close(created.value);
    }
}

if (import.meta.main) {
    await seed(JSON.parse(await readFile(process.argv[2]!, "utf8")) as SeedSpec);
}
