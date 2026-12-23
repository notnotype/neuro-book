/** 初始化段 `nbook.canon.entries`（docs/specs/runtime/projects.md 输出 36）：在真实临时目录里跑，再用世界宿主读回来。 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {ENTRIES_SECTION_ID} from "./backend/entries-section";
import {canonTemplateSections, WORLD_SECTION_ID} from "./backend/template-sections";
import {createWorldHost} from "./backend/world-host";
import {BUILTIN_COMPONENTS, PERSON_COMPONENT, REL_COMPONENT} from "./shared/components";

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "entries-section");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function freshProject(): Promise<string> {
    counter += 1;
    const root = join(tmp, `project-${String(counter)}`);
    await mkdir(join(root, ".nbook"), {recursive: true});
    await writeFile(join(root, ".nbook", "project.json"), `${JSON.stringify({schema: 1, id: "11111111-1111-4111-8111-111111111111", title: "测试书"})}\n`);
    return root;
}

const run = (id: string, root: string, options: Record<string, string | boolean>) => canonTemplateSections[id]!.run({root, title: "测试书", options, signal: undefined});

/** 打开世界，把顶层条目连同字段读回来。 */
async function readBack(root: string) {
    const host = createWorldHost(root, () => undefined);
    try {
        host.setComponents(BUILTIN_COMPONENTS);
        const service = await host.ready();
        if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
        const page = service.tree(null, undefined, 500);
        if (page === "cursor-stale") throw new Error("条目树的游标过期");
        return page.items.map((item) => ({id: item.id, name: item.name, kind: item.type, entry: service.entry(item.id, {kind: "initial"}, "actual")}));
    } finally {
        await host.stop();
    }
}

const PEOPLE = {
    title: "一起开书",
    entries: [
        {name: "临渊城律", kind: "世界规则", summary: "谎言会显形。", text: ["说谎的人影子会变淡。", "代价：影子耗尽的人不再被记得。"]},
        {name: "陆沉舟", kind: "人物", summary: "守塔人", replaces: "主角", components: [{type: PERSON_COMPONENT, fields: {身份: "守塔人", 性格: "寡言"}}]},
        {name: "闻笙", kind: "人物", summary: "来客", components: [{type: PERSON_COMPONENT, fields: {身份: "来客"}}]},
    ],
    relations: [{from: 1, to: 2, label: "欠她一条命"}],
};

describe("Spec projects 输出 36：entries 段", () => {
    it("在空世界里写下条目、字段、正文与关系", async () => {
        const root = await freshProject();
        await run(ENTRIES_SECTION_ID, root, {entries: JSON.stringify(PEOPLE)});
        const entries = await readBack(root);
        expect(entries.map(({name, kind}) => [name, kind]).sort()).toEqual([["临渊城律", "世界规则"], ["闻笙", "人物"], ["陆沉舟", "人物"]].sort());
        const hero = entries.find((entry) => entry.name === "陆沉舟")!;
        const guest = entries.find((entry) => entry.name === "闻笙")!;
        const source = JSON.stringify(hero.entry);
        expect(source).toContain("寡言");
        expect(source).toContain("欠她一条命");
        expect(source).toContain(guest.id);
        expect(source).toContain(REL_COMPONENT);
        expect(JSON.stringify(entries.find((entry) => entry.name === "临渊城律")!.entry)).toContain("影子耗尽");
    });

    it("题材底稿的占位主角改成真正的人物，不多出一个主角", async () => {
        const root = await freshProject();
        await run(WORLD_SECTION_ID, root, {preset: "xianxia"});
        await run(ENTRIES_SECTION_ID, root, {entries: JSON.stringify(PEOPLE)});
        const entries = await readBack(root);
        expect(entries.map((entry) => entry.name).sort()).toEqual(["临渊城律", "引气诀", "青云宗", "闻笙", "陆沉舟"].sort());
        const hero = JSON.stringify(entries.find((entry) => entry.name === "陆沉舟")!.entry);
        expect(hero).toContain("寡言");
        expect(hero).toContain("守塔人");
        expect(hero).not.toContain("刚入山门");
    });

    it.each([
        ["不是 JSON", "{"],
        ["没有条目", JSON.stringify({title: "x", entries: []})],
        ["关系指向不存在的条目", JSON.stringify({title: "x", entries: [{name: "甲", kind: "人物"}], relations: [{from: 0, to: 3, label: "朋友"}]})],
    ])("%s：抛错", async (_name, entries) => {
        const root = await freshProject();
        await expect(run(ENTRIES_SECTION_ID, root, {entries})).rejects.toThrow("条目段");
    });
});
