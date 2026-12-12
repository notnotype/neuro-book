/**
 * `nbook.agent` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）里斜杠命令说明的两份目录：键相同、占位相同。
 * 命令交回的内容读不懂时界面说的这一句（conversation.md 输出 69）还要写明命令已经执行、不引导重试。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

const placeholders = (text: string): string[] => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]!).sort();
const slash = (catalog: unknown): Record<string, string> => Object.fromEntries(Object.entries(flattenCatalog(catalog as never)).filter(([key]) => key.startsWith("conversation.slash.")));

describe("斜杠命令说明（conversation.slash.*）的目录", () => {
    it("两份目录键相同，同一个键的占位相同；出错与读不懂两句的占位只有 name", () => {
        const zh = slash(zhCN);
        const en = slash(enUS);
        expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
        for (const [key, text] of Object.entries(zh)) expect([key, placeholders(en[key]!)]).toEqual([key, placeholders(text)]);
        for (const key of ["conversation.slash.invalidOutput", "conversation.slash.failed"]) expect([key, placeholders(zh[key]!)]).toEqual([key, ["name"]]);
    });

    it("输出 69：读不懂的效果说“结果没有显示”并指向检查或更新插件，不断言“已执行”（内核拦下的写入没有生效），不说“出错了”，也不引导重试", () => {
        expect(zhCN.conversation.slash.invalidOutput).toBe("/{{name}} 的结果没有显示：插件交回的内容有问题，可以检查或更新这个插件");
        expect(enUS.conversation.slash.invalidOutput).toBe("The result of /{{name}} isn't shown: the plugin returned something invalid. Check or update the plugin.");
        for (const text of [zhCN.conversation.slash.invalidOutput, enUS.conversation.slash.invalidOutput]) expect(text).not.toMatch(/已执行|ran,|再试|try again/u);
    });
});
