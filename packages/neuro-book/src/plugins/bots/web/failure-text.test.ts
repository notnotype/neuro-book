/**
 * “Bot”页失败原因一行的文字（docs/specs/bots/bots.md 输出 14–17）：失败码按“太大、格式不对、写不进去、连不上”写成中英文整句；
 * 用与窗口同一个宿主引擎的严格模式，缺键、缺插值参数会抛错。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type zhCN from "../locales/zh-CN.json";
import {BOTS_TEXT_NAMESPACE} from "../shared/text";
import {failureText, loadFailedText, mainFailedText, presetsFailedText, reasonText} from "./failure-text";
import {botsCatalogs} from "./text";

const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);
const zh = textIn("zh-CN");
const en = textIn("en-US");

describe("头像没有换上的原因一行（输出 16）", () => {
    const cases: readonly (readonly [string, string, string])[] = [
        ["too-large", "头像没有换上：图片太大", "Avatar not changed: the image is too large"],
        ["file-too-large", "头像没有换上：图片超过 20 MiB", "Avatar not changed: the image is over 20 MiB"],
        ["unsupported-type", "头像没有换上：只能用 PNG、JPEG 或 WebP", "Avatar not changed: only PNG, JPEG or WebP"],
        ["undecodable", "头像没有换上：浏览器解不出这张图", "Avatar not changed: the browser can't decode this image"],
        ["too-many-pixels", "头像没有换上：图片超过 4000 万像素", "Avatar not changed: the image is over 40 megapixels"],
        ["write-failed", "头像没有换上：写不进去", "Avatar not changed: couldn't write the file"],
        ["storage-failed", "头像没有换上：写入失败，稍后再试", "Avatar not changed: the write failed; try again later"],
        ["encode-failed", "头像没有换上：生成不了头像图片", "Avatar not changed: couldn't create the avatar image"],
        ["unknown-bot", "头像没有换上：这个 bot 不在了", "Avatar not changed: this bot no longer exists"],
        ["unavailable", "头像没有换上：连不上服务", "Avatar not changed: couldn't reach the service"],
        ["timeout", "头像没有换上：连不上服务", "Avatar not changed: couldn't reach the service"],
        ["network", "头像没有换上：连不上服务", "Avatar not changed: couldn't reach the service"],
        ["unknown-outcome", "头像没有换上：连不上服务", "Avatar not changed: couldn't reach the service"],
        ["something-new", "头像没有换上：出错了（something-new）", "Avatar not changed: something went wrong (something-new)"],
    ];
    for (const [code, chinese, english] of cases) {
        test(code, () => {
            expect(failureText({action: "upload", reason: {code}}, zh)).toBe(chinese);
            expect(failureText({action: "upload", reason: {code}}, en)).toBe(english);
        });
    }
});

describe("名字与恢复预设的原因一行（输出 15、16）", () => {
    test("名字不合：太长、含控制字符各写原因", () => {
        expect(failureText({action: "name", reason: {code: "invalid-name", problem: "too-long"}}, zh)).toBe("名字没有保存：超过 40 个字符");
        expect(failureText({action: "name", reason: {code: "invalid-name", problem: "control"}}, en))
            .toBe("Name not saved: line breaks, tabs and other control characters aren't allowed");
    });

    test("恢复预设头像没成：连不上写“连不上服务”", () => {
        expect(failureText({action: "reset", reason: {code: "timeout"}}, zh)).toBe("没有恢复预设头像：连不上服务");
        expect(failureText({action: "reset", reason: {code: "timeout"}}, en)).toBe("Preset avatar not restored: couldn't reach the service");
    });
});

describe("读不到 bot 与主对话打不开（输出 14、17）", () => {
    test("读 bot 列表：连不上写原因，别的带码", () => {
        expect(loadFailedText("timeout", zh)).toBe("读不到 bot：连不上服务");
        expect(loadFailedText("boom", zh)).toBe("读不到 bot（boom）");
        expect(loadFailedText("boom", en)).toBe("Couldn't read bots (boom)");
    });

    test("主对话：认得的码写原因，连不上写原因，认不得的带码", () => {
        expect(mainFailedText("session-busy", zh)).toBe("打不开主对话：会话正被另一个进程打开");
        expect(mainFailedText("timeout", zh)).toBe("打不开主对话：连不上服务");
        expect(mainFailedText("control-unavailable", zh)).toBe("审批模式现在用不了");
        expect(mainFailedText("boom", zh)).toBe("打不开主对话（boom）");
    });
});

describe("新建与删除的原因（输出 26）", () => {
    test("删除失败：停不下这一轮、写不下标记、最后一个、连不上各写原因", () => {
        expect(failureText({action: "remove", reason: {code: "remove-failed", step: "abort"}}, zh)).toBe("删除失败：停不下正在进行的这一轮");
        expect(failureText({action: "remove", reason: {code: "remove-failed", step: "abort"}}, en)).toBe("Couldn't delete: couldn't stop the current turn");
        expect(failureText({action: "remove", reason: {code: "remove-failed", step: "mark"}}, zh)).toBe("删除失败：写入失败，稍后再试");
        expect(failureText({action: "remove", reason: {code: "last-bot"}}, zh)).toBe("删除失败：至少保留一个 bot");
        expect(failureText({action: "remove", reason: {code: "timeout"}}, en)).toBe("Couldn't delete: couldn't reach the service");
    });

    test("新建的原因：空名字、预设用不了、文件没建成", () => {
        expect(reasonText({code: "invalid-name", problem: "empty"}, zh)).toBe("名字不能是空的");
        expect(reasonText({code: "unknown-preset"}, en)).toBe("this preset isn't available right now");
        expect(reasonText({code: "create-failed"}, zh)).toBe("bot 的文件没有建成");
    });

    test("取不到预设：连不上写原因，别的带码", () => {
        expect(presetsFailedText("timeout", zh)).toBe("读不到预设：连不上服务");
        expect(presetsFailedText("provider-error", en)).toBe("Couldn't read presets: something went wrong (provider-error)");
    });
});
