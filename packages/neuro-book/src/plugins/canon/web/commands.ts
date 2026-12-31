/**
 * `nbook.canon` 浏览器入口的命令（docs/specs/canon/author-ui.md 的“输入与前置条件”的命令表）。标题省略，登记时补成约定键
 * `commands.<本地 id>.title`（`locales/`，本地 id 是去掉插件 id 前缀的命令 id）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {CommandImplementation, CommandResult, CommandService, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import {OPEN_VIEW_COMMAND} from "nbook/plugins/workbench/shared/contracts";

import {CANON_NEW_CHAPTER_COMMAND, CANON_OPEN_CHAPTER_COMMAND, OPEN_ENTRY_COMMAND} from "../shared/contracts";
import type {ChapterBeatSpot} from "../shared/contracts";
import {canonText} from "../shared/text";

export {CANON_OPEN_CHAPTER_COMMAND, OPEN_ENTRY_COMMAND};
export const OPEN_RECEIPT_COMMAND = "nbook.canon.open-receipt";
export const OPEN_CHANGE_COMMAND = "nbook.canon.open-change";
/** 新建一章并打开它：命令面板、欢迎页的主按钮用同一条，都走章节目录的写入（bookshelf.md 输出 19）。 */
export const NEW_CHAPTER_COMMAND = CANON_NEW_CHAPTER_COMMAND;
/** 编辑器里开着的这一章的上一章、下一章，按目录从上到下的次序；写作景的禅模式经场景声明用它们换章（`workbench/shared/scenes.ts`）。 */
export const PREVIOUS_CHAPTER_COMMAND = "nbook.canon.previous-chapter";
export const NEXT_CHAPTER_COMMAND = "nbook.canon.next-chapter";
export const NEW_ENTRY_COMMAND = "nbook.canon.new-entry";
export const SHOW_PENDING_COMMAND = "nbook.canon.show-pending";
export const SHOW_REVISIONS_COMMAND = "nbook.canon.show-revisions";
/** 选窗口在看的线（author-ui.md 输出 34）。 */
export const PICK_LINE_COMMAND = "nbook.canon.pick-line";
/** 不再固定看一条线，回到跟着章走：标题栏上写着线名的条目点了执行它。 */
export const UNPIN_LINE_COMMAND = "nbook.canon.unpin-line";
/** 编辑器打开一个文件的命令（workbench/editor.md 的命令表）：变更详情页的“打开这一章”。 */
export const EDITOR_OPEN_COMMAND = "nbook.editor.open";
/** 设定视图（命令打开对话框前先显示它）。与 `plugin.ts` 的 `ENTRIES_VIEW_ID` 是同一个，这里写字面量免得成环。 */
const ENTRIES_VIEW = "nbook.canon.entries";
/** 底部面板的待处理、改动记录视图（author-ui.md 输出 23、24）。 */
export const PENDING_VIEW = "nbook.canon.pending";
export const REVISIONS_VIEW = "nbook.canon.revisions";
/** 条目页、回执页、变更详情页（author-ui.md 输出 6、20、21）。 */
export const ENTRY_PAGE = "nbook.canon.entry";
export const RECEIPT_PAGE = "nbook.canon.receipt";
export const CHANGE_PAGE = "nbook.canon.change";
/** 图鉴墙：不带参数的单例页面，设定景的首页（ui/workbench-shell.md 输出 46）；场景声明里写的是同一个 id。 */
export const GALLERY_PAGE = "nbook.canon.gallery";

