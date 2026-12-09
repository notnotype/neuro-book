/**
 * 扩展事件在对话里显示（docs/specs/harness/extensions.md 输出 40、docs/specs/harness/session.md 输出 32）：
 * 声明、装配检查、写入时盖章（反应、斜杠命令、`mount` 的外部事实三条写入路径）、重开后仍在。
 * 都经 `createTestSession` 走真内核与真实的 JSONL 日志；假的只有模型与时钟。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {AnyExtension, ContributedExtension, EventsDecl, LogEvent, RequestBlock} from "../api/index.js";
import {conv, defineExtension, ext, slice} from "../extension/define.js";
import {mapEventContent} from "../helpers/content.js";
import {createTestSession, type TestSession} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-display");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

type Emission = readonly [name: string, data: unknown];

/**
 * 每轮开头把 `emits` 逐条写成扩展事件的扩展。声明与 `render` 由用例给；`emit` 的类型随声明推出，
 * 这里用例的声明是动态的，所以放宽成 `never`。
 */
function emitting(events: EventsDecl, emits: readonly Emission[], render?: Record<string, (event: LogEvent<string, any>) => string | null>): AnyExtension {
    return defineExtension({
        id: "lab.shown",
        events,
        ...(render === undefined ? {} : {render}),
        on: {turnStarted: (_event: unknown, ctx: {emit: (name: string, data: unknown) => void}) => {
            for (const [name, data] of emits) ctx.emit(name, data);
        }},
    } as never) as unknown as AnyExtension;
}

async function say(session: TestSession): Promise<void> {
    session.model.script("好");
    await session.say("你好");
}

const written = async (session: TestSession, name: string) => (await session.raw.log({afterSeq: 0, limit: 2000})).events.filter((event) => event.type === `lab.shown/${name}`);

/** 第一次请求里模型看到的全部文字块。 */
const modelTexts = (session: TestSession): string[] => session.requests[0]!.raw.messages.flatMap((message) => message.content.filter((block): block is Extract<RequestBlock, {kind: "text"}> => block.kind === "text").map((block) => block.text));

