/**
 * 反馈窗口宿主的停止（`window-host.ts` 的 `dispose`，docs/specs/feedback/messages.md 输出 3）：入口停止时窗口开着、输入还在防抖里，
 * 没存下的字要存下，不能随会话一起丢。服务端是 Lab 用的内存版 `MessagesApi`（语义对着真实服务写，同 `FeedbackWindow.dom.test.ts`）；
 * 防抖用真实的计时器，输入之后不等它到点就停。
 */

import {describe, expect, it} from "bun:test";

import {MemoryMessagesApi} from "./lab/memory-api";
import {SAMPLE_NOW, sampleEnvironment} from "./lab/window-samples";
import {createFeedbackWindowHost} from "./window-host";

describe("入口停止（输出 3）", () => {
    it("窗口开着、输入还没到存盘的停顿：停止时先存下再停会话", async () => {
        const api = new MemoryMessagesApi({now: () => SAMPLE_NOW});
        const host = createFeedbackWindowHost({api, environment: () => sampleEnvironment("zh-CN"), loadTitles: async () => null, warn: () => undefined});
        await host.show({});
        const session = host.session.value;
        expect(session?.buffer.value).not.toBeNull();

        session?.edit({body: "还没来得及存的字"});
        expect(api.drafts.map((draft) => draft.body)).toEqual([""]);
        await host.dispose();

        expect(api.drafts.map((draft) => draft.body)).toEqual(["还没来得及存的字"]);
    });
});
