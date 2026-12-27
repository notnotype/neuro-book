/** `nbook.workflow` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）。 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {descriptor} from "./plugin";
import {workflowText} from "./shared/text";
import {workflowCatalogs} from "./web/text";

/** 复数形只在有这种变化的语言里写（英文多一个 `_one`），比键时归到不带后缀的。 */
const keysOf = (catalog: object): string[] => [...new Set(Object.keys(flattenCatalog(catalog as Parameters<typeof flattenCatalog>[0])).map((key) => key.replace(/_(?:one|other)$/u, "")))].sort();
const placeholders = (text: string): string[] => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]!).sort();

describe("nbook.workflow 的目录", () => {
    it("两种语言的键一一对应，插值参数一致，没有空文字", () => {
        expect(keysOf(enUS)).toEqual(keysOf(zhCN));
        const english: Readonly<Record<string, string>> = flattenCatalog(enUS);
        for (const [key, value] of Object.entries(flattenCatalog(zhCN))) {
            expect({key, empty: value.trim() === "" || english[key]?.trim() === ""}).toEqual({key, empty: false});
            expect({key, params: placeholders(english[key] ?? "")}).toEqual({key, params: placeholders(value)});
        }
    });

    it("取文字函数的命名空间是插件 id，目录以中文为源语言", () => {
        expect(workflowText("views.runs.title").ns).toBe(descriptor.id);
        expect(workflowCatalogs.source).toBe("zh-CN");
    });
});
