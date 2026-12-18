/**
 * `nbook.canon` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：两种语言的键一一对应，命名空间是插件 id。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {descriptor} from "./plugin";
import {CANON_TEXT_NAMESPACE} from "./shared/text";

describe("nbook.canon 的目录", () => {
    it("两种语言的键一一对应（复数形按不带后缀的键比），占位符相同；命名空间是插件 id", () => {
        const zh = flattenCatalog(zhCN);
        const en = flattenCatalog(enUS);
        const base = (key: string): string => key.replace(/_(one|other)$/u, "");
        const bases = (catalog: Record<string, string>): string[] => [...new Set(Object.keys(catalog).map(base))].sort();
        expect(bases(en)).toEqual(bases(zh));
        const slots = (value: string) => [...value.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
        // 占位符按键对：没有复数后缀的键一一对应；复数键中文只有 _other，英文有 _one 与 _other，各形的占位符都与中文的相同。
        for (const key of Object.keys(en)) {
            const zhKey = key in zh ? key : `${base(key)}_other`;
            expect({key, slots: slots(en[key]!)}).toEqual({key, slots: slots(zh[zhKey]!)});
        }
        expect(CANON_TEXT_NAMESPACE).toBe(descriptor.id);
    });

    it("数量键：中文有 _other，英文有 _one 与 _other", () => {
        const flatZh = Object.keys(flattenCatalog(zhCN));
        const flatEn = Object.keys(flattenCatalog(enUS));
        for (const key of ["chapterOutline.count", "chapterOutline.words"]) {
            expect(flatZh.filter((candidate) => candidate.replace(/_(one|other)$/u, "") === key)).toEqual([`${key}_other`]);
            expect(flatEn.filter((candidate) => candidate.replace(/_(one|other)$/u, "") === key)).toEqual([`${key}_one`, `${key}_other`]);
        }
    });
});
