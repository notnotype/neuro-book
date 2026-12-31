/**
 * canon 提供的作品模板初始化段（docs/specs/runtime/projects.md 输出 31、33、验收 25 到 27）：在真实临时目录里跑，
 * 再用世界宿主把写出的东西读回来。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {validateCalendar} from "@notnotype/nb-time";

import {sniffCoverType} from "nbook/plugins/projects/shared/cover";

import {BUILTIN_COMPONENTS} from "./shared/components";
import {canonTemplateSections, SAMPLE_XINGXIA_SECTION_ID, WORLD_SECTION_ID} from "./backend/template-sections";
import {createWorldHost} from "./backend/world-host";
import {BINDER_DIR} from "./shared/binder-files";

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "template-sections");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 一个刚建好的作品目录：只有身份文件，与新建流程交给初始化阶段时一样。 */
async function freshProject(): Promise<string> {
    counter += 1;
    const root = join(tmp, `project-${String(counter)}`);
    await mkdir(join(root, ".nbook"), {recursive: true});
    await writeFile(join(root, ".nbook", "project.json"), `${JSON.stringify({schema: 1, id: "11111111-1111-4111-8111-111111111111", title: "测试书"})}\n`);
    return root;
}

/** 打开作品的世界，列出顶层条目名。 */
async function entryNames(root: string): Promise<string[]> {
    const host = createWorldHost(root, () => undefined);
    try {
        host.setComponents(BUILTIN_COMPONENTS);
        const service = await host.ready();
        if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
        const page = service.tree(null, undefined, 500);
        if (page === "cursor-stale") throw new Error("条目树的游标过期");
        return page.items.map((item) => item.name).sort();
    } finally {
        await host.stop();
    }
}

const run = (id: string, root: string, options: Record<string, string | boolean>) => canonTemplateSections[id]!.run({root, title: "测试书", options, signal: undefined});

describe("Spec projects 输出 31：world 段", () => {
    it("仙侠题材：项目层设置里有合法的历法，世界里读得到示例条目", async () => {
        const root = await freshProject();
        await run(WORLD_SECTION_ID, root, {preset: "xianxia"});

        const settings = JSON.parse(await readFile(join(root, ".nbook", "settings.json"), "utf8")) as Record<string, unknown>;
        expect(Object.keys(settings)).toEqual(["nbook.canon/calendar"]);
        expect(validateCalendar(settings["nbook.canon/calendar"]).ok).toBe(true);
        expect(await entryNames(root)).toEqual(["主角", "引气诀", "青云宗"]);
    });

    it("都市题材用公历：不写历法设置，仍写示例条目", async () => {
        const root = await freshProject();
        await run(WORLD_SECTION_ID, root, {preset: "urban"});
        expect(await readdir(join(root, ".nbook"))).not.toContain("settings.json");
        expect(await entryNames(root)).toEqual(["主角", "常去的咖啡馆"]);
    });

    it("不认识的题材抛错，不写世界", async () => {
        const root = await freshProject();
        await expect(run(WORLD_SECTION_ID, root, {preset: "scifi"})).rejects.toThrow("scifi");
        expect(await readdir(join(root, ".nbook"))).toEqual(["project.json"]);
    });

    it("已经取消：不写任何东西", async () => {
        const root = await freshProject();
        const controller = new AbortController();
        controller.abort(new Error("取消了"));
        await expect(canonTemplateSections[WORLD_SECTION_ID]!.run({root, title: "x", options: {preset: "fantasy"}, signal: controller.signal})).rejects.toThrow("取消了");
        expect(await readdir(join(root, ".nbook"))).toEqual(["project.json"]);
    });
});

describe("Spec projects 输出 33：sample-xingxia 段", () => {
    it("写进已有身份文件的目录：正文三章、世界条目都在，封面与简介补上，书名、id 与作者填过的不动", async () => {
        const root = await freshProject();
        const identity = {...JSON.parse(await readFile(join(root, ".nbook", "project.json"), "utf8")) as Record<string, unknown>, color: "#b4376c"};
        await writeFile(join(root, ".nbook", "project.json"), JSON.stringify(identity));
        await run(SAMPLE_XINGXIA_SECTION_ID, root, {});

        const dressed = JSON.parse(await readFile(join(root, ".nbook", "project.json"), "utf8")) as Record<string, unknown>;
        expect(dressed).toMatchObject(identity);
        expect(dressed.description).toBeString();
        expect(sniffCoverType(await readFile(join(root, String(dressed.cover))))).toBe("image/jpeg");
        const chapters = (await readdir(join(root, BINDER_DIR))).filter((name) => name.endsWith(".md"));
        expect(chapters.length).toBe(3);
        expect((await entryNames(root)).length).toBeGreaterThan(5);
    }, 60_000);

    it("目录里已有别的东西时拒绝，不覆盖", async () => {
        const root = await freshProject();
        await writeFile(join(root, "我的章节.md"), "已有正文");
        await expect(run(SAMPLE_XINGXIA_SECTION_ID, root, {})).rejects.toThrow("不是空的");
        expect(await readFile(join(root, "我的章节.md"), "utf8")).toBe("已有正文");
    });
});