const ID_ARGS = Type.Object({id: Type.String({minLength: 1})}, {additionalProperties: false});
/** `spot` 是正文里的一句（`tellings` 给的位置与原句）：给了就停在那一句并亮一下；那一句改掉了、找不到时照样打开这一章。 */
const CHAPTER_ARGS = Type.Object({
    chapter: Type.String({minLength: 1}),
    spot: Type.Optional(Type.Object({paragraph: Type.Integer({minimum: 1}), offset: Type.Integer({minimum: 0}), quote: Type.String({minLength: 1})}, {additionalProperties: false})),
}, {additionalProperties: false});
const OPEN_RECEIPT_ARGS = Type.Object({revision: Type.String({minLength: 1})}, {additionalProperties: false});
const NEW_ENTRY_ARGS = Type.Object({parent: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
const NO_ARGS = Type.Object({}, {additionalProperties: false});

export const CANON_COMMAND_DECLARATIONS: Readonly<Record<string, WrittenCommandDeclaration>> = {
    [OPEN_ENTRY_COMMAND]: {category: canonText("commands.category"), description: "Open the entry page of a lore entry by its id; an entry page already open in the window is activated instead of opened twice.", args: ID_ARGS, effect: "read"},
    [CANON_OPEN_CHAPTER_COMMAND]: {category: canonText("commands.category"), description: "Open a chapter's binder text file in the editor by chapter id; with `spot`, scrolls to that sentence; returns {opened: false, reason: 'no-file'} when no file matches.", args: CHAPTER_ARGS, effect: "read"},
    [OPEN_RECEIPT_COMMAND]: {category: canonText("commands.category"), description: "Open the receipt page of one world revision by its id: what it changed, what followed from it, and a way to revert it.", args: OPEN_RECEIPT_ARGS, effect: "read"},
    [OPEN_CHANGE_COMMAND]: {category: canonText("commands.category"), description: "Open the detail page of one story change by its id: its text, placement, quotes, involved entries and each change it makes.", args: ID_ARGS, effect: "read"},
    // 新的一章接在最后一卷后面，用缺省的名字；不给 Agent（它经世界服务与文件工具写章节）。
    [NEW_CHAPTER_COMMAND]: {category: canonText("commands.chapterCategory"), description: "Create an empty chapter at the end of the last volume and open it in the editor.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    // 换的是人正在看的那一章；Agent 按章 id 打开。
    [PREVIOUS_CHAPTER_COMMAND]: {category: canonText("commands.chapterCategory"), description: "Open the chapter before the one in the active editor, in table-of-contents order.", args: NO_ARGS, effect: "read", expose: {agent: "never"}, when: {requires: ["nbook.canon/hasPreviousChapter"]}},
    [NEXT_CHAPTER_COMMAND]: {category: canonText("commands.chapterCategory"), description: "Open the chapter after the one in the active editor, in table-of-contents order.", args: NO_ARGS, effect: "read", expose: {agent: "never"}, when: {requires: ["nbook.canon/hasNextChapter"]}},
    // 只打开对话框，写入在作者确认以后；不给 Agent（它新建条目走世界服务的写入）。
    [NEW_ENTRY_COMMAND]: {category: canonText("commands.category"), description: "Show the Lore view and open the new-entry dialog, optionally under a parent entry.", args: NEW_ENTRY_ARGS, effect: "read", expose: {agent: "never"}},
    // 两个视图是给人看的，改的是布局（同后台任务的 `nbook.tasks.show`）；Agent 读待处理与修订走世界服务。
    [SHOW_PENDING_COMMAND]: {category: canonText("commands.category"), description: "Show the Pending view in the bottom panel and select the first pending item.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [SHOW_REVISIONS_COMMAND]: {category: canonText("commands.category"), description: "Show the Change History view in the bottom panel.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    // 改的是这个窗口怎么看（同显示视图），不改世界；Agent 读别的线在读取位置里写线。
    [UNPIN_LINE_COMMAND]: {category: canonText("commands.category"), description: "Stop reading one pinned world line in this window and follow each chapter's own line again.", args: NO_ARGS, effect: "write", expose: {agent: "never"}, when: {requires: ["nbook.canon/linePinned"]}},
    [PICK_LINE_COMMAND]: {category: canonText("commands.category"), description: "Pick which world line this window reads: follow each chapter's own line, or one line for every page.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
};

/**
 * `commands` 为 null 时（窗口里没有命令服务，只在只装世界客户端的测试窗口里）命令照样登记，执行得到 `unavailable`：声明了的
 * 贡献必须交实现。
 */
export function canonCommands(commands: Pick<CommandService, "execute"> | null, actions: {readonly newEntry: (parent: string | null) => void; readonly pendingShown: () => void; readonly pickLine: () => Promise<CommandResult<unknown>>; readonly unpinLine: () => void; readonly openChapter?: (chapter: string, spot?: ChapterBeatSpot) => Promise<boolean>; readonly newChapter?: () => Promise<CommandResult<unknown>>; readonly neighbour?: (step: -1 | 1) => string | null}): Record<string, CommandImplementation> {
    const missing: CommandResult<unknown> = {ok: false, code: "unavailable", reason: "no command service in this window"};
    const step = (by: -1 | 1): CommandImplementation => ({
        run: async (): Promise<CommandResult<unknown>> => {
            if (commands === null || actions.openChapter === undefined) return missing;
            const chapter = actions.neighbour?.(by) ?? null;
            if (chapter === null) return {ok: true, value: {opened: false, reason: "no-chapter"}};
            return await actions.openChapter(chapter) ? {ok: true, value: {opened: true}} : {ok: false, code: "execution-error", reason: canonText("chapterOutline.openFailedHint")};
        },
    });
    return {
        [PREVIOUS_CHAPTER_COMMAND]: step(-1),
        [NEXT_CHAPTER_COMMAND]: step(1),
        [OPEN_ENTRY_COMMAND]: {
            run: async (args): Promise<CommandResult<unknown>> => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: ENTRY_PAGE, arg: (args as {id: string}).id})),
        },
        [CANON_OPEN_CHAPTER_COMMAND]: {
            run: async (args): Promise<CommandResult<unknown>> => {
                if (commands === null || actions.openChapter === undefined) return missing;
                const {chapter, spot} = args as Static<typeof CHAPTER_ARGS>;
                const opened = await actions.openChapter(chapter, spot);
                return opened ? {ok: true, value: {opened: true}} : {ok: true, value: {opened: false, reason: "no-file"}};
            },
        },
        [OPEN_RECEIPT_COMMAND]: {
            run: async (args): Promise<CommandResult<unknown>> => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: RECEIPT_PAGE, arg: (args as {revision: string}).revision})),
        },
        [OPEN_CHANGE_COMMAND]: {
            run: async (args): Promise<CommandResult<unknown>> => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: CHANGE_PAGE, arg: (args as {id: string}).id})),
        },
        [NEW_CHAPTER_COMMAND]: {
            run: () => actions.newChapter?.() ?? Promise.resolve(missing),
        },
        [NEW_ENTRY_COMMAND]: {
            run: async (args): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                actions.newEntry((args as {parent?: string}).parent ?? null);
                return commands.execute(OPEN_VIEW_COMMAND, {viewId: ENTRIES_VIEW});
            },
        },
        [SHOW_PENDING_COMMAND]: {
            run: async (): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                actions.pendingShown();
                return commands.execute(OPEN_VIEW_COMMAND, {viewId: PENDING_VIEW});
            },
        },
        [SHOW_REVISIONS_COMMAND]: {
            run: async (): Promise<CommandResult<unknown>> => (commands === null ? missing : commands.execute(OPEN_VIEW_COMMAND, {viewId: REVISIONS_VIEW})),
        },
        [UNPIN_LINE_COMMAND]: {
            run: (): CommandResult<unknown> => {
                actions.unpinLine();
                return {ok: true, value: null};
            },
        },
        [PICK_LINE_COMMAND]: {
            run: () => actions.pickLine(),
        },
    };
}
