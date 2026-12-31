/**
 * 端到端用例核对磁盘用：打开一份作品的副本，写出一章的节拍与一个人物的一个字段在章末的值。由 Bun 跑：
 *
 *   bun e2e/support/read-plot.ts <作品目录> <副本放哪> <章> <人物名> <字段路径>
 *
 * 读副本：应用还开着，那一份世界有它的锁。
 */

import {cp} from "node:fs/promises";

import {valueAt} from "@notnotype/nb-canon";

import {createWorldHost} from "../../src/plugins/canon/backend/world-host";
import {BUILTIN_COMPONENTS} from "../../src/plugins/canon/shared/components";
import {chapterTellingsView} from "../../src/plugins/plot/core/beats/read";
import {draftMarkOf} from "../../src/plugins/plot/core/split/align";
import {PLOT_COMPONENTS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_RECORDS} from "../../src/plugins/plot/shared/declarations";
import type {StoryChange} from "@notnotype/nb-canon/schema";

const PLOT = "nbook.plot";
const [book, copy, chapter, person, path] = process.argv.slice(2) as [string, string, string, string, string];
await cp(book, copy, {recursive: true});
const host = createWorldHost(copy, () => undefined);
try {
    host.setComponents([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS]);
    host.setMarks(PLOT_MARKS.map((declaration) => ({plugin: PLOT, declaration})));
    host.setRecords(PLOT_RECORDS.map((declaration) => ({plugin: PLOT, declaration})));
    host.setDiagnostics(PLOT_DIAGNOSTICS.map((declaration) => ({plugin: PLOT, declaration})));
    const service = await host.ready();
    if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
    const {view} = service.snapshot();
    const beats = [...new Set(chapterTellingsView(view, chapter).map((item) => item.changeId))].map((id) => {
        const change = view.object({kind: "change", id}) as StoryChange;
        return {id, text: change.text, quote: draftMarkOf(change)?.quote ?? null};
    });
    const entry = view.entries().find((item) => item.init.name === person)!;
    const found = view.entry(entry.id, {kind: "chapter", chapter, edge: "end"}, "planned");
    if (found === null || typeof found === "string") throw new Error(`读不出 ${person}：${found ?? "没有"}`);
    console.log(JSON.stringify({beats, value: valueAt(found, path).value ?? null}));
} finally {
    await host.stop();
}
