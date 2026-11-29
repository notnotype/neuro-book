/**
 * 星瑕样本的登记标签那一层（`xingxia.ts` 的 `tags`，w00055 t06）：在星瑕的主文字末尾加一块，放内置的进度条与次数点
 * （docs/specs/canon/tags.md 输出 7），开发服务一打开就看得到它们。基础数据不动：e2e 按条目数与文字定位，要它们的另带这一层。
 */

import type {WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import type {NameIndex} from "./xingxia-plot";

type StoredEntry = {readonly init: {readonly text: ReadonlyArray<{readonly id: string; readonly source: string}>} & Record<string, unknown>} & Record<string, unknown>;

/** 加的那一块：魔力配上限画成进度条，回溯画成三个点（名字取字段的显示名“今天还能回溯”）。 */
export const TAG_SAMPLE_BLOCK = '<StatBar of="panel.魔力" max="panel.魔力上限" label="魔力" />\n\n<Pips of="panel.回溯" count="3" />';

export async function writeTagSample(service: WorldService, idOf: NameIndex): Promise<void> {
    const id = idOf("星瑕");
    const entry = service.object({kind: "entry", id}).object as StoredEntry;
    const taken = new Set(entry.init.text.map((block) => block.id));
    let n = entry.init.text.length + 1;
    while (taken.has(`b${String(n)}`)) n += 1;
    const after = {...entry, init: {...entry.init, text: [...entry.init.text, {id: `b${String(n)}`, source: TAG_SAMPLE_BLOCK}]}};
    const result = await service.publish({requestId: "xingxia-tags", by: {kind: "author"}, what: "edit", title: "进度条与次数点", baseVersion: service.status().version, puts: [{ref: {kind: "entry", id}, after} as WriteRequest["puts"][number]]});
    if (!result.ok) throw new Error(`标签样本发布失败：${JSON.stringify(result.failure)}`);
}
