/**
 * `nbook.canon` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：两种语言的键一一对应，命名空间是插件 id。
 */

import {describe, expect, it} from "bun:test";
import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {descriptor} from "./plugin";
import {PLOT_TEXT_NAMESPACE} from "./shared/text";

describe("nbook.plot 的目录", () => {
    it("两种语言的键一一对应，占位符相同；命名空间是插件 id", () => {
        const zh = flattenCatalog(zhCN);
        const en = flattenCatalog(enUS);
        // 英文的单复数是两条（`_one`、`_other`），按不带后缀的键比。
        const bare = (key: string) => key.replace(/_(?:one|other)$/u, "");
        expect([...new Set(Object.keys(en).map(bare))].sort()).toEqual(Object.keys(zh).sort());
        const slots = (value: string) => [...new Set([...value.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]))].sort();
        for (const key of Object.keys(en)) expect({key, slots: slots(en[key]!)}).toEqual({key, slots: slots(zh[bare(key)]!)});
        expect(PLOT_TEXT_NAMESPACE).toBe(descriptor.id);
    });

    it("两张全书画布的对照全站只叫“全书剧情双视图”（英文 Dual Plot View），没有旧叫法", async () => {
        const root = join(import.meta.dir, "..");
        const banned = /双屏对照|对照编排|双视图对照|剧情画布|dual[- ]screen|side-by-side view|plot canvas|\bdual view\b/iu;
        const hits: string[] = [];
        for await (const file of new Bun.Glob("*/locales/*.json").scan({cwd: root})) {
            for (const [key, value] of Object.entries(flattenCatalog(JSON.parse(await readFile(join(root, file), "utf8"))))) {
                if (banned.test(value)) hits.push(`${file} ${key}: ${value}`);
            }
        }
        expect(hits).toEqual([]);
        expect(flattenCatalog(zhCN)["titleItems.dualView"]).toBe("全书剧情双视图");
        expect(flattenCatalog(enUS)["titleItems.dualView"]).toBe("Dual Plot View");
    });
});
