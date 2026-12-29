/**
 * `nbook.roleplay` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：中英两份的键一一对应、都不空，引用的命名空间是插件 id。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import {descriptor} from "./plugin";
import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {roleplayText} from "./shared/text";
import {roleplayCatalogs} from "./web/text";

describe("nbook.roleplay 的目录", () => {
    it("两份目录的键一一对应，值都不是空串", () => {
        const zh = flattenCatalog(zhCN);
        const en = flattenCatalog(enUS);
        // 英文的单复数是两条（`_one`、`_other`），中文可以只写一条，按不带后缀的键比。
        const bare = (key: string) => key.replace(/_(?:one|other)$/u, "");
        const bases = (catalog: Record<string, string>) => [...new Set(Object.keys(catalog).map(bare))].sort();
        expect(bases(en)).toEqual(bases(zh));
        for (const value of [...Object.values(zh), ...Object.values(en)]) expect(value.trim()).not.toBe("");
    });

    it("取文字函数的命名空间是插件 id，目录以中文为源语言", () => {
        expect(roleplayText("scenes.roleplay.title").ns).toBe(descriptor.id);
        expect(roleplayCatalogs.source).toBe("zh-CN");
    });
});
