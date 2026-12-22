import {describe, expect, test} from "bun:test";
import {nextTick, shallowRef} from "vue";

import type {AgentConversationContext, AgentViewAction, PendingInputView} from "@notnotype/nb-agent-ui";

import {createLesson} from "./lesson";
import type {LessonUndoPort} from "./lesson";

/** 宿主的替身：只有教学读的几项（会话 id、运行状态、等用户的事项、继续态、输入框的字），动作记下来，输入框跟着填入变。 */
function fakeHost(options: {session?: string | null; draft?: string; stored?: string | null} = {}) {
    const sessionId = shallowRef<string | null>(options.session === undefined ? "s1" : options.session);
    let run: "idle" | "running" | "waiting" = "idle";
    let pending: PendingInputView[] = [];
    let resume: string | null = null;
    let draft = options.draft ?? "";
    const view = (): AgentConversationContext => ({run: {status: run, phase: ""}, pendingInputs: pending, composer: {resume, draft: {text: draft, version: 0}}} as unknown as AgentConversationContext);
    const ctx = shallowRef(view());
    const refresh = (): void => void (ctx.value = view());
    const actions: AgentViewAction[] = [];
    const host = {
        ctx,
        sessionId,
        act(action: AgentViewAction) {
            actions.push(action);
            if (action.type === "composer.fill") draft = action.text;
            if (action.type === "composer.submit") draft = "";
            refresh();
        },
    };
    return {
        host,
        actions,
        draft: () => draft,
        readDraft: async () => options.stored ?? null,
        /** 发出：宿主清掉输入框，运行开始。 */
        send() {
            host.act({type: "composer.submit", text: draft, delivery: "prompt"});
            run = "running";
            refresh();
        },
        approval(source?: {sessionId: string; name: string; icon: string}) {
            pending = [{kind: "approval", id: "a1", toolCallId: "c1", tool: "edit", ...(source === undefined ? {} : {source})} as unknown as PendingInputView];
            run = "waiting";
            refresh();
        },
        approved() {
            pending = [];
            run = "running";
            refresh();
        },
        finish(end: string | null = null) {
            pending = [];
            run = "idle";
            resume = end;
            refresh();
        },
    };
}

const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i += 1) await nextTick();
};

const fills = (actions: readonly AgentViewAction[]) => actions.filter((action) => action.type === "composer.fill");

describe("学一遍（conversation.md 输出 80）", () => {
    test("走完一遍：填那一句不存成草稿；发出后放回原草稿、回话期间不画；只有本会话自己的审批进“批准”；正常结束到最后一步，点开场白就发出", async () => {
        const f = fakeHost({stored: "写到一半的话"});
        const lesson = createLesson({host: f.host, undo: null, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "send", index: 1, total: 3});
        expect(fills(f.actions)).toEqual([{type: "composer.fill", text: "读读这章开头", transient: true}]);
        expect(lesson.attention.value).toBe("send");

        f.send();
        await settle();
        expect(f.draft()).toBe("写到一半的话");
        expect(fills(f.actions).at(-1)).toEqual({type: "composer.fill", text: "写到一半的话"});
        expect(lesson.visible.value).toBe(false);

        // 子代理的审批不算：不进这一步，也不亮。
        f.approval({sessionId: "child", name: "子代理", icon: ""});
        await settle();
        expect(lesson.state.value).toMatchObject({step: "send"});
        expect(lesson.visible.value).toBe(false);

        f.approval();
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "approve", index: 2, total: 3});
        expect(lesson.visible.value).toBe(true);
        expect(lesson.attention.value).toBe("approve");
        // 批准之后还在回话：不画。
        f.approved();
        await settle();
        expect(lesson.visible.value).toBe(false);
        expect(lesson.attention.value).toBeNull();

        f.finish();
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "next", index: 3, total: 3});
        expect(lesson.attention.value).toBeNull();
        lesson.starter("把出场的人理一遍");
        expect(f.actions.at(-1)).toEqual({type: "composer.submit", text: "把出场的人理一遍", delivery: "prompt"});
        expect(lesson.state.value).toEqual({kind: "off"});
        lesson.dispose();
    });

    test("没有申请修改：回话结束直接到最后一步；没有撤回能力时步数不算撤回", async () => {
        const f = fakeHost();
        const lesson = createLesson({host: f.host, undo: null, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        f.send();
        await settle();
        f.finish();
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "next", index: 3, total: 3});
        // 原草稿是空的：发出后不再填一次空串。
        expect(fills(f.actions)).toHaveLength(1);
        lesson.dispose();
    });

    test("有撤回能力：批准后的结束到撤回一步，撤回了（不再能撤回）到最后一步", async () => {
        const f = fakeHost();
        let can = true;
        const undo: LessonUndoPort = {available: () => can, target: "[data-undo]"};
        const lesson = createLesson({host: f.host, undo, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        expect(lesson.state.value).toMatchObject({total: 4});
        f.send();
        f.approval();
        await settle();
        f.finish();
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "undo", index: 3, total: 4});
        can = false;
        f.host.ctx.value = {...f.host.ctx.value};
        await settle();
        expect(lesson.state.value).toMatchObject({step: "next", index: 4});
        lesson.dispose();
    });

    test("自带样例（没有章节）：只有发送与最后一步", async () => {
        const f = fakeHost();
        const lesson = createLesson({host: f.host, undo: {available: () => true, target: "x"}, readDraft: f.readDraft});
        lesson.start({sentence: "帮我看看这段", chapter: false});
        await settle();
        expect(lesson.state.value).toEqual({kind: "on", step: "send", index: 1, total: 2});
        f.send();
        f.approval();
        await settle();
        expect(lesson.state.value).toMatchObject({step: "send"});
        lesson.dispose();
    });

    test("会话还没打开时等它打开再填；之后换了会话就收起", async () => {
        const f = fakeHost({session: null});
        const lesson = createLesson({host: f.host, undo: null, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        expect(lesson.state.value).toEqual({kind: "off"});
        expect(fills(f.actions)).toEqual([]);
        f.host.sessionId.value = "s1";
        await settle();
        expect(lesson.state.value).toMatchObject({step: "send"});
        f.host.sessionId.value = "s2";
        await settle();
        expect(lesson.state.value).toEqual({kind: "off"});
        lesson.dispose();
    });

    test("回话出错或被停止：收起", async () => {
        const f = fakeHost();
        const lesson = createLesson({host: f.host, undo: null, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        f.send();
        await settle();
        f.finish("error");
        await settle();
        expect(lesson.state.value).toEqual({kind: "off"});
        lesson.dispose();
    });

    test("跳过：没发出时换回原草稿（输入框里打了字的以它为准），留一行“在帮助里”，关掉就没了", async () => {
        const f = fakeHost({draft: "刚打的字", stored: "旧的"});
        const lesson = createLesson({host: f.host, undo: null, readDraft: f.readDraft});
        lesson.start({sentence: "读读这章开头", chapter: true});
        await settle();
        expect(f.draft()).toBe("读读这章开头");
        lesson.skip();
        expect(f.draft()).toBe("刚打的字");
        expect(fills(f.actions).at(-1)).toEqual({type: "composer.fill", text: "刚打的字"});
        expect(lesson.state.value).toEqual({kind: "skipped"});
        expect(lesson.visible.value).toBe(true);
        lesson.close();
        expect(lesson.visible.value).toBe(false);
        lesson.dispose();
    });
});
