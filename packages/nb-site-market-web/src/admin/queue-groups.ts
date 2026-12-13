import type {AdminQueueResponse, QueuedSource, QueuedVersion} from "@notnotype/nb-site-market-contract/constants";

/** 待批准队列里同一个插件的东西：待批的版本与待批的新来源。队列项没有显示名，组头只写 id。 */
export interface QueueGroup {
    readonly pluginId: string;
    readonly publisher: string;
    readonly repository: string;
    readonly repositoryOwner: string;
    /** 发布者名与仓库所有者不一致（首发时要看一眼）。 */
    readonly ownerMismatch: boolean;
    readonly author: string;
    readonly versions: readonly QueuedVersion[];
    readonly source: QueuedSource | null;
}

/** 按插件 id 分组，组按首次出现的次序排，组内版本保持接口给的次序。 */
export function groupQueue(queue: AdminQueueResponse): QueueGroup[] {
    const groups = new Map<string, {head: QueuedVersion | QueuedSource; versions: QueuedVersion[]; source: QueuedSource | null}>();
    for (const item of queue.versions) {
        const group = groups.get(item.pluginId) ?? {head: item, versions: [], source: null};
        group.versions.push(item);
        groups.set(item.pluginId, group);
    }
    for (const item of queue.sources) {
        const group = groups.get(item.pluginId) ?? {head: item, versions: [], source: null};
        group.source = item;
        groups.set(item.pluginId, group);
    }
    return [...groups.values()].map(({head, versions, source}) => ({
        pluginId: head.pluginId,
        publisher: head.publisher,
        repository: head.repository,
        repositoryOwner: head.repositoryOwner,
        ownerMismatch: head.ownerMismatch,
        author: head.author.username,
        versions,
        source,
    }));
}

/** 版本能不能和别的版本一起批：待批理由里有“来源”的要先批来源。 */
export function needsSourceFirst(item: QueuedVersion): boolean {
    return item.version.pendingReasons.includes("source");
}

/** 默认勾选的版本：不需要先批来源的。 */
export function defaultSelection(group: QueueGroup): string[] {
    return group.versions.filter((item) => !needsSourceFirst(item)).map((item) => item.version.version);
}
