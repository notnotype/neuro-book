import {describe, expect, it} from "bun:test";
import {ref} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type zhCN from "../locales/zh-CN.json";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import {createBotFiles} from "./bot-files";
import type {BotFileEntry, BotFilesDeps} from "./bot-files";
import {excerptOf, snippetOf, splitMatches, wordsOf} from "./bot-files-text";
import {createMemoryFiles} from "./components/showcase-files";
import type {OwnerProvider} from "./owner-providers";
import {agentCatalogs} from "./text";
import type {AgentT} from "./work-text";

const PERSONA = "bots://lyra/persona.md";
const FORESHADOW = "bots://lyra/memory/伏笔.md";
const TASTE = "bots://lyra/memory/偏好.md";
const NOW = new Date(2026, 11, 28, 10, 30).getTime();
const YESTERDAY = NOW - 24 * 3_600_000;

function setup(options: {readonly persona?: string | null; readonly files?: Partial<BotFilesDeps["files"]>} = {}) {
    const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    const t: AgentT = boundText<typeof zhCN>(port, AGENT_TEXT_NAMESPACE);
    const sessionId = ref<string | null>("bot-lyra");
    const owner = ref<{plugin: string; id: string} | null>({plugin: "nbook.bots", id: "lyra"});
    const disk = createMemoryFiles({
        ...(options.persona === null ? {} : {[PERSONA]: {text: options.persona ?? "我是星璃。", at: YESTERDAY}}),
        [TASTE]: {text: "喜欢清淡叙事。", at: YESTERDAY},
        [FORESHADOW]: {text: "# 伏笔\n\n残炉的**铁印**。", at: YESTERDAY},
        "bots://lyra/memory/草图.png": {text: "", at: YESTERDAY},
        "bots://mira/persona.md": {text: "我是米拉。", at: YESTERDAY},
    }, () => NOW);
    const opened: string[] = [];
    let expire: (() => void) | null = null;
    const provider = {
        contacts: ref([{id: "lyra", name: "星璃", avatar: "/lyra.webp"}, {id: "mira", name: "米拉"}]),
        files: (id: string) => ({persona: `bots://${id}/persona.md`, memory: `bots://${id}`, memories: `bots://${id}/memory`}),
        reminders: () => [{id: "r1", text: "人设文件有提醒"}],
    } as unknown as OwnerProvider;
    const botFiles = createBotFiles({
        host: {sessionId, owner} as never,
        providerOf: (plugin) => (plugin === "nbook.bots" ? provider : null),
        files: {...disk, ...options.files},
        t,
        locale: () => "zh-CN",
        now: () => NOW,
        later: (run) => {
            expire = run;
            return () => {
                expire = null;
            };
        },
        openFile: (kind, address) => opened.push(`${kind}:${address}`),
    });
    const view = () => botFiles.view.value!;
    const memories = (): readonly BotFileEntry[] => {
        const state = view().memoriesState;
        return state.kind === "ready" ? state.files : [];
    };
    const memory = (id: string): BotFileEntry | undefined => memories().find((file) => file.id === id);
    const ready = async (): Promise<void> => {
        await waitUntil("目录与每一份都读完", () => memories().length > 0 && [view().persona, ...memories()].every((file) => file.content.kind !== "loading"));
    };
    const show = async (): Promise<void> => {
        botFiles.show();
        await ready();
    };
    const editing = async (address: string, text: string): Promise<void> => {
        await botFiles.handle({type: "open", address});
        await botFiles.handle({type: "edit"});
        await botFiles.handle({type: "input", text});
    };
    return {botFiles, sessionId, owner, disk, opened, view, memory, memories, show, ready, editing, expire: () => expire?.()};
}

