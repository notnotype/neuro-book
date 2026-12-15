/**
 * 内置检查“文件夹清单”（docs/specs/workspace/folder-kinds.md 的“清单检查项”，runtime.projects 输出 27）：对作品里的每个内容
 * 文件夹（`*.content`）查四种问题：清单不合法、条目名不合法、目录里有文件而清单没列入、清单列了而文件不存在。检查按磁盘读，
 * 不改清单；可修的两种（未列入、缺失）由 `fix` 经交进来的会话写入接口做，规则与资源管理器里“加入未列入项”“移除缺失条目”相同
 * （`include`、`drop`）。
 *
 * 活页夹（`*.binder`）的清单归剧情插件，这里不进它里面；内容文件夹里嵌套的内容文件夹有自己的清单（`placeOf` 取最近的内容
 * 祖先），所以外层的检查到它为止，它自己作为一棵树另查。
 *
 * 磁盘上与清单对照的名字：名字以 `.` 开头的也算，与资源管理器一致（它不隐藏点开头的文件，把没列入的当“未列入项”）；两侧
 * 同一个判据，否则清单列了点开头的文件会被报成缺失，`fix` 还会把这条有效条目移除。内容根上的 `content.xml` 与节点自己的
 * `index.md` 不进清单（`listable`）。未列入的目录不往里查：它的子项在清单里没有这一层，加入这个目录之后再查一遍才有意义。
 */

import type {CheckContext, CheckEntryKind, CheckImplementation, CheckIssue, FixContext} from "nbook/plugins/projects/shared/check";

import {BODY_NAME, compareEntries, folderKindOf, MANIFEST_NAME, parseManifest} from "../folder-kinds";
import type {ManifestItem} from "../folder-kinds";

export const MANIFESTS_CHECK_ID = "nbook.files.manifests";
export const MANIFESTS_CHECK_DECLARATION = {title: "文件夹清单", description: "内容文件夹的清单是否合法，清单与磁盘上的文件是否一致"} as const;

/** 找内容文件夹时最多看这么多个目录：路径极深或极多的作品不拖住检查，超出时给一条提示。 */
const SCAN_LIMIT = 5000;

const join = (...parts: ReadonlyArray<string>): string => parts.filter((part) => part !== "").join("/");

const unlisted = "manifest-unlisted";
const missing = "manifest-missing";

/** 找出作品里全部内容文件夹的路径：跳过隐藏目录、`node_modules` 与活页夹；符号链接不跟随。 */
async function findTrees(context: CheckContext): Promise<{readonly trees: string[]; readonly truncated: boolean}> {
    const trees: string[] = [];
    const pending = [""];
    let scanned = 0;
    while (pending.length > 0) {
        const directory = pending.shift() as string;
        const entries = await context.files.list(directory);
        if (entries === null) continue;
        for (const entry of [...entries].sort(compareEntries)) {
            if (entry.kind !== "directory" || entry.name.startsWith(".") || entry.name === "node_modules") continue;
            const kind = folderKindOf(entry.name);
            if (kind === "binder") continue;
            scanned += 1;
            if (scanned > SCAN_LIMIT) return {trees, truncated: true};
            const path = join(directory, entry.name);
            if (kind === "content") trees.push(path);
            pending.push(path);
        }
    }
    return {trees, truncated: false};
}

