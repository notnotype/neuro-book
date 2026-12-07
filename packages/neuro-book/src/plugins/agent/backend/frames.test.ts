/**
 * 远程层的大小规则（docs/specs/agent/sessions.md 输出 9）：分段不切断多字节字符，一页日志按编码后的字节截断。
 */

import {describe, expect, test} from "bun:test";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {PREVIEW_TOKEN_MS, PreviewTokens} from "./remote";

import {CHUNK_BYTES, chunkOf, EVENT_INLINE_BYTES, PAGE_BYTES, pageOfItems} from "./frames";

const event = (seq: number, text: string): LogEvent => ({id: `e${String(seq)}`, seq, at: seq, parent: null, scope: "path", kind: "conv", type: "toolResult", version: 1, source: "kernel", data: {text}}) as LogEvent;

describe("大小", () => {
    test("预览容量满时已签发的内容仍可读满五分钟，到期后可重新签发", () => {
        const clock = new ManualClock();
        const previews = new PreviewTokens(clock);
        const large = "字".repeat(16 * 1024 * 1024);
        const first = previews.put(large)!;
        expect(first).toBeString();
        expect(previews.put("再来")).toBeNull();
        clock.advance(PREVIEW_TOKEN_MS - 1);
        expect(previews.get(first)).toBe(large);
        clock.advance(1);
        expect(previews.get(first)).toBeUndefined();
        expect(previews.put(large)).toBeString();
        previews.clear();
        expect(previews.put(large)).toBeString();
    });

    test("预览很小也至多同时留 128 项", () => {
        const previews = new PreviewTokens(new ManualClock());
        for (let index = 0; index < 128; index += 1) expect(previews.put("小")).toBeString();
        expect(previews.put("小")).toBeNull();
    });

    test("输出 9：按字节分段，多字节字符不被切断，拼回来与原文相同；超出范围为 null", () => {
        const text = `a${"字".repeat(CHUNK_BYTES)}`;
        const parts: string[] = [];
        for (let index = 0; ; index += 1) {
            const chunk = chunkOf(text, index);
            if (chunk === null) throw new Error("ran past the end");
            expect(Buffer.byteLength(chunk.text)).toBeLessThanOrEqual(CHUNK_BYTES);
            parts.push(chunk.text);
            if (chunk.last) break;
        }
        expect(parts.join("")).toBe(text);
        expect(chunkOf(text, parts.length)).toBeNull();
        expect(chunkOf("", 0)).toEqual({text: "", last: true});
    });

    test("输出 9：一页日志编码后不超过 512 KiB，至少给一条；大事件换成占位", () => {
        const medium = "x".repeat(EVENT_INLINE_BYTES - 1_000);
        const events = [1, 2, 3, 4].map((seq) => event(seq, medium));
        const page = pageOfItems(events);
        expect(page.cut).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(page.items))).toBeLessThanOrEqual(PAGE_BYTES);
        // 每条约 255 KiB，页还要给外层留余量：放下一条，第二条放不下。
        expect(page.items.map((item) => item.kind)).toEqual(["event"]);
        const huge = pageOfItems([event(1, "x".repeat(EVENT_INLINE_BYTES))]);
        expect(huge).toEqual({items: [{kind: "oversized", seq: 1, type: "toolResult", bytes: expect.any(Number)}], cut: false});
    });
});