describe("记忆与文件：读与目录", () => {
    it("列出人设与每篇 Markdown 记忆，带摘要、字数与修改时间；不列别的文件；打开与定位交给宿主", async () => {
        const w = setup();
        expect(w.botFiles.attention.value).toBe(true);
        await w.show();
        expect(w.view().bot).toEqual({name: "星璃", avatar: "/lyra.webp"});
        expect(w.view().persona.content).toMatchObject({kind: "ready", text: "我是星璃。", updated: "昨天"});
        expect(w.memories().map((file) => [file.title, file.path])).toEqual([["偏好", "memory/偏好.md"], ["伏笔", "memory/伏笔.md"]]);
        expect(w.memory("伏笔.md")!.content).toMatchObject({kind: "ready", excerpt: "残炉的铁印。"});

        await w.botFiles.handle({type: "openInEditor", kind: "memory-file", address: TASTE});
        await w.botFiles.handle({type: "reveal"});
        expect(w.opened).toEqual([`memory-file:${TASTE}`, "memory:bots://lyra"]);
        w.botFiles.dispose();
    });

    it("读抛错时写失败，重试后读到；别处改了自动换上；开着的那篇被删了回到目录", async () => {
        let broken = true;
        const w = setup();
        const files = setup({files: {read: async (address, options) => {
            if (broken) throw new Error("boom-io");
            return w.disk.read(address, options);
        }}});
        await files.show();
        expect(files.view().persona.content).toEqual({kind: "failed", code: "boom-io"});
        broken = false;
        await files.botFiles.handle({type: "retry"});
        await waitUntil("重试后读到人设", () => files.view().persona.content.kind === "ready");
        files.botFiles.dispose();

        await w.show();
        await w.botFiles.handle({type: "open", address: FORESHADOW});
        w.disk.change(FORESHADOW, "铁印已回收。");
        await waitUntil("换成新正文", () => {
            const content = w.view().open?.content;
            return content?.kind === "ready" && content.text === "铁印已回收。";
        });
        w.disk.change(FORESHADOW, null);
        await waitUntil("回到目录", () => w.view().open === null);
        w.botFiles.dispose();
    });
});

