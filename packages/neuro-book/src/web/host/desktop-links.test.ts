/**
 * 页面一侧的外部链接收件箱（docs/specs/runtime/browser-host.md 输出 11 的 `onLink` 与验收 19）：真实的桥（`createDesktopBridge`，
 * 事件经 `EventTarget` 派发，与壳经 `executeJavascript` 派发的同形），订阅者是测试里的函数。链接内容的好坏由插件那一侧的
 * `parsePluginLink` 判，这里只管“交一次”：存几条、交给谁、什么时候交、什么情况下不收。
 */

import {describe, expect, it} from "bun:test";

import {APP_LINK_MAX, createDesktopBridge, DESKTOP_EVENT} from "nbook/shared/desktop-bridge";

import {createLinkInbox} from "./desktop-links";

function harness(options: {enabled?: boolean} = {}) {
    const target = new EventTarget();
    const reports: Array<{event: string; level: string}> = [];
    const bridge = createDesktopBridge({
        addEventListener: (type, listener) => target.addEventListener(type, listener as EventListener),
        removeEventListener: (type, listener) => target.removeEventListener(type, listener as EventListener),
    });
    const inbox = createLinkInbox({bridge, enabled: options.enabled ?? true, report: (input) => void reports.push({event: input.event, level: input.level})});
    return {
        inbox,
        reports,
        send: (link: unknown) => target.dispatchEvent(new CustomEvent(DESKTOP_EVENT, {detail: {type: "link", link}})),
        sendRaw: (detail: unknown) => target.dispatchEvent(new CustomEvent(DESKTOP_EVENT, {detail})),
    };
}

/** 一个把收到的链接记下来的订阅者。 */
const recorder = () => {
    const got: string[] = [];
    return {got, listener: (link: string) => void got.push(link)};
};

describe("外部链接收件箱：交一次（browser-host 输出 11、验收 19）", () => {
    it("订阅之前到的链接存着，只存最后一条，订阅时交出并清掉", () => {
        const h = harness();
        h.send("nbook://install?source=o/a");
        h.send("nbook://install?source=o/b");
        const first = recorder();
        h.inbox.subscribe(first.listener);
        expect(first.got).toEqual(["nbook://install?source=o/b"]);

        // 取走之后不再有存着的：第二个订阅者什么也收不到
        const second = recorder();
        h.inbox.subscribe(second.listener);
        expect(second.got).toEqual([]);
    });

    it("订阅之后到的链接立即交出，只交给最早订阅的那一个，不分发给每个监听", () => {
        const h = harness();
        const first = recorder();
        const second = recorder();
        h.inbox.subscribe(first.listener);
        h.inbox.subscribe(second.listener);
        h.send("nbook://install?source=o/r");
        expect(first.got).toEqual(["nbook://install?source=o/r"]);
        expect(second.got).toEqual([]);
    });

    it("最早的订阅者取消后，后面的链接交给下一个；都取消后重新存着", () => {
        const h = harness();
        const first = recorder();
        const second = recorder();
        const stopFirst = h.inbox.subscribe(first.listener);
        const stopSecond = h.inbox.subscribe(second.listener);
        stopFirst();
        h.send("nbook://install?source=o/a");
        expect(second.got).toEqual(["nbook://install?source=o/a"]);

        stopSecond();
        h.send("nbook://install?source=o/b");
        const third = recorder();
        h.inbox.subscribe(third.listener);
        expect(third.got).toEqual(["nbook://install?source=o/b"]);
        expect(first.got).toEqual([]);
    });

    it("订阅者抛错写诊断，这条链接不重交，收件箱继续工作", () => {
        const h = harness();
        const seen: string[] = [];
        h.inbox.subscribe((link) => {
            seen.push(link);
            throw new Error("listener broke");
        });
        h.send("nbook://install?source=o/a");
        h.send("nbook://install?source=o/b");
        expect(seen).toEqual(["nbook://install?source=o/a", "nbook://install?source=o/b"]);
        expect(h.reports).toEqual([
            {event: "browser-host.link.listener-failed", level: "warn"},
            {event: "browser-host.link.listener-failed", level: "warn"},
        ]);
    });

    it("存着的链接交出时订阅者抛错：写诊断，不留在收件箱里重交", () => {
        const h = harness();
        h.send("nbook://install?source=o/a");
        h.inbox.subscribe(() => {
            throw new Error("listener broke");
        });
        expect(h.reports.map((report) => report.event)).toEqual(["browser-host.link.listener-failed"]);
        const later = recorder();
        h.inbox.subscribe(later.listener);
        expect(later.got).toEqual([]);
    });

    it("不在壳里（enabled 为假）：页面上别的脚本派发同名事件也不收，也不存", () => {
        const h = harness({enabled: false});
        h.send("nbook://install?source=o/r");
        const first = recorder();
        h.inbox.subscribe(first.listener);
        h.send("nbook://install?source=o/r");
        expect(first.got).toEqual([]);
    });

    it("事件来路不信：不是 nbook 链接、超长、类型不对、别的消息都不收", () => {
        const h = harness();
        const first = recorder();
        h.inbox.subscribe(first.listener);
        h.send("https://example.com/");
        h.send("javascript:alert(1)");
        h.send(`nbook://install?source=${"a".repeat(APP_LINK_MAX)}`);
        h.send(42);
        h.send({toString: () => "nbook://install?source=o/r"});
        h.sendRaw({type: "link"});
        h.sendRaw({type: "update-hint-end", id: 1});
        expect(first.got).toEqual([]);
    });

    it("dispose 之后不再接收", () => {
        const h = harness();
        const first = recorder();
        h.inbox.subscribe(first.listener);
        h.inbox.dispose();
        h.send("nbook://install?source=o/r");
        expect(first.got).toEqual([]);
    });
});
