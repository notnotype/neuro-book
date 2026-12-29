/**
 * 挂载方案 `bots://`（docs/specs/bots/memory.md 输出 1、2）：每个 bot 一个挂载点，落在 bot 目录 `<状态根>/bots/<bot id>/`。这里只有声明：
 * 根的条目、挂载点与授权规则；读写、链接与目录寿命由 `nbook.files` 管理。
 *
 * 写授权是安全边界，只看三样：调用方带不带会话、会话 id 是不是这个 bot 在用的一场聊天（主聊天的 id 由 bot id 定，副聊天按聊天记录，
 * chats.md 输出 10；它的外部对话由 `nbook.agent` 在每次工具调用前告知，agent/external-sessions.md“Bot 的外部对话”）、此刻的 bot 记录；不读会话头的 `owner`（同步判，Files 在每个请求的热路径上调它，地址里的路径与真实落点各判一次）。
 * 聊天写 `bot://` 时问不问由 `nbook.agent` 的审批判（自有根，agent/permissions.md 输出 26），与这里无关：审批放行之后写不写得进仍由这里定。
 */

import {ambiguousSegmentName, sameSegmentName} from "@notnotype/nb-harness/kit/files";

import {writesTo} from "nbook/plugins/files/shared/contracts";
import type {AuthorizeResult, MountedSchemeSpec, SchemeCaller, SchemeOperation} from "nbook/plugins/files/shared/contracts";

import {mainSessionId} from "../shared/contracts";
import {RECEIPT_FILE} from "./create";

export const BOTS_SCHEME = "bots";

export type SideChat = (botId: string, sessionId: string) => boolean;

export interface BotsSchemeOptions {
    /** 挂载点的容器 `<状态根>/bots`：激活时已建好的真实目录（与 `BotService`、头像路由同一个）。 */
    readonly container: string;
    /** 此刻 bot 记录里的 bot（后台任务读到记录之前是空的）。 */
    readonly bots: () => ReadonlyArray<{readonly id: string; readonly name: string}>;
    readonly has: (botId: string) => boolean;
    /** 这个会话是不是这个 bot 在用的副聊天（聊天记录里 `active` 的一项），或它的外部对话。 */
    readonly sideChat: SideChat;
    /** bot 集合或名字变了时调 `listener`（读到记录、建出 bot、改名）；交回的函数撤掉。 */
    readonly onRecordsChanged: (listener: () => void) => () => void;
}

/**
 * Agent 与浏览器能写的只有这两项，按名字照字面比（memory.md 输出 2）：`Persona.md`、`MEMORY/a.md` 在区分大小写的卷上是别的文件，在不区分
 * 的卷上是同一个；照字面比时两种卷上都不让写，头像与创建凭据不会经别的写法被改到。`memory` 本身可写：用户删掉 `memory/` 之后还能再建。
 */
const writable = (path: string): boolean => path === "persona.md" || path === "memory" || path.startsWith("memory/");

/**
 * 挂载点内的第一段是不是创建凭据或可能是它的别名（memory.md 输出 2）：比法同自有目录的段名规则（`sameSegmentName` 大写、小写两个方向都比，
 * `ambiguousSegmentName` 认 Windows 上推不出指向谁的段）。凭据不对任何调用方露出：它的内容决定启动时补写哪条记录（`create.ts`）。
 */
const isReceipt = (path: string): boolean => {
    const first = path.split("/", 1)[0] ?? "";
    return ambiguousSegmentName(first) || sameSegmentName(RECEIPT_FILE, first);
};

/** 调用方是会话、又不是这个 bot 在用的聊天；挂载点名就是 bot id。主聊天的 id 由 bot id 定（main-conversation.md 输出 1）。 */
const outsider = (caller: SchemeCaller, mount: string, sideChat: SideChat): boolean => caller.agent !== null && caller.agent.session !== mainSessionId(mount) && !sideChat(mount, caller.agent.session);

/** 授权（memory.md 输出 2 的表）。`path` 是挂载点内的路径，挂载点本身为空串（写挂载点本身不在能写的两项里）。 */
export function authorizeBots(sideChat: SideChat, caller: SchemeCaller, mount: string, operation: SchemeOperation, path: string): AuthorizeResult {
    if (isReceipt(path)) return "protected-path";
    if (!writesTo(operation)) return true;
    // 代表会话的调用方只有这个 bot 在用的聊天能写。
    if (outsider(caller, mount, sideChat)) return "permission-denied";
    // 聊天、浏览器（用户）与不代表会话的服务端插件都只写两项：头像只经“Bot”页的头像路由写（那里不经这个方案）。
    return writable(path) ? true : "permission-denied";
}

/**
 * 拒绝的原因（agent/permissions.md 输出 30）：给模型与对话里的工具结果看，让它知道换个什么写法；资源管理器对这两个码不显示这段文字。
 * 与 `authorizeBots` 同一套判断，调用方与读写不同原因不同：别的会话不能写这个 bot 的目录，bot 的聊天自己写错了地方则指出能写哪里。
 */
export function explainBots(sideChat: SideChat, caller: SchemeCaller, mount: string, operation: SchemeOperation, path: string, code: Exclude<AuthorizeResult, true>): string | undefined {
    if (code === "protected-path") return "这是 bot 的创建凭据，不对任何调用方开放读写";
    if (code !== "permission-denied" || !writesTo(operation)) return undefined;
    // 别的会话写能写的两项：原因是调用方的身份，换成这个 bot 的聊天就能写；写到头像等不能写的位置换谁都不行，走下面的说明（它的聊天也不能写头像）。
    if (outsider(caller, mount, sideChat) && writable(path)) return `只有 bot ${mount} 自己的聊天能写它的目录，当前会话只能读`;
    // 聊天、用户与服务端插件都只写两项：头像经设置页“Bot”的头像入口改，不经这个方案。
    return path === "" ? "挂载点本身不能改动" : "bot 的目录里只能写 persona.md 与 memory/ 下的文件，头像在设置页“Bot”里改";
}

export function botsScheme(options: BotsSchemeOptions): MountedSchemeSpec {
    return {
        capabilities: ["read", "write", "list", "realPath"],
        container: options.container,
        root: () => ({
            description: "每个 bot 一个目录：人设在 persona.md，记忆在 memory/ 下。bot 的聊天里也可以写成 bot://（就是它自己的目录），只有它自己的聊天能写它的人设与记忆。",
            entries: options.bots().map((bot) => ({name: bot.id, title: bot.name})),
        }),
        // 目录由建 bot 时建出；记录在、目录不在时不替它建（memory.md 输出 1）。
        mount: (name) => (options.has(name) ? {create: false} : null),
        authorize: (caller, mount, operation, path) => authorizeBots(options.sideChat, caller, mount, operation, path),
        explain: (caller, mount, operation, path, code) => explainBots(options.sideChat, caller, mount, operation, path, code),
        presentation: {group: "agent", order: 4},
        watchRoot: (notify) => options.onRecordsChanged(notify),
    };
}
