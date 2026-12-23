/**
 * 花括号展开与 `shell` 实际用的引擎一致（docs/specs/agent/permissions.md 输出 13）：同一个词，方言展开出的参数与引擎交给程序的逐个
 * 相同。期望值取自真实引擎，升级 `pi-natives` 改了展开规则时这里会失败，拒绝规则不会悄悄对不上。
 */

import {describe, expect, test} from "bun:test";

import {executeShell} from "@oh-my-pi/pi-natives";

import {createBashDialect} from "./index.js";

const dialect = createBashDialect();

/** 引擎展开之后程序收到的参数：每个参数包一层 `<>`，空参数也看得见。 */
async function received(word: string): Promise<string> {
    let output = "";
    await executeShell({command: `show() { for item in "$@"; do printf '<%s>' "$item"; done; }; show ${word}`, cwd: import.meta.dir, timeoutMs: 10_000}, (_error, chunk) => {
        output += chunk;
    });
    return output;
}

describe("与真实引擎比对", () => {
    test.each([
        "{a,b}", "{a,b{c,d}}x", "{a,b}{1,2}", "{a,{b}}", "{{a,b}}", "{a,{1..3}}", "x{a,b", "a,b}", "{a,b}}", "{{a,b}",
        // 空分支。
        "{a,}", "{,a}x", "{,}", "-{,x}-", "{,}''", "\"\"{a,}",
        // 序列：补零、负数、步长、倒序；不是序列的原样留着。
        "{1..3}", "{01..3}", "{1..03}", "{-01..1}", "{-2..2}", "{10..1..3}", "{1..10..-3}", "{1..3..0}", "{a..e..2}", "{c..a}", "{a}", "{}", "{1.5..3}", "{1..3,x}",
    ])("%s", async (word) => {
        const parsed = dialect.parse(`show ${word}`);
        if ("opaque" in parsed) throw new Error(`方言认不出 ${word}`);
        expect(parsed.commands[0]!.argv.slice(1).map((item) => `<${item}>`).join("")).toBe(await received(word));
    });

    test.each(["{-..-}rf", "{+..-}", "{A..c}", "{1..+3}"])("引擎会展开、方言按看不懂算：%s", async (word) => {
        expect(await received(word)).not.toBe(`<${word}>`);
        expect(dialect.parse(`show ${word}`)).toEqual({opaque: true});
    });
});
