/**
 * `nbook.export` 消息目录检查（docs/specs/ui/i18n.md）：
 * - 命名空间为插件 id `nbook.export`，源语言为 `zh-CN`；
 * - 中英两份目录的键集合一致、无空串；
 * - 数量键 `dialog.chapters` 与 `dialog.words` 在中文含 `_other`、英文含 `_one` 与 `_other`；
 * - `errors.*` 完整覆盖导出错误码与网络/未保存阻断码。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {descriptor} from "./plugin";
import {EXPORT_ERROR_CODES} from "./shared/contracts";
import {exportCatalogs} from "./web/text";

const baseKey = (key: string): string => key.replace(/_(?:zero|one|two|few|many|other)$/u, "");

describe("nbook.export 消息目录", () => {
    it("命名空间等于插件 id，源语言为 zh-CN", () => {
        expect(descriptor.id).toBe("nbook.export");
        expect(exportCatalogs.source).toBe("zh-CN");
    });

    it("中英两份目录的基础键集合完全一致且无空值", () => {
        const flatZh = flattenCatalog(zhCN);
        const flatEn = flattenCatalog(enUS);
        const keysZh = [...new Set(Object.keys(flatZh).map(baseKey))].sort();
        const keysEn = [...new Set(Object.keys(flatEn).map(baseKey))].sort();
        expect(keysEn).toEqual(keysZh);
        for (const [key, value] of Object.entries(flatZh)) {
            expect({locale: "zh-CN", key, empty: value.trim() === ""}).toEqual({locale: "zh-CN", key, empty: false});
        }
        for (const [key, value] of Object.entries(flatEn)) {
            expect({locale: "en-US", key, empty: value.trim() === ""}).toEqual({locale: "en-US", key, empty: false});
        }
    });

    it("数量键在中文提供 _other，在英文提供 _one 与 _other", () => {
        const keysZh = Object.keys(flattenCatalog(zhCN));
        const keysEn = Object.keys(flattenCatalog(enUS));
        for (const pluralKey of ["dialog.chapters", "dialog.words"]) {
            expect(keysZh.filter((key) => baseKey(key) === pluralKey)).toEqual([`${pluralKey}_other`]);
            expect(keysEn.filter((key) => baseKey(key) === pluralKey).sort()).toEqual([`${pluralKey}_one`, `${pluralKey}_other`]);
        }
    });

    it("errors 分组完整覆盖全部导出错误码及前端传输/保存阻断码", () => {
        const flatZh = flattenCatalog(zhCN);
        for (const code of [...EXPORT_ERROR_CODES, "network", "save-blocked"]) {
            expect(typeof flatZh[`errors.${code}`]).toBe("string");
            expect(flatZh[`errors.${code}`]!.length).toBeGreaterThan(0);
        }
    });
});
