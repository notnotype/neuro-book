/**
 * `nbook.explorer` 对其它插件公开的合同，其它插件在运行时只引用本文件：
 *
 * - 右键菜单的菜单位置 `explorer.context`（docs/specs/workbench/files-explorer.md 的“右键菜单”，菜单项的共同规则见
 *   docs/specs/workbench/menus.md）。贡献项排在资源管理器自己的固定动作之后；当前文件是这次右键作用的选择，`context: "selection"`
 *   的项执行时收到 `{addresses}`。
 * - 对话的来源 `explorer.conversation-source`（同一 Spec 的“会话视图”）：会话视图列哪些会话、从哪分批取。资源管理器不依赖 Agent，
 *   没有贡献时视图是空的。
 */

import {MENU_EXTENSIONS, menuItemValidator, menuLocation} from "nbook/plugins/commands/shared/contracts";
import type {MenuItemDeclaration} from "nbook/plugins/commands/shared/contracts";
import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

export const EXPLORER_CONTEXT_POINT = "explorer.context";

export type ExplorerContextItemDeclaration = MenuItemDeclaration;

export const explorerContextLocation = menuLocation(EXPLORER_CONTEXT_POINT, {...MENU_EXTENSIONS}, {contexts: ["selection"]});

export const validateExplorerContextItem = menuItemValidator(explorerContextLocation);

export const EXPLORER_CONVERSATION_SOURCE_POINT = "explorer.conversation-source";

/**
 * 会话视图里的一个会话。`updatedAt` 是排序与行尾相对时间用的最近活动，`hasTemps` 为真时展开后有“临时文件”一行，`parent` 是派出它的会话
 * （不保证那个会话还列得出来）。
 */
export interface ConversationSummary {
    readonly id: string;
    readonly title: string | null;
    readonly updatedAt: number;
    readonly hasTemps: boolean;
    readonly parent?: string;
}

/**
 * `ids`：按这些 id 取摘要。`tree`：取这个会话所在的会话树，根排第一，其余是根的各级后代，每一个的 `parent` 都在结果里；太大时来源按最近
 * 活动截取，这个会话与它的祖先总在。两者都不给时是一批顶层会话。
 */
export type ConversationPageInput = {readonly query?: string; readonly cursor?: string; readonly limit?: number; readonly ids?: readonly string[]; readonly tree?: string};

export type ConversationPageResult =
    | {readonly ok: true; readonly items: readonly ConversationSummary[]; readonly nextCursor: string | null; readonly total: number}
    | {readonly ok: false; readonly code: string};

export interface ExplorerConversationSource {
    /**
     * 开着的对话，当前的排第一。响应式：在 `computed` 里读会随它变。`pending` 为真的是归属还没判出来的（已知是子会话、祖先还没读到）：
     * 先不列，读到之后它要么从这里去掉（有归属的会话树），要么不再带 `pending`（普通会话的子会话）；当前对话是它时，跟随等它定下来。
     */
    open(): ReadonlyArray<{readonly sessionId: string; readonly current: boolean; readonly pending?: true}>;
    /** 一批会话、按 `ids` 取摘要，或取一棵会话树；`nextCursor` 为 null 是到底了。不抛错，失败交回码。 */
    page(input: ConversationPageInput): Promise<ConversationPageResult>;
    /** 会话列表里看得到的内容变了就调 `listener`；交回退订。 */
    changed(listener: () => void): () => void;
    /** 在对话里打开这个会话。 */
    focus(sessionId: string): void;
    /** 开一个新对话。 */
    create(): void;
}

/** 只收浏览器入口的贡献；资源管理器同时只用一个。 */
export const conversationSourcePoint: ContributionPointDefinition = {
    id: EXPLORER_CONVERSATION_SOURCE_POINT,
    implementation: "required",
    idPrefix: "plugin",
    validate: (descriptor) => (descriptor.location === "browser" ? null : `${EXPLORER_CONVERSATION_SOURCE_POINT} only accepts contributions from browser entries`),
};
