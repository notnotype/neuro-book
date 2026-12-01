/** `EntryTree` 的输入形状（同名 `.md` 的“数据”）与拍平成行的纯函数；放在 `.ts` 里，视图宿主与测试不用从 `.vue` 取类型。 */

import type {TreeRow} from "@notnotype/nb-tree";

export interface EntryTreeItem {
    readonly id: string;
    /** 缺省位置上的名字。 */
    readonly name: string;
    /** 分组；空字符串是没有分组。只在根这一层用。 */
    readonly folder: string;
    readonly hasChildren: boolean;
    /** 缺省位置上是否已出场。 */
    readonly appeared: boolean;
    readonly deleted: boolean;
}

export interface EntryTreeLayer {
    /** 到目前读到的各页，按顺序。 */
    readonly items: readonly EntryTreeItem[];
    /** 这一层在已读的之后还会列出几项。 */
    readonly remaining: number;
    /** 还没读到过。 */
    readonly loading: boolean;
}

/**
 * 共用树（`@notnotype/nb-tree`）上的一行：分组行、条目、“再显示”、“读取中”。id 带前缀与条目 id 分开：条目 id 由内核给出，
 * 不含冒号前缀这种写法。分组与“再显示”能聚焦、能右键（右键算根这一层），“读取中”不能聚焦。
 */
export type EntryTreeRow = TreeRow & (
    | {readonly kind: "folder"; readonly title: string}
    | {readonly kind: "entry"; readonly item: EntryTreeItem}
    | {readonly kind: "more"; readonly layer: string; readonly count: number}
    | {readonly kind: "loading"}
);

export const FOLDER_PREFIX = "folder:";
export const MORE_PREFIX = "more:";
export const LOADING_PREFIX = "loading:";
/** 根这一层在 `layers` 里的键。 */
export const ROOT_LAYER = "";

/**
 * 按展开的状态把各层拍平成可见的行（深度优先）。根这一层按分组插分组行：分组按它的第一个条目在根里出现的先后，没有分组的条目
 * 留在原位；展开了还没读到的一层只有一行“读取中”；一层没列完时末尾一行“再显示”。
 */
export function entryRows(layers: Readonly<Record<string, EntryTreeLayer>>, expanded: readonly string[]): EntryTreeRow[] {
    const open = new Set(expanded);
    const rows: EntryTreeRow[] = [];
    const pushEntry = (item: EntryTreeItem, depth: number, parent: string | null): void => {
        const isOpen = item.hasChildren && open.has(item.id);
        rows.push({kind: "entry", id: item.id, depth, parent, expandable: item.hasChildren, expanded: isOpen, item});
        if (isOpen) pushLayer(item.id, depth + 1);
    };
    const pushMore = (layer: string, remaining: number, depth: number, parent: string | null): void => {
        if (remaining > 0) rows.push({kind: "more", id: `${MORE_PREFIX}${layer}`, depth, parent, expandable: false, expanded: false, layer, count: remaining});
    };
    function pushLayer(parent: string, depth: number): void {
        const layer = layers[parent];
        if (layer === undefined || (layer.loading && layer.items.length === 0)) {
            rows.push({kind: "loading", id: `${LOADING_PREFIX}${parent}`, depth, parent, expandable: false, expanded: false, focusable: false});
            return;
        }
        for (const item of layer.items) pushEntry(item, depth, parent);
        pushMore(parent, layer.remaining, depth, parent);
    }
    const root = layers[ROOT_LAYER];
    if (root === undefined) return rows;
    // 先按分组归拢，分组行排在它的第一个条目原来的位置。
    const order: Array<{readonly folder: string} | {readonly item: EntryTreeItem}> = [];
    const groups = new Map<string, EntryTreeItem[]>();
    for (const item of root.items) {
        if (item.folder === "") {
            order.push({item});
            continue;
        }
        let members = groups.get(item.folder);
        if (members === undefined) {
            members = [];
            groups.set(item.folder, members);
            order.push({folder: item.folder});
        }
        members.push(item);
    }
    for (const part of order) {
        if ("item" in part) {
            pushEntry(part.item, 0, null);
            continue;
        }
        const id = `${FOLDER_PREFIX}${part.folder}`;
        const isOpen = open.has(id);
        rows.push({kind: "folder", id, depth: 0, parent: null, expandable: true, expanded: isOpen, title: part.folder});
        if (isOpen) for (const item of groups.get(part.folder) ?? []) pushEntry(item, 1, id);
    }
    pushMore(ROOT_LAYER, root.remaining, 0, null);
    return rows;
}
