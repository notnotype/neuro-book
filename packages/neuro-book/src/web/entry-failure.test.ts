/** 插件入口没有运行时的原因（docs/specs/workbench/views.md 输出 2）：经真实的宿主翻译引擎核对取到的文字。 */

import {describe, expect, it} from "bun:test";

import type {EntryBlocked} from "@notnotype/nb-runtime/plugins";

import {entryBlockedText} from "./entry-failure";
import {createHostTextEngine} from "./host/text-engine";

const REASONS: ReadonlyArray<EntryBlocked["reason"]> = ["missing-service", "location-mismatch", "provider-blocked", "provider-failed", "dependency-cycle", "version-mismatch"];

describe("受阻原因", () => {
    for (const locale of ["zh-CN", "en-US"] as const) {
        it(`六种受阻码各有一句、都写出缺的是什么（${locale}）`, () => {
            const {port} = createHostTextEngine({locale, strict: true});
            const texts = REASONS.map((reason) => port.t(entryBlockedText({reason, key: "example.goal/progress"})));
            expect(new Set(texts).size).toBe(REASONS.length);
            for (const [index, text] of texts.entries()) {
                expect(text, REASONS[index]).toContain("example.goal/progress");
                expect(text, REASONS[index]).not.toContain(REASONS[index]!);
            }
        });
    }
});
