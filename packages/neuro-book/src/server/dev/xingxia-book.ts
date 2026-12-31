/**
 * 星瑕样本的“这本书”那一层（`xingxia.ts` 的 `book`）：简介、主题色、封面与开书契约，书籍信息窗口打开就是一本完整的书。基础数据不动：
 * e2e 按条目数与书的外观定位，要它的另带这一层。
 *
 * 契约是“一起开书”落盘的那种写法（plugins/book-opening/web/landing.ts）：一条底稿、几条规矩，与作者自己立的没有区别。这里照写而不引用
 * 那边的代码：写错了读不回来，`xingxia.test.ts` 用产品读契约的模型核对。
 */

import {readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {WorldService} from "@notnotype/nb-canon/node";

import {XINGXIA_COVER_JPEG_BASE64} from "./xingxia-cover";

const DESCRIPTION = "灾变之后，星瑕瞒着妹妹做了魔法少女，靠一层认知滤镜扮回从前的哥哥。她想修补这个家，星瑾却早不信他了。";
const COLOR = "#1d4ed8";
const COVER = "cover.jpg";

/** 写封面，补上身份文件里还没有的几项；已经有的（新建时作者填的简介、换过的颜色）不动。 */
export async function dressXingxia(target: string): Promise<void> {
    const file = join(target, ".nbook", "project.json");
    const identity = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    if (identity.cover === undefined) await writeFile(join(target, COVER), Buffer.from(XINGXIA_COVER_JPEG_BASE64, "base64"));
    await writeFile(file, `${JSON.stringify({description: DESCRIPTION, color: COLOR, cover: COVER, ...identity}, null, 4)}\n`);
}

export async function writePactSample(service: WorldService): Promise<void> {
    const result = await service.editEntries({
        requestId: "xingxia-pact", by: {kind: "author"}, what: "creative", baseVersion: service.status().version, title: "立下开书契约",
        ops: [
            {op: "create", id: "tmp:notes", entry: {
                name: "开书底稿", kind: "底稿", summary: "退隐的最强魔法少女卸下星辉，变回哥哥，回家照看疏远的妹妹。",
                text: [
                    "基调：现代都市、治愈、克制",
                    "主角与所求：星瑕，蓝星最强的魔法少女，如今装作瘦高的哥哥。最想要星瑾再信自己一次。",
                    "谁在挡路：对策委员会。先安了莫须有的罪名，又对外装作她仍在职。",
                    "失败会失去：星瑾。那几年一个电话都没打，再走一次就回不来了。",
                ],
            }},
            {op: "create", id: "tmp:rule", entry: {name: "认知滤镜", kind: "世界规则", summary: "维持哥哥的样子，一刻也不能松", text: ["代价：每多撑一会儿，魔力就少一点"]}},
        ],
    });
    if (!result.ok) throw new Error(`契约样本发布失败：${JSON.stringify(result.failure)}`);
}
