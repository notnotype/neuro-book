/**
 * 四个视图各列哪些根（docs/specs/workbench/files-explorer.md 的“四个视图”）。按方案自己报的信息分，不按名字认：别的插件注册的
 * 方案照它的分组落到对应的视图。
 */

import type {RootState} from "./model";

export type ExplorerViewKind = "files" | "sessions" | "agent" | "reference";

/** 一个操作针对哪个视图；`all` 是不分视图的整棵树（官网的演示与测试这么用）。 */
export type ViewScope = ExplorerViewKind | "all";

export const EXPLORER_VIEW_KINDS: readonly ExplorerViewKind[] = ["files", "sessions", "agent", "reference"];

/** 文件视图沿用拆分之前的 id：布局记录里存的是它。 */
export const EXPLORER_VIEW_IDS: Readonly<Record<ExplorerViewKind, string>> = {
    files: "nbook.explorer",
    sessions: "nbook.explorer.sessions",
    agent: "nbook.explorer.agent",
    reference: "nbook.explorer.reference",
};

export const viewKindOfId = (viewId: string): ExplorerViewKind | null => EXPLORER_VIEW_KINDS.find((kind) => EXPLORER_VIEW_IDS[kind] === viewId) ?? null;

export function viewKindOfRoot(root: Pick<RootState, "kind" | "group" | "mounts">): ExplorerViewKind {
    if (root.kind === "local") return "files";
    if (root.mounts === "session") return "sessions";
    return root.group === "reference" ? "reference" : "agent";
}

/** 参考资料里用户自己的条目（Skill、表情包）：它们的挂载点名带这个前缀，文件就在 `user://<方案名>/<其余>` 下。 */
const USER_MOUNT = "user.";

/**
 * 参考资料不列用户自己的条目，揭示到它们的地址时改到用户资产里的同一份；别的地址原样交回。`scheme` 是地址的方案名，
 * `kind` 是它所在的视图。
 */
export function userCounterpart(address: string, scheme: string, kind: ExplorerViewKind): string {
    const prefix = `${scheme}://${USER_MOUNT}`;
    return kind === "reference" && address.startsWith(prefix) ? `user://${scheme}/${address.slice(prefix.length)}` : address;
}