describe("输出 40、session 输出 32：conv 事件", () => {
    test("缺省显示：标题回退成“扩展 id 最后一段 · 事件名”，文字是模型看到的那段（自定义 render、缺省取 data.text、包成提醒的 JSON 各一），modelVisible 为真", async () => {
        const extension = emitting(
            {rendered: conv<{text: string; n: number}>(), plain: conv(), structured: conv<{n: number}>()},
            // rendered 同时有 data.text：render 的结果优先于它。
            [["rendered", {text: "原文", n: 7}], ["plain", {text: "插进来的话"}], ["structured", {n: 3}]],
            {rendered: (event) => `渲染后：${String(event.data.n)}`},
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        const displays = Object.fromEntries(await Promise.all(["rendered", "plain", "structured"].map(async (name) => [name, (await written(session, name))[0]!.display] as const)));
        expect(displays).toEqual({
            rendered: {label: "shown · rendered", text: "渲染后：7", modelVisible: true},
            // 文字就是 data.text 时不另存一份，读的一方取 data.text。
            plain: {label: "shown · plain", modelVisible: true},
            structured: {label: "shown · structured", text: "<system-reminder>\n{\"n\":3}\n</system-reminder>", modelVisible: true},
        });
        // 界面上的字就是模型看到的字：三段文字（没另存的取 data.text）都原样出现在发给模型的请求里。
        const seen = modelTexts(session);
        for (const text of [displays.rendered!.text, "插进来的话", displays.structured!.text]) expect(seen).toContain(text!);
    });

    test("display: {label} 的标题原样存，字符串与按语言给的几份都是", async () => {
        const extension = emitting(
            {plain: conv({display: {label: "提示"}}), localized: conv({display: {label: {"zh-CN": "提示", "en-US": "Hint"}}})},
            [["plain", {text: "一"}], ["localized", {text: "二"}]],
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect((await written(session, "plain"))[0]!.display?.label).toBe("提示");
        expect((await written(session, "localized"))[0]!.display?.label).toEqual({"zh-CN": "提示", "en-US": "Hint"});
    });

    test("写下之后作者再改声明里的标题对象：不抛错，已写下的事件不变", async () => {
        const label: Record<string, string> = {"zh-CN": "提示", "en-US": "Hint"};
        const extension = emitting({localized: conv({display: {label}})}, [["localized", {text: "二"}]]);
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect(() => {
            label["zh-CN"] = "改了";
        }).not.toThrow();
        expect((await written(session, "localized"))[0]!.display?.label).toEqual({"zh-CN": "提示", "en-US": "Hint"});
    });

    test("display: false 不盖章；render 交回 null 或空串的不盖章，模型也看不到", async () => {
        const extension = emitting(
            {hidden: conv({display: false}), dropped: conv(), empty: conv()},
            [["hidden", {text: "每轮都发的提醒"}], ["dropped", {text: "不要这条"}], ["empty", {text: "也不要这条"}]],
            {dropped: () => null, empty: () => ""},
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect((await written(session, "hidden"))[0]!.display).toBeUndefined();
        expect((await written(session, "dropped"))[0]!.display).toBeUndefined();
        expect((await written(session, "empty"))[0]!.display).toBeUndefined();
        expect(modelTexts(session)).not.toContain("也不要这条");
        expect(modelTexts(session)).toContain("每轮都发的提醒");
        expect(modelTexts(session)).not.toContain("不要这条");
    });

    test("render 抛错时用缺省文字盖章，并留 render-threw 诊断", async () => {
        const extension = emitting({plain: conv()}, [["plain", {text: "原文"}]], {plain: () => {
            throw new Error("render 坏了");
        }});
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        // 缺省文字就是 data.text，不另存。
        expect((await written(session, "plain"))[0]!.display).toEqual({label: "shown · plain", modelVisible: true});
        expect((await session.raw.diagnostics()).some((item) => item.code === "render-threw" && item.extension === "lab.shown")).toBe(true);
    });

    test("render 绕过类型交回非字符串（数字、对象、Promise）：照常写入、不盖章，留 display-text-missing", async () => {
        const extension = emitting(
            {number: conv(), object: conv(), promise: conv()},
            [["number", {text: "一"}], ["object", {text: "二"}], ["promise", {text: "三"}]],
            {number: () => 5 as never, object: () => ({a: 1}) as never, promise: () => Promise.resolve("x") as never},
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        for (const name of ["number", "object", "promise"]) {
            const events = await written(session, name);
            expect(events).toHaveLength(1);
            expect(events[0]!.display).toBeUndefined();
        }
        const missing = (await session.raw.diagnostics()).filter((item) => item.code === "display-text-missing").map((item) => item.params?.event);
        expect(missing.sort()).toEqual(["number", "object", "promise"]);
    });
});

describe("输出 40、session 输出 32：ext 事件", () => {
    test("缺省不显示；display: {label} 才显示，文字取 data.text，modelVisible 为假；display: {} 用回退标题", async () => {
        const extension = emitting(
            {quiet: ext<{text: string}>(), shown: ext<{text: string}>({display: {label: "进度"}}), bare: ext<{text: string}>({display: {}})},
            [["quiet", {text: "不显示"}], ["shown", {text: "显示这句"}], ["bare", {text: "没写标题"}]],
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect((await written(session, "quiet"))[0]!.display).toBeUndefined();
        expect((await written(session, "shown"))[0]!.display).toEqual({label: "进度", modelVisible: false});
        expect((await written(session, "bare"))[0]!.display).toEqual({label: "shown · bare", modelVisible: false});
    });

    test("data.text 不是字符串：照常写入、不盖章，留 display-text-missing 诊断（扩展 id 与事件名）", async () => {
        const extension = emitting({shown: ext<{text: unknown}>({display: {}})}, [["shown", {text: 42}]]);
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        const [event] = await written(session, "shown");
        expect(event!.data).toEqual({text: 42});
        expect(event!.display).toBeUndefined();
        expect((await session.raw.diagnostics()).find((item) => item.code === "display-text-missing")).toMatchObject({extension: "lab.shown", params: {event: "shown"}});
    });
});

describe("session 输出 32：不盖章的事件", () => {
    test("片的 stateSet 不盖章（即使扩展有要显示的事件）；内核自己的事件（含 hostNotice）不盖章", async () => {
        const extension = defineExtension({
            id: "lab.shown",
            events: {shown: conv()},
            state: {count: slice.path(0)},
            on: {turnStarted: (_event: unknown, ctx: {emit: (name: string, data: unknown) => void; set: (name: string, value: unknown) => void}) => {
                ctx.emit("shown", {text: "显示"});
                ctx.set("count", 1);
            }},
        } as never) as unknown as AnyExtension;
        await using session = await createTestSession({extensions: [extension]});
        const sent = await session.raw.as({kind: "host", source: {plugin: "lab.jobs", label: "后台任务"}}).notice({commandId: "display-notice", text: "回执"});
        if (!sent.ok) throw new Error(sent.code);
        await say(session);
        const log = (await session.raw.log({afterSeq: 0, limit: 2000})).events;
        expect(log.some((event) => event.type === "hostNotice")).toBe(true);
        expect(log.some((event) => event.type === "lab.shown/stateSet")).toBe(true);
        const stamped = log.filter((event) => event.display !== undefined).map((event) => event.type);
        expect(stamped).toEqual(["lab.shown/shown"]);
    });
});

describe("session 输出 32：各条写入路径", () => {
    test("斜杠命令写的事件同样盖章（conv 与 ext 各一）", async () => {
        const extension = defineExtension({
            id: "lab.shown",
            events: {answered: conv<{text: string}>({display: {label: "命令结果"}}), noted: ext<{text: string}>({display: {}})},
            slashCommands: [{name: "ask", description: "ask", run: (args: string, ctx: {emit: (name: string, data: unknown) => void}) => {
                ctx.emit("answered", {text: `答：${args}`});
                ctx.emit("noted", {text: `记：${args}`});
            }}],
        } as never) as unknown as AnyExtension;
        await using session = await createTestSession({extensions: [{extension, plugin: "lab"} satisfies ContributedExtension]});
        const result = await session.raw.runSlashCommand({commandId: "display-slash", name: "ask", argsText: "天气"});
        expect(result.ok).toBe(true);
        expect((await written(session, "answered"))[0]!.display).toEqual({label: "命令结果", modelVisible: true});
        expect((await written(session, "noted"))[0]!.display).toEqual({label: "shown · noted", modelVisible: false});
    });

    test("mount 的外部事实（空闲时直接写）同样盖章", async () => {
        let notify: ((text: string) => void) | null = null;
        const extension = defineExtension({
            id: "lab.shown",
            events: {changed: ext<{text: string}>({display: {label: "文件变了"}})},
            mount: (ctx: {callback: (fn: (text: string) => void) => (text: string) => void; emit: (name: string, data: unknown) => void}) => {
                notify = ctx.callback((text: string) => ctx.emit("changed", {text}));
            },
        } as never) as unknown as AnyExtension;
        await using session = await createTestSession({extensions: [extension]});
        notify!("第一章.md");
        const [event] = await waitUntil("mount 写的外部事实进日志", async () => {
            const found = await written(session, "changed");
            return found.length === 1 ? found : null;
        });
        expect(event!.display).toEqual({label: "文件变了", modelVisible: false});
    });
});

describe("session 输出 32：重开之后", () => {
    test("事件从日志读回时仍带 display", async () => {
        const extension = emitting({plain: conv({display: {label: {"zh-CN": "提示", "en-US": "Hint"}}})}, [["plain", {text: "一句话"}]]);
        await using session = await createTestSession({extensions: [extension], store: {root}});
        await say(session);
        const before = (await written(session, "plain"))[0]!.display;
        expect(before).toEqual({label: {"zh-CN": "提示", "en-US": "Hint"}, modelVisible: true});
        await session.reopen();
        expect((await written(session, "plain"))[0]!.display).toEqual(before!);
    });
});

describe("extensions 输出 40：写错的声明只告警", () => {
    const warned = async (extension: AnyExtension) => {
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        return (await session.raw.diagnostics()).filter((item) => item.code === "display-label-invalid").map((item) => item.extension);
    };

    test("label 是文字引用（或别的不是字符串、语言映射的形状）：会话照常创建，留 display-label-invalid，事件按没写标题显示", async () => {
        const reference = emitting({plain: conv({display: {label: {kind: "text", key: "lab.title"}}} as never)}, [["plain", {text: "一"}]]);
        await using session = await createTestSession({extensions: [reference]});
        await say(session);
        expect((await session.raw.diagnostics()).filter((item) => item.code === "display-label-invalid").map((item) => item.extension)).toEqual(["lab.shown"]);
        expect((await written(session, "plain"))[0]!.display).toEqual({label: "shown · plain", modelVisible: true});
        const number = defineExtension({id: "lab.number", events: {plain: conv({display: {label: 42}} as never)}} as never) as unknown as AnyExtension;
        const mixed = defineExtension({id: "lab.mixed", events: {plain: ext({display: {label: {"zh-CN": "好", "en-US": 1}}} as never)}} as never) as unknown as AnyExtension;
        for (const extension of [number, mixed]) expect(await warned(extension)).toEqual([(extension as unknown as {id: string}).id]);
    });

    test("会话作用域的事件声明了显示（类型不收，绕过类型的作者）：告警，不显示", async () => {
        const extension = emitting({changed: ext.session({display: {label: "x"}} as never)}, [["changed", {text: "一"}]]);
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect((await session.raw.diagnostics()).filter((item) => item.code === "display-label-invalid").map((item) => item.extension)).toEqual(["lab.shown"]);
        const events = await written(session, "changed");
        expect(events).toHaveLength(1);
        expect(events[0]!.display).toBeUndefined();
    });

    test("写对的声明不告警：字符串、语言映射、false、空对象", async () => {
        const fine = defineExtension({id: "lab.fine", events: {a: conv({display: {label: "好"}}), b: conv({display: false}), c: ext({display: {}}), d: ext({display: {label: {"zh-CN": "好"}}})}} as never) as unknown as AnyExtension;
        expect(await warned(fine)).toEqual([]);
    });
});

describe("session 输出 32：显示文字的上限", () => {
    test("render 改写过的文字超过 16384 字节时截短、以“…”结尾，不切开字符", async () => {
        const extension = emitting({long: conv<{text: string}>()}, [["long", {text: "短"}]], {long: () => "长".repeat(20_000)});
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        const text = (await written(session, "long"))[0]!.display?.text ?? "";
        expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(16_384);
        expect(text.endsWith("…")).toBe(true);
        expect(text.slice(0, -1)).toBe("长".repeat(text.length - 1));
    });

    test("恰好 16384 字节不截，多一个字节就截；四字节字符不被切开", async () => {
        const exact = "a".repeat(16_384);
        const over = "a".repeat(16_385);
        // 16378 个 a 之后跟 emoji：预算（16384 减“…”的 3 字节）还剩 3 字节，装得下半个代理对、装不下整个 emoji，整个丢掉。
        const emoji = `${"a".repeat(16_378)}😀😀`;
        const extension = emitting(
            {exact: conv<{text: string}>(), over: conv<{text: string}>(), emoji: conv<{text: string}>()},
            [["exact", {text: "短"}], ["over", {text: "短"}], ["emoji", {text: "短"}]],
            {exact: () => exact, over: () => over, emoji: () => emoji},
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        expect((await written(session, "exact"))[0]!.display?.text).toBe(exact);
        expect((await written(session, "over"))[0]!.display?.text).toBe(`${"a".repeat(16_381)}…`);
        expect((await written(session, "emoji"))[0]!.display?.text).toBe(`${"a".repeat(16_378)}…`);
    });
});

describe("runtime 输出 54：出站过滤也过显示文字", () => {
    test("mapEventContent 换掉 display.text 里的内容；没另存文字的事件不多出 display.text", async () => {
        const extension = emitting(
            {rendered: conv<{text: string}>(), structured: conv<{n: string}>(), plain: conv<{text: string}>()},
            [["rendered", {text: "秘密A"}], ["structured", {n: "秘密B"}], ["plain", {text: "秘密C"}]],
            {rendered: (event) => `渲染：${String(event.data.text)}`},
        );
        await using session = await createTestSession({extensions: [extension]});
        await say(session);
        const mask = async (name: string) => mapEventContent((await written(session, name))[0]!, {text: (text) => text.replaceAll("秘密", "＊＊")});
        expect((await mask("rendered")).display?.text).toBe("渲染：＊＊A");
        expect((await mask("structured")).display?.text).toBe("<system-reminder>\n{\"n\":\"＊＊B\"}\n</system-reminder>");
        const plain = await mask("plain");
        expect(plain.display).toEqual({label: "shown · plain", modelVisible: true});
        expect(plain.data).toEqual({text: "＊＊C"});
    });
});
