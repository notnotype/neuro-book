/**
 * `nbook.history` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：中英两份的键（复数归并之后）一一对应、都不空。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {descriptor} from "./plugin";
import {historyCatalogs, historyText} from "./web/text";

const keys = (catalog: unknown): string[] => [...new Set(Object.keys(flattenCatalog(catalog as never)).map((key) => key.replace(/_(?:one|other)$/u, "")))].sort();

describe("nbook.history 的目录", () => {
    it("两份目录的键一一对应，值都不是空串", () => {
        expect(keys(enUS)).toEqual(keys(zhCN));
        for (const value of [...Object.values(flattenCatalog(zhCN)), ...Object.values(flattenCatalog(enUS))]) expect(value.trim()).not.toBe("");
    });

    it("取文字函数的命名空间是插件 id，目录以中文为源语言", () => {
        expect(historyText("window.title").ns).toBe(descriptor.id);
        expect(historyCatalogs.source).toBe("zh-CN");
    });
});
