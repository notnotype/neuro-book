/**
 * 给星瑕样本作品加一个“主文字里有没登记的标签”的条目（`canon-tags.e2e.ts` 的“需要插件”一例用）；由 Bun 跑：
 *
 *   bun e2e/support/seed-needs-plugin.ts <作品目录>
 *
 * 没登记的大写标签只有在条目的主文字里已经有规范写法相同的才能存（canon.rendering 输出 19 的基线），界面与 Agent 的入口都写不进第一份。
 * 所以这里像插件还装着时那样：世界宿主登记一个 `Gauge`，把带 `<Gauge … />` 的条目发布进作品日志，然后停掉。之后产品服务端
 * 打开这部作品时没有任何插件登记 `Gauge`，条目里存着的就是“没登记的标签”（插件被卸载、第三方插件没装的真实情形）。
 * 作品目录必须是 `scripts/canon-sample.ts` 生成的、且没有被别的进程打开。
 */

import type {Entry, WriteRequest} from "@notnotype/nb-canon";

import {createWorldHost} from "../../src/plugins/canon/backend/world-host";
import {BUILTIN_COMPONENTS, PERSON_COMPONENT} from "../../src/plugins/canon/shared/components";

/** 条目的名字；用例里按它打开条目页。 */
export const NEEDS_PLUGIN_ENTRY = "仪表员";
/** 存在主文字里的没登记的标签的规范写法。 */
export const NEEDS_PLUGIN_TAG = '<Gauge of="panel.魔力" />';

const root = process.argv[2];
if (root === undefined) {
    console.error("用法：bun e2e/support/seed-needs-plugin.ts <作品目录>");
    process.exit(2);
}

const problems: string[] = [];
const host = createWorldHost(root, (input) => {
    if (input.level === "error") problems.push(`${input.event}: ${input.message}`);
});
try {
    host.setComponents(BUILTIN_COMPONENTS);
    host.setTags([
        {
            plugin: "test.seed",
            declaration: {
                id: "test.seed.Gauge",
                title: "仪表",
                attributes: {of: {label: "读数", kind: "address", required: true}},
                usage: "把一个数画成仪表。",
                looks: "一个圆形仪表。",
                example: NEEDS_PLUGIN_TAG,
            },
        },
    ]);
    const service = await host.ready();
    if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
    const entry: Entry = {
        id: "tmp:needs-plugin",
        type: PERSON_COMPONENT,
        parent: null,
        folder: "",
        order: 0,
        init: {
            name: NEEDS_PLUGIN_ENTRY,
            aliases: [],
            summary: "",
            text: [{id: "b1", source: `读数：${NEEDS_PLUGIN_TAG}\n\n旁边还有一段普通的字。`}],
            data: {character: {type: PERSON_COMPONENT, version: 1, enabled: true, fields: {性格: null}}},
        },
    };
    const request: WriteRequest = {requestId: "seed-needs-plugin", by: {kind: "author"}, what: "edit", title: NEEDS_PLUGIN_ENTRY, baseVersion: service.status().version, puts: [{ref: {kind: "entry", id: entry.id}, after: entry}]};
    const result = await service.publish(request);
    if (!result.ok) throw new Error(`发布失败：${JSON.stringify(result.failure)}`);
    await service.idle();
    if (problems.length > 0) throw new Error(`世界报了错：\n${problems.join("\n")}`);
} finally {
    await host.stop();
}
console.log(JSON.stringify({entry: NEEDS_PLUGIN_ENTRY}));
