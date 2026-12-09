/**
 * 桌面锁与开窗转交（docs/specs/runtime/desktop-shell.md 输出 1 到 3）。锁就是状态根上的另一种认领（nb-host 的状态根认领，
 * 套接字名 `desktop`，Windows 命名管道前缀 `nbook-desktop`），与服务端的认领互不相干。锁上除了 `hello` 只收 `open-window` 与
 * `open-link`：处理器同步决定并同步处理，应答说的就是已经发生的事。
 */

import {claimStateRoot, defineClaimProfile, queryInstance, sendRequest} from "@notnotype/nb-host/server";
import type {ClaimProfile, ClaimResult} from "@notnotype/nb-host/server";

import {isAppLinkCandidate} from "../shared/desktop-bridge";
import {PRODUCT_VERSION} from "../shared/product";

/** 锁上一条消息的上限（输出 2）。 */
const DESKTOP_MESSAGE_LIMIT = 64 * 1024;

function desktopProfile(version: string): ClaimProfile<Record<string, never>> {
    return defineClaimProfile({socketPrefix: "nbook-desktop", socketName: "desktop", messageLimit: DESKTOP_MESSAGE_LIMIT, version, fields: {}});
}

/** 导出给测试：直接往锁上发协议里的原始请求（发送方的粗检拦不到的那几种）。 */
export const DESKTOP_CLAIM = desktopProfile(PRODUCT_VERSION);

/** `open-window` 的应答（输出 2）。 */
export type OpenWindowReply = {readonly ok: true} | {readonly ok: false; readonly code: "closing" | "stopping"};

/**
 * `open-link` 的应答：同 `open-window`，另有 `invalid-link`（链接没过壳的粗检，没有处理）。正常的发送方在发之前已经粗检过，
 * 收到它说明对方是别的实现或链接在路上变了形。
 */
export type OpenLinkReply = OpenWindowReply | {readonly ok: false; readonly code: "invalid-link"};

export interface DesktopLockOptions {
    readonly stateRoot: string;
    /** 收到 `open-window` 时同步调用：在里面开窗（或说明为什么不开），交回应答。 */
    readonly onOpenWindow: () => OpenWindowReply;
    /**
     * 收到 `open-link` 时同步调用，参数是过了粗检的链接：在里面处理（送给窗口或挂起），交回应答。不给时这种请求按不认识的回
     * `unknown-request`（只有不处理链接的测试这样用）。
     */
    readonly onOpenLink?: (link: string) => OpenWindowReply;
    readonly report: (event: string, error: unknown) => void;
    /** 缺省是本产品的版本；只有测试给别的值（模拟版本不同的壳）。 */
    readonly version?: string;
}

export function acquireDesktopLock(options: DesktopLockOptions): Promise<ClaimResult<Record<string, never>>> {
    return claimStateRoot({
        stateRoot: options.stateRoot,
        kind: "product",
        profile: options.version === undefined ? DESKTOP_CLAIM : desktopProfile(options.version),
        report: options.report,
        requests: {
            "open-window": () => options.onOpenWindow(),
            ...(options.onOpenLink === undefined ? {} : {"open-link": (request: unknown) => openLinkReply(request, options.onOpenLink!)}),
        },
        unknownReply: {ok: false, code: "unknown-request"},
    });
}

/** 链接是对方发来的，不可信：粗检不过不交给处理器（`isAppLinkCandidate` 与发送方、页面用的是同一个）。 */
function openLinkReply(request: unknown, handle: (link: string) => OpenWindowReply): OpenLinkReply {
    const link = typeof request === "object" && request !== null && "link" in request ? request.link : undefined;
    if (typeof link !== "string" || !isAppLinkCandidate(link)) return {ok: false, code: "invalid-link"};
    return handle(link);
}

/** 锁被别的壳持有时，问它一次、交回下一步（输出 3）。循环与截止由调用方定。 */
export type RunningShellAnswer =
    /** 锁已经放下（那边退出了）：回去取锁。 */
    | {readonly kind: "lock-free"}
    /** 那边开了窗：自己退出。 */
    | {readonly kind: "handed-off"}
    /** 那边在确认最后一次关闭：每秒再问。 */
    | {readonly kind: "closing"}
    /** 那边在停止：等它放下锁。 */
    | {readonly kind: "stopping"}
    | {readonly kind: "version-mismatch"; readonly running: string}
    | {readonly kind: "unresponsive"; readonly detail: string};

/**
 * `link` 给了（过了粗检的）就发 `open-link`，没有就发 `open-window`；应答的几种含义相同，所以 `handed-off` 也是“链接已交到那边”。
 * 版本不同时两者都不发（输出 3），链接就此丢失，由调用方在错误页上承担。
 */
export async function askRunningShell(stateRoot: string, version: string = PRODUCT_VERSION, link: string | null = null): Promise<RunningShellAnswer> {
    const found = await queryInstance(stateRoot, DESKTOP_CLAIM);
    if (found.state === "none") return {kind: "lock-free"};
    if (found.state === "unresponsive") return {kind: "unresponsive", detail: found.detail};
    if (found.instance.version !== version) return {kind: "version-mismatch", running: found.instance.version};
    if (found.instance.status === "stopping") return {kind: "stopping"};
    const request = link !== null && isAppLinkCandidate(link) ? {type: "open-link", link} : {type: "open-window"};
    const sent = await sendRequest(stateRoot, DESKTOP_CLAIM, request);
    if (sent.state === "none") return {kind: "lock-free"};
    if (sent.state === "unresponsive") return {kind: "unresponsive", detail: sent.detail};
    const reply = sent.reply;
    if (typeof reply === "object" && reply !== null && "ok" in reply) {
        if (reply.ok === true) return {kind: "handed-off"};
        if ("code" in reply && reply.code === "closing") return {kind: "closing"};
        if ("code" in reply && reply.code === "stopping") return {kind: "stopping"};
    }
    return {kind: "unresponsive", detail: `${request.type} 的应答无法识别：${JSON.stringify(reply)}`};
}