describe("记忆与文件：就地编辑", () => {
    it("保存落盘，正文、摘要、时间与“已保存”一起换；到时收起", async () => {
        const w = setup();
        await w.show();
        await w.editing(FORESHADOW, "第四声铜铃。");
        expect(w.view().edit).toMatchObject({dirty: true, saving: false});
        await w.botFiles.handle({type: "save"});
        expect(w.disk.text(FORESHADOW)).toBe("第四声铜铃。");
        expect(w.view().edit).toBeNull();
        expect(w.memory("伏笔.md")!.content).toMatchObject({text: "第四声铜铃。", excerpt: "第四声铜铃。", updated: "10:30"});
        expect(w.view().saved).toBe(FORESHADOW);
        w.expire();
        expect(w.view().saved).toBeNull();
        w.botFiles.dispose();
    });

    it("只能改人设与目录里列着的 Markdown：路径穿越、绝对路径、别的 Bot、别的扩展名都打不开也写不进", async () => {
        const w = setup();
        await w.show();
        const before = w.disk.text("bots://mira/persona.md");
        for (const address of ["bots://lyra/../mira/persona.md", "bots://lyra/memory/../../mira/persona.md", "/etc/passwd", "bots://mira/persona.md", "bots://lyra/memory/草图.png", "bots://lyra/avatar.webp"]) {
            await w.editing(address, "越权");
            await w.botFiles.handle({type: "save"});
            expect([address, w.view().open, w.view().edit]).toEqual([address, null, null]);
        }
        expect(w.disk.text("bots://mira/persona.md")).toBe(before!);
        expect(w.disk.text("bots://lyra/memory/草图.png")).toBe("");
        w.botFiles.dispose();
    });

    it("编辑期间别处改过：不覆盖、字还在，选用自己的才盖上去", async () => {
        const w = setup();
        await w.show();
        await w.editing(TASTE, "我写的");
        w.disk.change(TASTE, "别处写的");
        await w.botFiles.handle({type: "save"});
        expect(w.disk.text(TASTE)).toBe("别处写的");
        expect(w.view().edit).toMatchObject({text: "我写的", saving: false, problem: {conflict: true}});
        await w.botFiles.handle({type: "save", overwrite: true});
        expect(w.disk.text(TASTE)).toBe("我写的");
        expect(w.view().edit).toBeNull();
        w.botFiles.dispose();
    });

    it("写失败留在编辑里并写明原因；写着的时候再按保存不发第二次", async () => {
        const gate = Promise.withResolvers<void>();
        let writes = 0;
        const w = setup({files: {write: async () => {
            writes += 1;
            await gate.promise;
            return {ok: false, code: "permission-denied", detail: "permission-denied"};
        }}});
        await w.show();
        await w.editing(TASTE, "新的");
        const first = w.botFiles.handle({type: "save"});
        expect(w.view().edit!.saving).toBe(true);
        await w.botFiles.handle({type: "save"});
        await w.botFiles.handle({type: "input", text: "保存中改的"});
        await w.botFiles.handle({type: "open", address: null});
        gate.resolve();
        await first;
        expect(writes).toBe(1);
        expect(w.view().open?.address).toBe(TASTE);
        expect(w.view().edit).toMatchObject({text: "新的", saving: false, problem: {text: "这个位置不能写。", conflict: false}});
        w.botFiles.dispose();
    });

    it("有没保存的字要走时先问：留下、丢弃、保存各照选的来；没改过直接走", async () => {
        const w = setup();
        await w.show();
        await w.editing(TASTE, "改了");
        await w.botFiles.handle({type: "open", address: FORESHADOW});
        expect(w.view().open?.address).toBe(TASTE);
        expect(w.view().edit?.leaving).toBe(true);
        await w.botFiles.handle({type: "leave", choice: "stay"});
        expect(w.view().edit).toMatchObject({text: "改了", leaving: false});

        await w.botFiles.handle({type: "open", address: FORESHADOW});
        await w.botFiles.handle({type: "leave", choice: "save"});
        expect(w.view().open?.address).toBe(FORESHADOW);
        expect(w.disk.text(TASTE)).toBe("改了");

        await w.editing(FORESHADOW, "不要的");
        await w.botFiles.handle({type: "open", address: null});
        await w.botFiles.handle({type: "leave", choice: "discard"});
        expect(w.view().open).toBeNull();
        expect(w.disk.text(FORESHADOW)).toContain("残炉");

        await w.botFiles.handle({type: "open", address: TASTE});
        await w.botFiles.handle({type: "edit"});
        await w.botFiles.handle({type: "open", address: null});
        expect(w.view().open).toBeNull();
        w.botFiles.dispose();
    });

    it("换到另一位 Bot 再回来，没保存的字还在，目录里标出来", async () => {
        const w = setup();
        await w.show();
        await w.editing(TASTE, "写了一半");
        w.owner.value = {plugin: "nbook.bots", id: "mira"};
        expect(w.botFiles.shown.value).toBe(false);
        w.owner.value = {plugin: "nbook.bots", id: "lyra"};
        await w.show();
        expect(w.memory("偏好.md")!.unsaved).toBe(true);
        await w.botFiles.handle({type: "open", address: TASTE});
        expect(w.view().edit).toMatchObject({text: "写了一半", dirty: true});
        w.botFiles.dispose();
    });

    it("没写过人设：写第一份时建出文件；CRLF 的文件保存后仍是 CRLF", async () => {
        const w = setup({persona: null});
        await w.show();
        expect(w.view().persona.content).toEqual({kind: "missing"});
        await w.editing(PERSONA, "话少一点。");
        await w.botFiles.handle({type: "save"});
        expect(w.disk.text(PERSONA)).toBe("话少一点。");
        w.botFiles.dispose();

        const crlf = setup({persona: "一\r\n二\r\n"});
        await crlf.show();
        await crlf.botFiles.handle({type: "open", address: PERSONA});
        await crlf.botFiles.handle({type: "edit"});
        expect(crlf.view().edit).toMatchObject({text: "一\n二\n", dirty: false});
        await crlf.botFiles.handle({type: "input", text: "一\n三\n"});
        await crlf.botFiles.handle({type: "save"});
        expect(crlf.disk.text(PERSONA)).toBe("一\r\n三\r\n");
        crlf.botFiles.dispose();
    });
});

describe("记忆与文件：文字处理", () => {
    it("摘要与字数不含 frontmatter、标题与标记；检索能落到表格里的词", () => {
        const text = "---\npinned: true\n---\n# 词表\n\n- **断霜津**：第一卷\n\n| 避用 | 替换 |\n| --- | --- |\n| 港口物流 | 漕运 |\n";
        expect(excerptOf(text)).toBe("断霜津：第一卷");
        expect(wordsOf("---\npinned: true\n---\n断霜津")).toBe(3);
        expect(snippetOf(text, "漕运", "断霜津：第一卷")).toContain("漕运");
        expect(snippetOf(text, "没有这个词", "断霜津：第一卷")).toBe("断霜津：第一卷");
    });

    it("高亮大小写不敏感，拼起来仍是原文", () => {
        const segments = splitMatches("Nova 与 nova", "NOVA");
        expect(segments.filter((item) => item.match).map((item) => item.text)).toEqual(["Nova", "nova"]);
        expect(segments.map((item) => item.text).join("")).toBe("Nova 与 nova");
    });
});
