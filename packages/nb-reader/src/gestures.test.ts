import {describe, expect, it} from "bun:test";

import {resolveReaderKeyCommand, resolveSwipe, resolveTap, type KeyCommandContext, type KeyEventLike, type TapResolveInput} from "./gestures";

const TAP_BASE: TapResolveInput = {mode: "paged-single", isMobile: true, xRatio: 0.5, hasSelection: false, targetKind: "prose-blank", barsOpen: false};

describe("点击判定", () => {
    const cases: ReadonlyArray<readonly [string, Partial<TapResolveInput>, string]> = [
        ["有选区时先取消选区，哪怕点在翻页热区", {hasSelection: true, xRatio: 0.9}, "clear-selection"],
        ["有选区时点在评论气泡上也先取消选区", {hasSelection: true, targetKind: "comment-bubble"}, "clear-selection"],
        ["点在评论气泡上交还气泡自己处理", {targetKind: "comment-bubble", xRatio: 0.9}, "none"],
        ["点在链接上交还链接自己处理", {targetKind: "link", xRatio: 0.1}, "none"],
        ["点在交互控件上不翻页", {targetKind: "interactive", xRatio: 0.9}, "none"],
        ["滚动模式点正文空白唤出栏", {mode: "scroll"}, "toggle-bars"],
        ["滚动模式栏开着时点正文先收栏", {mode: "scroll", barsOpen: true}, "close-bars"],
        ["滚动模式没有左右热区", {mode: "scroll", xRatio: 0.95}, "toggle-bars"],
        ["手机分页点左侧翻上一页", {xRatio: 0.2}, "prev-page"],
        ["手机分页点右侧翻下一页", {xRatio: 0.8}, "next-page"],
        ["手机分页点中间唤出栏", {xRatio: 0.5}, "toggle-bars"],
        ["手机分页栏开着时点左侧只收栏不翻页", {xRatio: 0.2, barsOpen: true}, "close-bars"],
        ["手机分页栏开着时点右侧只收栏不翻页", {xRatio: 0.8, barsOpen: true}, "close-bars"],
        ["手机对开页同样用左右热区", {mode: "paged-spread", xRatio: 0.9}, "next-page"],
        ["桌面分页点中间唤出栏", {isMobile: false, xRatio: 0.5}, "toggle-bars"],
        ["桌面分页栏开着时点中间收栏", {isMobile: false, xRatio: 0.5, barsOpen: true}, "close-bars"],
        ["桌面分页点左右两侧不翻页，翻页走边缘箭头与键盘", {isMobile: false, xRatio: 0.1}, "none"],
        ["桌面分页点右侧也不翻页", {isMobile: false, xRatio: 0.95}, "none"],
        ["横坐标越界按边缘算，不抛错", {xRatio: 3}, "next-page"],
        ["横坐标不是数字时按中间算", {xRatio: Number.NaN}, "toggle-bars"],
    ];
    for (const [name, patch, expected] of cases) {
        it(name, () => {
            expect(resolveTap({...TAP_BASE, ...patch})).toBe(expected as ReturnType<typeof resolveTap>);
        });
    }

    it("三分热区的分界点按调用方给的比例走", () => {
        const config = {leftZoneRatio: 0.25, rightZoneRatio: 0.25};
        expect(resolveTap({...TAP_BASE, xRatio: 0.3, config})).toBe("toggle-bars");
        expect(resolveTap({...TAP_BASE, xRatio: 0.2, config})).toBe("prev-page");
        expect(resolveTap({...TAP_BASE, xRatio: 0.8, config})).toBe("next-page");
    });
});

describe("滑动判定", () => {
    const fast = {deltaX: -120, deltaY: 10, durationMs: 120, barsOpen: false};

    it("分页模式向左滑下一页、向右滑上一页", () => {
        expect(resolveSwipe({mode: "paged-single", ...fast})).toBe("next-page");
        expect(resolveSwipe({mode: "paged-single", ...fast, deltaX: 120})).toBe("prev-page");
    });

    it("滚动模式不接管横向手势", () => {
        expect(resolveSwipe({mode: "scroll", ...fast})).toBe("none");
    });

    it("位移太短不算滑动", () => {
        expect(resolveSwipe({mode: "paged-single", ...fast, deltaX: -30})).toBe("none");
    });

    it("斜向滚动不翻页", () => {
        expect(resolveSwipe({mode: "paged-single", ...fast, deltaX: -100, deltaY: 90})).toBe("none");
    });

    it("又慢又不够长的拖动不翻页，足够长的慢拖仍然翻页", () => {
        expect(resolveSwipe({mode: "paged-single", deltaX: -60, deltaY: 0, durationMs: 800, barsOpen: false})).toBe("none");
        expect(resolveSwipe({mode: "paged-single", deltaX: -120, deltaY: 0, durationMs: 800, barsOpen: false})).toBe("next-page");
    });

    it("栏开着时滑动只收栏", () => {
        expect(resolveSwipe({mode: "paged-single", ...fast, barsOpen: true})).toBe("close-bars");
    });
});

