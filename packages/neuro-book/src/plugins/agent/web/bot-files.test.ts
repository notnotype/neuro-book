import {describe, expect, it} from "bun:test";
import {nextTick, ref} from "vue";

import type {DirectoryEntry, WatchMessage} from "nbook/plugins/files/shared/contracts";

import {createBotFiles} from "./bot-files";
import type {OwnerProvider} from "./owner-providers";
import {agentCatalogs} from "./text";
import {testTextPort} from "nbook/shared/testing/text-port";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type zhCN from "../locales/zh-CN.json";
import {boundText} from "nbook/shared/use-plugin-text";
import type {AgentT} from "./work-text";

const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i += 1) await nextTick();
};

function setup() {
    const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    const t: AgentT = boundText<typeof zhCN>(port, AGENT_TEXT_NAMESPACE);
    const sessionId = ref<string | null>("bot-lyra");
    const owner = ref<{plugin: string; id: string} | null>({plugin: "nbook.bots", id: "lyra"});
    const folders = new Map<string, DirectoryEntry[]>([
        ["bots://lyra/memory", [{name: "偏好.md", kind: "file"}, {name: "伏笔.md", kind: "file"}]],
    ]);
    const contents = new Map<string, string>([
        ["bots://lyra/persona.md", "我是星璃。"],
        ["bots://lyra/memory/偏好.md", "喜欢清淡叙事。"],
        ["bots://lyra/memory/伏笔.md", "残炉的铁印。"],
    ]);
    const watchers = new Set<(message: WatchMessage) => void>();
    const opened: string[] = [];
    let readError: Error | null = null;

    const provider = {
        files: (id: string) => ({persona: `bots://${id}/persona.md`, memory: `bots://${id}`, memories: `bots://${id}/memory`}),
        reminders: () => [{id: "r1", text: "人设文件有提醒"}],
    } as unknown as OwnerProvider;

    const files = {
        list: async (address: string) => {
            const entries = folders.get(address);
            return entries === undefined ? {ok: false as const, code: "not-found"} : {ok: true as const, value: {entries}};
        },
        watch: (_unit: unknown, listener: (message: WatchMessage) => void) => {
            watchers.add(listener);
            return () => {
                watchers.delete(listener);
            };
        },
        read: async (address: string) => {
            if (readError !== null) throw readError;
            const text = contents.get(address);
            return text === undefined ? {ok: false as const, code: "not-found"} : {ok: true as const, value: {text}};
        },
    };

    const botFiles = createBotFiles({
        host: {sessionId, owner} as never,
        providerOf: (plugin) => (plugin === "nbook.bots" ? provider : null),
        files: files as never,
        t,
        openFile: (kind, address) => opened.push(`${kind}:${address}`),
    });

    return {
        botFiles,
        sessionId,
        owner,
        folders,
        contents,
        watchers,
        opened,
        setReadError: (error: Error | null) => {
            readError = error;
        },
    };
}

describe("createBotFiles（B6 与 C1 完整能力核验）", () => {
    it("承接人设编辑、记忆浏览与打开、目录定位（传 bots://<id> 根目录）与提醒点", async () => {
        const w = setup();
        expect(w.botFiles.available.value).toBe(true);
        expect(w.botFiles.attention.value).toBe(true);
        w.botFiles.show();
        await settle();

        expect(w.botFiles.view.value?.preview).toEqual({kind: "ready", text: "我是星璃。"});
        expect(w.botFiles.view.value?.memoriesState).toEqual({
            kind: "ready",
            files: [
                {kind: "memory-file", id: "偏好.md", name: "偏好.md", address: "bots://lyra/memory/偏好.md"},
                {kind: "memory-file", id: "伏笔.md", name: "伏笔.md", address: "bots://lyra/memory/伏笔.md"},
            ],
        });

        w.botFiles.openInEditor("persona", "bots://lyra/persona.md");
        w.botFiles.openInEditor("memory-file", "bots://lyra/memory/偏好.md");
        w.botFiles.revealFolder();
        // revealFolder 必须传 Bot 根目录 bots://lyra（即使 memory/ 未建也能展开）
        expect(w.opened).toEqual([
            "persona:bots://lyra/persona.md",
            "memory-file:bots://lyra/memory/偏好.md",
            "memory:bots://lyra",
        ]);
        w.botFiles.dispose();
    });

    it("B6：read 抛错时落入 failed 不永久卡 loading；编辑器保存触发变更后自动刷新；选中记忆被删除自动回落到人设说明", async () => {
        const w = setup();
        w.setReadError(new Error("boom-io"));
        w.botFiles.show();
        await settle();
        expect(w.botFiles.view.value?.preview).toEqual({kind: "failed", code: "boom-io"});

        // 恢复后重试成功
        w.setReadError(null);
        w.botFiles.retry();
        await settle();
        expect(w.botFiles.view.value?.preview).toEqual({kind: "ready", text: "我是星璃。"});

        // 选中记忆文件，外部改写保存后自动重读预览
        w.botFiles.select("bots://lyra/memory/伏笔.md");
        await settle();
        expect(w.botFiles.view.value?.preview).toEqual({kind: "ready", text: "残炉的铁印。"});

        w.contents.set("bots://lyra/memory/伏笔.md", "残炉的铁印（已修订）。");
        for (const listener of w.watchers) listener({kind: "batch", events: []} as never);
        await settle();
        expect(w.botFiles.view.value?.preview).toEqual({kind: "ready", text: "残炉的铁印（已修订）。"});

        // 删除当前选中的记忆文件：selectedAddress 回落到人设且预览刷新为人设正文
        w.folders.set("bots://lyra/memory", [{name: "偏好.md", kind: "file"}]);
        w.contents.delete("bots://lyra/memory/伏笔.md");
        for (const listener of w.watchers) listener({kind: "resync"} as never);
        await settle();
        expect(w.botFiles.view.value?.selectedAddress).toBe("bots://lyra/persona.md");
        expect(w.botFiles.view.value?.preview).toEqual({kind: "ready", text: "我是星璃。"});
        w.botFiles.dispose();
    });
});
