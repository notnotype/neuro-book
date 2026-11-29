/**
 * 输入框的 `@` 引用（docs/specs/agent/conversation.md 输出 28）：按名字或标题在几处找文件，选中后插进 `[名字](全局地址)`。
 * 找的地方由宿主按这个位置此刻的会话给（作品、当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录），各处并行查、
 * 都到了才出列表（菜单只能整体显示加载中），按给的先后拼起来。
 *
 * 菜单函数要同步交回（nb-agent-ui 的 `resolveTriggerMenu` 约定）：没取到的查询先显示加载中，数据到了调 `onChange`，宿主换一个新函数，
 * 编辑器按当前查询重取。
 */

import {writeInlineLink} from "@notnotype/nb-markdown";
import type {TriggerMenu, TriggerMenuContext} from "@notnotype/nb-agent-ui";

import type {FilesResult, FoundFiles} from "nbook/plugins/files/shared/contracts";
import {encodeFileTarget} from "nbook/plugins/markdown/shared/contracts";

/**
 * 拖进来或右键引用的地址写成的引用（docs/specs/agent/conversation.md）：链接文字是地址的最后一段，几个之间隔一个空格，末尾也留
 * 一个，接着打字不贴在链接上。
 */
export function referenceText(addresses: ReadonlyArray<string>): string {
    return addresses.map((address) => writeInlineLink(address.replace(/\/+$/u, "").split("/").at(-1) ?? address, encodeFileTarget(address))).join(" ") + " ";
}

/** 只记最近几个查询：输入时一个字一个查询，留着回删时不用再问。按“地方 + 查询”记。 */
const CACHE_SIZE = 60;
/**
 * 记下的结果多久算新：之后再用到时照样先显示它，同时重问一次，到了换掉。会话的 `home/` 与临时目录在对话进行中会多出文件
 * （包括原来还不存在的目录），一直用旧结果就找不到 Agent 刚写的文件。
 */
const FRESH_MS = 10_000;

export interface FileMentionTexts {
    readonly title: string;
    readonly empty: string;
    /** 一处可找的地方都没有（没有打开作品，也还没有会话）。 */
    readonly noProject: string;
    readonly failed: string;
}

/** 一处要找的地方：目录的完整地址、条目说明里的来源名（作品为 null，说明只写路径）与这一处至多几条。 */
export interface MentionSource {
    readonly directory: string;
    readonly label: string | null;
    readonly limit: number;
}

export interface FileMentions {
    resolve(context: TriggerMenuContext): TriggerMenu;
}

type Found = FoundFiles | "failed";

export function createFileMentions(options: {
    readonly find: (directory: string, query: string, limit: number) => Promise<FilesResult<FoundFiles>>;
    /** 此刻要找的地方，按菜单里的先后；每次打开或改查询时读。 */
    readonly sources: () => ReadonlyArray<MentionSource>;
    readonly texts: () => FileMentionTexts;
    readonly onChange: () => void;
    readonly now: () => number;
}): FileMentions {
    const cache = new Map<string, {readonly found: Found; readonly at: number}>();
    const asking = new Set<string>();
    const keyOf = (source: MentionSource, query: string): string => `${source.directory}\u0000${String(source.limit)}\u0000${query}`;

    const ask = (source: MentionSource, query: string): void => {
        const key = keyOf(source, query);
        if (asking.has(key)) return;
        asking.add(key);
        void options.find(source.directory, query, source.limit).then((result): Found => {
            if (result.ok) return result.value;
            // 目录还没建出来（会话还没写过文件、Profile 还没有笔记）：这一处没有文件，不是失败。
            return result.code === "not-found" ? {items: [], truncated: false} : "failed";
        }, (): Found => "failed").then((found) => {
            cache.delete(key);
            if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
            cache.set(key, {found, at: options.now()});
        }).finally(() => {
            asking.delete(key);
            options.onChange();
        });
    };

    return {
        resolve(context) {
            const texts = options.texts();
            if (context.trigger !== "@") return {items: []};
            const sources = options.sources();
            if (sources.length === 0) return {title: texts.title, items: [], emptyText: texts.noProject};
            const query = context.query.trim();
            const now = options.now();
            const results = sources.map((source) => {
                const cached = cache.get(keyOf(source, query));
                if (cached !== undefined && now - cached.at >= FRESH_MS) ask(source, query);
                return {source, found: cached?.found};
            });
            const missing = results.filter((result) => result.found === undefined);
            if (missing.length > 0) {
                for (const {source} of missing) ask(source, query);
                return {title: texts.title, items: [], loading: true};
            }
            const failed = results.filter((result) => result.found === "failed");
            // 下一次再问：失败多半是暂时的，别把这个查询一直记成失败。
            for (const {source} of failed) cache.delete(keyOf(source, query));
            // 一处失败只少那一组；全都失败才说明。
            if (failed.length === results.length) return {title: texts.title, items: [], emptyText: texts.failed};
            return {
                title: texts.title,
                emptyText: texts.empty,
                items: results.flatMap(({source, found}) => (found === "failed" || found === undefined ? [] : found.items.map((item) => {
                    const label = item.title ?? item.name;
                    const relative = item.address.slice(source.directory.endsWith("/") ? source.directory.length : source.directory.length + 1);
                    return {
                        id: item.address,
                        label,
                        description: source.label === null ? relative : `${source.label} · ${relative}`,
                        iconClass: "i-lucide-file-text",
                        insertText: writeInlineLink(label, encodeFileTarget(item.address)),
                    };
                }))),
            };
        },
    };
}
