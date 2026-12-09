/**
 * 页面一侧的外部链接收件箱（docs/specs/runtime/browser-host.md 输出 11 的 `onLink`）：把壳送来的 `nbook://…` 链接交给插件，
 * 交一次。壳在窗口启动、插件入口还没激活时就可能送来链接，所以收件箱在窗口装配之前建好（`boot.ts`），没有订阅者时存着。
 *
 * - 没有订阅者：存着，最多一条，新到的替换旧的（用户连点两次，只有最后一次算数）。
 * - 订阅：存着的那条交给这个订阅者并清掉。之后到的链接交给最早订阅且还在的那个：一条链接只触发一次动作（弹一个确认框），
 *   分发给每个监听会弹出几个。
 * - 只在窗口在壳里时接收（`enabled`，同 `WindowDesktop.available`）：浏览器里页面上别的脚本派发同名事件也不算。
 * - 收下前再过一次粗检（`isAppLinkCandidate`）：壳已经检过，这里不信事件的来路。
 *
 * 监听抛错写诊断；这条链接已经交出去，不重交。
 */

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";

import {isAppLinkCandidate} from "nbook/shared/desktop-bridge";
import type {DesktopBridge} from "nbook/shared/desktop-bridge";

export interface LinkInbox {
    /** 订阅；返回取消订阅。 */
    subscribe(listener: (link: string) => void): () => void;
    dispose(): void;
}

export interface LinkInboxOptions {
    readonly bridge: DesktopBridge;
    /** 窗口在不在壳里；为假时不接任何消息。 */
    readonly enabled: boolean;
    readonly report: (input: DiagnosticInput) => void;
}

export function createLinkInbox(options: LinkInboxOptions): LinkInbox {
    /** 还没有订阅者时存着的那一条。 */
    let waiting: string | null = null;
    /** 按订阅先后排；`Set` 保持插入顺序。 */
    const listeners = new Set<(link: string) => void>();

    const deliver = (listener: (link: string) => void, link: string): void => {
        try {
            listener(link);
        } catch (error) {
            options.report({level: "warn", event: "browser-host.link.listener-failed", message: "An external link listener threw", error});
        }
    };

    const stop = options.enabled
        ? options.bridge.listen((message) => {
            if (message.type !== "link" || !isAppLinkCandidate(message.link)) return;
            const first = listeners.values().next();
            if (first.done === true) waiting = message.link;
            else deliver(first.value, message.link);
        })
        : () => undefined;

    return {
        subscribe(listener) {
            listeners.add(listener);
            if (waiting !== null) {
                const link = waiting;
                waiting = null;
                // 取走之后才交：监听里再订阅或取消订阅不会让同一条再交一次。
                deliver(listener, link);
            }
            return () => void listeners.delete(listener);
        },
        dispose: stop,
    };
}