describe("键位", () => {
    const key = (patch: Partial<KeyEventLike>): KeyEventLike => ({key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isEditableTarget: false, ...patch});
    const ctx = (patch: Partial<KeyCommandContext> = {}): KeyCommandContext => ({mode: "paged-single", overlayOpen: false, listenBarOpen: false, barsOpen: true, ...patch});

    it("分页模式：方向键、空格、PageUp、PageDown 翻页", () => {
        expect(resolveReaderKeyCommand(key({key: "ArrowRight"}), ctx())).toBe("next-page");
        expect(resolveReaderKeyCommand(key({key: "ArrowLeft"}), ctx())).toBe("prev-page");
        expect(resolveReaderKeyCommand(key({key: " ", code: "Space"}), ctx())).toBe("next-page");
        expect(resolveReaderKeyCommand(key({key: " ", code: "Space", shiftKey: true}), ctx())).toBe("prev-page");
        expect(resolveReaderKeyCommand(key({key: "PageDown"}), ctx())).toBe("next-page");
        expect(resolveReaderKeyCommand(key({key: "PageUp"}), ctx())).toBe("prev-page");
    });

    it("滚动模式：上下方向键与空格滚动，左右方向键不接管", () => {
        const scroll = ctx({mode: "scroll"});
        expect(resolveReaderKeyCommand(key({key: "ArrowDown"}), scroll)).toBe("scroll-down");
        expect(resolveReaderKeyCommand(key({key: "ArrowUp"}), scroll)).toBe("scroll-up");
        expect(resolveReaderKeyCommand(key({key: " ", code: "Space"}), scroll)).toBe("scroll-down");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight"}), scroll)).toBe("none");
    });

    it("Alt 加左右方向键切章，其它 Alt 组合不响应", () => {
        expect(resolveReaderKeyCommand(key({key: "ArrowLeft", altKey: true}), ctx())).toBe("prev-chapter");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", altKey: true}), ctx())).toBe("next-chapter");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", altKey: true, shiftKey: true}), ctx())).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "x", altKey: true}), ctx())).toBe("none");
    });

    it("Esc：浮层开着就关浮层，栏收起时唤出栏，栏开着没事做", () => {
        expect(resolveReaderKeyCommand(key({key: "Escape"}), ctx({overlayOpen: true}))).toBe("close-overlay");
        expect(resolveReaderKeyCommand(key({key: "Escape"}), ctx({listenBarOpen: true}))).toBe("close-overlay");
        expect(resolveReaderKeyCommand(key({key: "Escape"}), ctx({barsOpen: false}))).toBe("show-bars");
        expect(resolveReaderKeyCommand(key({key: "Escape"}), ctx())).toBe("none");
    });

    it("输入控件里、输入法组字时、浮层开着时、带 Ctrl 或 Meta 时都不响应翻页键", () => {
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", isEditableTarget: true}), ctx())).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", isComposing: true}), ctx())).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight"}), ctx({overlayOpen: true}))).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", ctrlKey: true}), ctx())).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", metaKey: true}), ctx())).toBe("none");
        expect(resolveReaderKeyCommand(key({key: "ArrowRight", defaultPrevented: true}), ctx())).toBe("none");
    });

    it("输入控件里按 Esc 仍然关浮层", () => {
        expect(resolveReaderKeyCommand(key({key: "Escape", isEditableTarget: true}), ctx({overlayOpen: true}))).toBe("close-overlay");
    });

    it("不上单字母键", () => {
        for (const letter of ["j", "k", "h", "l", "n", "p"]) {
            expect(resolveReaderKeyCommand(key({key: letter}), ctx())).toBe("none");
        }
    });
});
