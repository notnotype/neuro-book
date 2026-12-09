/** 启动参数里的外部链接（desktop-shell.md 输出 38）：壳只做粗检，认哪些路径与参数由页面一侧决定。 */

import {describe, expect, it} from "bun:test";

import {APP_LINK_MAX} from "../shared/desktop-bridge";
import {linkFromArgv} from "./links";

const LINK = "nbook://install?source=github%3Ao%2Fr";
/** 启动参数的前两项是运行时与入口脚本，不含链接。 */
const RUNTIME = ["C:\\app\\bin\\bun.exe", "C:\\app\\Resources\\main.js"];

describe("启动参数里的外部链接", () => {
    it("没有参数、没有 nbook: 开头的参数时没有链接", () => {
        expect(linkFromArgv([])).toBeNull();
        expect(linkFromArgv(RUNTIME)).toBeNull();
        expect(linkFromArgv([...RUNTIME, "--inspect", "https://example.com"])).toBeNull();
        expect(linkFromArgv([...RUNTIME, "nbook"])).toBeNull();
    });

    it("取到链接：直接跟在参数里，或在 -- 之后；有没有 -- 都一样", () => {
        expect(linkFromArgv([...RUNTIME, LINK])).toBe(LINK);
        expect(linkFromArgv([...RUNTIME, "--", LINK])).toBe(LINK);
    });

    it("scheme 不区分大小写，链接原样交回（大写的主机与路径留给页面处理）", () => {
        expect(linkFromArgv([...RUNTIME, "NBOOK://Install?source=x"])).toBe("NBOOK://Install?source=x");
        expect(linkFromArgv([...RUNTIME, "NbOoK:install"])).toBe("NbOoK:install");
    });

    it("多个参数只取第一个合格的：链接被引号拆出来的多余参数、夹带的选项都不被取", () => {
        expect(linkFromArgv([...RUNTIME, "--", LINK, "--inspect=9229", "nbook://other"])).toBe(LINK);
        expect(linkFromArgv([...RUNTIME, "--inspect=9229", LINK])).toBe(LINK);
    });

    it("过不了粗检的参数跳过、接着看后面的：超长、含控制字符、含双向控制字符", () => {
        const tooLong = `nbook://install?source=${"a".repeat(APP_LINK_MAX)}`;
        expect(linkFromArgv([...RUNTIME, tooLong])).toBeNull();
        expect(linkFromArgv([...RUNTIME, tooLong, LINK])).toBe(LINK);
        for (const bad of ["nbook://x\n", "nbook://x\u0000y", "nbook://x\u007f", "nbook://x\u202ey", "nbook://x\u2067y"]) {
            expect(linkFromArgv([...RUNTIME, bad])).toBeNull();
            expect(linkFromArgv([...RUNTIME, bad, LINK])).toBe(LINK);
        }
    });

    it("长度正好在上限上还收", () => {
        const edge = `nbook://${"a".repeat(APP_LINK_MAX - "nbook://".length)}`;
        expect(edge).toHaveLength(APP_LINK_MAX);
        expect(linkFromArgv([...RUNTIME, edge])).toBe(edge);
    });
});