/** 一层的对照：磁盘上的子项与清单这一层的条目。 */
async function compareLevel(context: CheckContext, tree: string, level: ReadonlyArray<string>, items: ReadonlyArray<ManifestItem>, found: CheckIssue[]): Promise<void> {
    const directory = join(tree, ...level);
    const disk = await context.files.list(directory);
    if (disk === null) return;
    const byName = new Map<string, CheckEntryKind>();
    for (const entry of disk) {
        if (level.length === 0 ? entry.name === MANIFEST_NAME : entry.name === BODY_NAME) continue;
        byName.set(entry.name, entry.kind);
    }
    const listed = new Set(items.map((item) => item.name));
    for (const [name, kind] of [...byName].sort((a, b) => compareEntries({name: a[0], kind: a[1]}, {name: b[0], kind: b[1]}))) {
        if (listed.has(name)) continue;
        // 点开头的未列入项照报（与资源管理器同判），但不交给 project_fix 成批加入：多半是系统或工具留下的（.DS_Store、编辑器的
        // 临时文件），要列入的由用户在资源管理器里逐个加。
        const hidden = name.startsWith(".");
        found.push({code: unlisted, path: join(directory, name), severity: "warning", message: `${kind === "directory" ? "目录" : "文件"}在磁盘上，清单没有列入${hidden ? "（点开头的不自动加入，要列入请在资源管理器里加）" : ""}`, fixable: !hidden});
    }
    for (const item of items) {
        const kind = byName.get(item.name);
        if (kind === undefined) {
            found.push({code: missing, path: join(directory, item.name), severity: "warning", message: "清单列了这一项，磁盘上没有它", fixable: true});
            continue;
        }
        // 嵌套的内容文件夹有自己的清单，由它自己那一棵树查。
        if (kind === "directory" && folderKindOf(item.name) !== "content") await compareLevel(context, tree, [...level, item.name], item.children, found);
    }
}

async function checkTree(context: CheckContext, tree: string, found: CheckIssue[]): Promise<void> {
    const manifest = join(tree, MANIFEST_NAME);
    const present = await context.files.stat(manifest);
    const invalid = (message: string): void => void found.push({code: "manifest-invalid", path: manifest, severity: "error", message, fixable: false});
    if (present === null) return invalid(`${MANIFEST_NAME} 不存在，这个文件夹按普通文件夹显示`);
    const text = present.kind === "file" ? await context.files.read(manifest) : null;
    if (text === null) return invalid(`${MANIFEST_NAME} 读不出来（不是普通文件、不是 UTF-8 文本或超过 1 MiB）`);
    const parsed = parseManifest(text);
    if (!parsed.ok) {
        found.push({code: parsed.names === true ? "manifest-item-name" : "manifest-invalid", path: manifest, severity: "error", message: parsed.detail, fixable: false});
        return;
    }
    await compareLevel(context, tree, [], parsed.items, found);
}

/** 从问题的路径找回它在清单里的树：`tree` 是问题路径往上第一个内容文件夹的路径。 */
function treeOf(path: string): string {
    const segments = path.split("/");
    for (let at = segments.length - 2; at >= 0; at -= 1) if (folderKindOf(segments[at] as string) === "content") return segments.slice(0, at + 1).join("/");
    return "";
}

export const manifestsCheck: CheckImplementation = {
    run: async (context) => {
        const {trees, truncated} = await findTrees(context);
        const found: CheckIssue[] = [];
        for (const tree of trees) await checkTree(context, tree, found);
        if (truncated) found.push({code: "scan-truncated", path: "", severity: "info", message: `作品里的目录太多，只查了前 ${String(SCAN_LIMIT)} 个目录里的内容文件夹`, fixable: false});
        return found;
    },

    fix: async (context: FixContext, issues) => {
        const fixed: CheckIssue[] = [];
        const left: CheckIssue[] = [];
        // 同一份清单里的修改按树分组、组内按路径顺序，输出稳定；一项失败不拦后面的。
        const todo = issues.filter((issue) => issue.fixable && (issue.code === unlisted || issue.code === missing)).sort((a, b) => treeOf(a.path).localeCompare(treeOf(b.path)) || a.path.localeCompare(b.path));
        for (const issue of todo) {
            const address = context.address(issue.path);
            const result = issue.code === unlisted ? await context.write.include(address) : await context.write.drop(address);
            if (!result.ok) {
                left.push({...issue, message: `${issue.message}；修复没成：${result.code}（${result.detail}）`});
                continue;
            }
            const partial = result.value.manifests ?? [];
            if (partial.length > 0) left.push({...issue, message: `${issue.message}；修复没成：${partial.map((entry) => entry.detail).join("；")}`});
            else fixed.push(issue);
        }
        return {fixed, left};
    },
};
