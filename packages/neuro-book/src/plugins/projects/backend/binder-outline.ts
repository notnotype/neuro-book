/**
 * 一部作品的卷数与章数（docs/specs/runtime/projects.md 输出第 17 条）：读活页夹清单 `binder.xml` 数出来，不经项目实例，作品没打开时也给得出。
 * 清单只有几 KB，书架每次取数时现读，不另存一份会过时的数。清单的写法见 docs/specs/workspace/folder-kinds.md；这里只数，不校验编号与
 * 重复：校验归打开这本书的世界引擎，它会给作者报出问题。
 */

import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {XMLParser, XMLValidator} from "fast-xml-parser";

import {BINDER_DIR} from "nbook/plugins/canon/shared/contracts";

import type {ShelfOutline} from "../shared/contracts";

const MANIFEST = "binder.xml";
const parser = new XMLParser({preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "", parseAttributeValue: false, parseTagValue: false, ignoreDeclaration: true});

type Node = Readonly<Record<string, unknown>> & {readonly ":@"?: Readonly<Record<string, unknown>>};
const childrenOf = (node: Node, tag: string): readonly Node[] => (Array.isArray(node[tag]) ? node[tag] as readonly Node[] : []);

function chaptersUnder(nodes: readonly Node[]): number {
    return nodes.reduce((sum, node) => sum + (Object.hasOwn(node, "chapter") ? 1 : 0) + chaptersUnder(childrenOf(node, "group")), 0);
}

/** 没有清单（没有活页夹的作品）为 null；清单坏了抛错，由调用方记诊断。卷是最外层有名字的分组，嵌在里面的分组不另算一卷。 */
export async function binderOutline(projectPath: string): Promise<ShelfOutline | null> {
    let text: string;
    try {
        text = await readFile(join(projectPath, BINDER_DIR, MANIFEST), "utf8");
    } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === "ENOENT" || code === "ENOTDIR") return null;
        throw error;
    }
    const valid = XMLValidator.validate(text);
    if (valid !== true) throw new Error(`${MANIFEST} line ${String(valid.err.line)}: ${valid.err.msg}`);
    const root = (parser.parse(text) as readonly Node[]).find((node) => Object.hasOwn(node, "binder"));
    if (root === undefined) throw new Error(`${MANIFEST} has no <binder> root`);
    const top = childrenOf(root, "binder");
    const named = (node: Node): boolean => Object.hasOwn(node, "group") && String(node[":@"]?.title ?? "").trim() !== "";
    return {volumes: top.filter(named).length, chapters: chaptersUnder(top)};
}
