/**
 * 内置检查“文件夹清单”（docs/specs/workspace/folder-kinds.md 的清单检查项）的判定：真实临时目录与真实符号链接，经与应用相同的磁盘读取
 * （`diskFiles`）。修复的写入要经文件服务落在会话名下，在 `projects/agent-tools.test.ts` 的真实内核里测；
 * 这里只看“哪些问题、在哪、可不可修”。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {diskFiles} from "nbook/plugins/projects/backend/check/disk";

import {manifestsCheck} from "./manifests";

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-files", "manifests-check");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 按 `{路径: 内容}` 在新目录里造出一本书；路径以 `/` 结尾的是目录。 */
async function book(files: Readonly<Record<string, string>>): Promise<string> {
    counter += 1;
    const root = join(tmp, `book-${String(counter)}`);
    await mkdir(root, {recursive: true});
    for (const [path, content] of Object.entries(files)) {
        if (path.endsWith("/")) await mkdir(join(root, path), {recursive: true});
        else {
            await mkdir(join(root, path, ".."), {recursive: true});
            await writeFile(join(root, path), content);
        }
    }
    return root;
}

const run = async (root: string): Promise<string[]> => (await manifestsCheck.run({root, project: null, files: diskFiles(root)})).map((issue) => `${issue.severity} ${issue.code} ${issue.path}${issue.fixable ? " fixable" : ""}`);

const manifest = (...items: string[]): string => `<content>${items.join("")}</content>`;

describe("文件夹清单检查", () => {
    test("清单与磁盘一致、没有内容文件夹的作品：没有问题；content.xml 与 index.md 不要求列入", async () => {
        expect(await run(await book({"notes/a.md": "x"}))).toEqual([]);
        const root = await book({
            "chapters.content/content.xml": manifest('<item name="a.md"/>', '<item name="part"><item name="b.md"/></item>'),
            "chapters.content/a.md": "甲",
            "chapters.content/part/index.md": "卷首",
            "chapters.content/part/b.md": "乙",
        });
        expect(await run(root)).toEqual([]);
    });

    test("点开头的名字与别的名字同判：清单列了且在的不报缺失，没列入的与资源管理器一样报未列入、但不交给成批修复", async () => {
        const root = await book({
            "chapters.content/content.xml": manifest('<item name=".draft.md"/>', '<item name=".gone.md"/>'),
            "chapters.content/.draft.md": "草稿",
            "chapters.content/.extra": "未列入",
        });
        expect((await run(root)).sort()).toEqual([
            "warning manifest-missing chapters.content/.gone.md fixable",
            "warning manifest-unlisted chapters.content/.extra",
        ]);
    });

    test("未列入与缺失：给出作品内的相对路径、警告级、可修；嵌套一层的缺失也查到", async () => {
        const root = await book({
            "chapters.content/content.xml": manifest('<item name="a.md"/>', '<item name="gone.md"/>', '<item name="part"><item name="inner-gone.md"/></item>'),
            "chapters.content/a.md": "甲",
            "chapters.content/b.md": "乙",
            "chapters.content/part/c.md": "丙",
        });
        expect((await run(root)).sort()).toEqual([
            "warning manifest-missing chapters.content/gone.md fixable",
            "warning manifest-missing chapters.content/part/inner-gone.md fixable",
            "warning manifest-unlisted chapters.content/b.md fixable",
            "warning manifest-unlisted chapters.content/part/c.md fixable",
        ]);
    });

    test("清单缺失、读不懂、条目名不合法或重名：错误级、不可修，各给对应的码", async () => {
        expect(await run(await book({"a.content/index.md": "无清单"}))).toEqual(["error manifest-invalid a.content/content.xml"]);
        expect(await run(await book({"a.content/content.xml": "<content><oops/></content>"}))).toEqual(["error manifest-invalid a.content/content.xml"]);
        expect(await run(await book({"a.content/content.xml": "不是 XML"}))).toEqual(["error manifest-invalid a.content/content.xml"]);
        expect(await run(await book({"a.content/content.xml": manifest('<item name="x/y"/>')}))).toEqual(["error manifest-item-name a.content/content.xml"]);
        expect(await run(await book({"a.content/content.xml": manifest('<item name="x"/>', '<item name="x"/>')}))).toEqual(["error manifest-item-name a.content/content.xml"]);
    });

    test("活页夹不进、嵌套的内容文件夹各查各的清单（外层不把它的内容当未列入项逐个查）、符号链接不跟随", async () => {
        const root = await book({
            "story.binder/anything.md": "活页夹的清单归剧情",
            "outer.content/content.xml": manifest('<item name="inner.content"/>'),
            "outer.content/inner.content/content.xml": manifest('<item name="x.md"/>'),
            "outer.content/inner.content/x.md": "x",
            "outer.content/inner.content/y.md": "y",
        });
        await symlink(join(root, "outer.content"), join(root, "link.content"));
        expect(await run(root)).toEqual(["warning manifest-unlisted outer.content/inner.content/y.md fixable"]);
    });

    test("目录名带 .content 但是个文件、或在 node_modules 里：不当内容文件夹", async () => {
        const root = await book({"x.content": "是文件", "node_modules/p/a.content/index.md": "不查"});
        expect(await run(root)).toEqual([]);
    });
});
