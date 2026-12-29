import {describe, expect, it} from "bun:test";
import {nextTick, ref} from "vue";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {OwnerChat} from "../shared/contracts";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type {OwnerProvider} from "./owner-providers";
import {createSubchatBar} from "./subchat-bar";
import {agentCatalogs} from "./text";
import type {AgentT} from "./work-text";

function setup() {
    const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    const t: AgentT = boundText<typeof zhCN>(port, AGENT_TEXT_NAMESPACE);
    const sessionId = ref<string | null>("bot-lyra");
    const owner = ref<{plugin: string; id: string} | null>({plugin: "nbook.bots", id: "lyra"});
    const path = ref<readonly {id: string; title: string | null}[]>([]);
    const ctx = ref({
        session: {
            id: "bot-lyra",
            title: "星璃",
            identity: {name: "星璃"},
            profileName: "星璃",
            get path() {
                return path.value.length === 0 ? undefined : [...path.value];
            },
        },
    });
    const chats = ref<OwnerChat[]>([
        {id: "main", sessionId: "bot-lyra", main: true, title: null, at: 1, unread: 0, activity: "idle", unavailable: null},
        {id: "c1", sessionId: "bot-lyra.c1", main: false, title: "第二卷大纲", at: 2, unread: 0, activity: "idle", unavailable: null},
    ]);
    let followed = 0;
    const renamed: Array<{sessionId: string; title: string}> = [];
    const openedMain: string[] = [];
    let renameAnswer: {ok: true} | {ok: false; code: string} = {ok: true};

    const provider = {
        chatty: true,
        contacts: ref([{id: "lyra", name: "星璃", sessionId: "bot-lyra"}]),
        chats: {
            follow: () => {
                followed += 1;
                return () => {
                    followed -= 1;
                };
            },
            of: () => ({state: {kind: "ready" as const}, items: chats.value}),
        },
    } as unknown as OwnerProvider;

    const bar = createSubchatBar({
        host: {sessionId, owner, ctx} as never,
        providerOf: (plugin) => (plugin === "nbook.bots" ? provider : null),
        remote: {
            setTitle: async (rawInput: unknown) => {
                const input = rawInput as {sessionId: string; title: string};
                renamed.push({sessionId: input.sessionId, title: input.title});
                if (renameAnswer.ok) {
                    chats.value = chats.value.map((item) => (item.sessionId === input.sessionId ? {...item, title: input.title} : item));
                }
                return renameAnswer as never;
            },
        },
        openMainChat: (id) => openedMain.push(id),
        t,
        newId: () => "cmd-1",
    });

    return {
        bar,
        sessionId,
        owner,
        path,
        chats,
        renamed,
        openedMain,
        get followed() {
            return followed;
        },
        setRenameAnswer: (next: {ok: true} | {ok: false; code: string}) => {
            renameAnswer = next;
        },
    };
}

describe("createSubchatBar（C2 副聊天子栏）", () => {
    it("主聊天、普通会话与子代理会话不显示；切到副聊天显示所属 Bot、标题，支持回主聊天与就地改名", async () => {
        const w = setup();
        // 主聊天不出现
        expect(w.bar.view.value).toBeNull();
        expect(w.followed).toBe(0);

        // 切到副聊天：自动订阅聊天列表并露出标题与回主聊天能力
        w.sessionId.value = "bot-lyra.c1";
        await nextTick();
        expect(w.followed).toBe(1);
        expect(w.bar.view.value).toEqual({
            sessionId: "bot-lyra.c1",
            botName: "星璃",
            mainSessionId: "bot-lyra",
            title: "第二卷大纲",
            canRename: true,
            problem: null,
        });

        // 就地改名
        expect(await w.bar.rename("  残炉伏笔整理  ")).toBe(true);
        expect(w.renamed).toEqual([{sessionId: "bot-lyra.c1", title: "残炉伏笔整理"}]);
        expect(w.bar.view.value?.title).toBe("残炉伏笔整理");

        // 改名失败时显示错误
        w.setRenameAnswer({ok: false, code: "disconnected"});
        expect(await w.bar.rename("另一名称")).toBe(false);
        expect(w.bar.view.value?.problem).toContain("disconnected");

        // 点 Bot 名回主聊天
        w.bar.openMain();
        expect(w.openedMain).toEqual(["bot-lyra"]);

        // 切回主聊天：隐藏并释放订阅
        w.sessionId.value = "bot-lyra";
        await nextTick();
        expect(w.bar.view.value).toBeNull();
        expect(w.followed).toBe(0);

        // 子代理会话（带父路径）不显示副聊天栏
        w.path.value = [{id: "bot-lyra", title: "星璃"}];
        w.sessionId.value = "sub-1";
        await nextTick();
        expect(w.bar.view.value).toBeNull();

        w.bar.dispose();
    });
});
