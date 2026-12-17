import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {SAFE_HTML_HEIGHT_MAX, SAFE_HTML_HEIGHT_MIN, SAFE_HTML_SANDBOX_CSP} from "cosmos/shared/safe-html/sandbox";

import SafeHtmlBriefFrame from "./SafeHtmlBriefFrame.vue";

const mountedWrappers: Array<ReturnType<typeof mount>> = [];

afterEach(() => {
    while (mountedWrappers.length > 0) {
        mountedWrappers.pop()!.unmount();
    }
});

describe("SafeHtmlBriefFrame", () => {
    it("锁定 sandbox='allow-scripts'（无 allow-same-origin）、no-referrer 与宿主 Provenance 外框", () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {
                headline: "测试安全简报",
                summary: "这是一段摘要",
                html: "<p>Hello Safe Sandbox</p>",
                htmlSha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
                evidence: [{itemId: "e-1", sourceName: "RSS A", quote: "引文一"}],
                appearance: "light",
            },
        });
        mountedWrappers.push(wrapper);

        const iframe = wrapper.get("iframe[data-cosmos-sandbox-iframe]");
        expect(iframe.attributes("sandbox")).toBe("allow-scripts");
        expect(iframe.attributes("sandbox")).not.toContain("allow-same-origin");
        expect(iframe.attributes("referrerpolicy")).toBe("no-referrer");

        const srcDoc = iframe.attributes("srcdoc") ?? "";
        expect(srcDoc).toContain(SAFE_HTML_SANDBOX_CSP);
        expect(srcDoc).toContain("Hello Safe Sandbox");

        // 宿主侧外框在 iframe 外展示隔离标签、SHA-256 前缀与溯源证据
        expect(wrapper.text()).toContain("隔离沙箱视图");
        expect(wrapper.text()).toContain("abcdef012345");
        expect(wrapper.text()).toContain("引文一");
    });

    it("仅采信 origin==='null' + 匹配 source + 匹配随机 mountToken 的高度消息并钳制到 [240, 4000]px", async () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {
                headline: "高度测试简报",
                summary: "高度校验",
                html: "<p>Content</p>",
                htmlSha256: "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
                evidence: [],
                appearance: "dark",
            },
        });
        mountedWrappers.push(wrapper);

        const iframeEl = wrapper.get("iframe[data-cosmos-sandbox-iframe]").element as HTMLIFrameElement;
        const srcDoc = iframeEl.getAttribute("srcdoc") ?? "";
        const tokenMatch = /K="([a-f0-9]+)"/u.exec(srcDoc);
        expect(tokenMatch).not.toBeNull();
        const mountToken = tokenMatch![1]!;

        // 绑定可比较的模拟 contentWindow 对象引用
        const fakeContentWindow = {} as Window;
        Object.defineProperty(iframeEl, "contentWindow", {
            configurable: true,
            value: fakeContentWindow,
        });

        // 1. 伪造同源 origin 必须被忽略
        window.dispatchEvent(new MessageEvent("message", {
            origin: "http://127.0.0.1:4600",
            source: fakeContentWindow,
            data: {type: "cosmos:custom-height", token: mountToken, height: 900},
        }));
        await nextTick();
        expect(iframeEl.style.height).toBe("480px");

        // 2. 错误 token 必须被忽略
        window.dispatchEvent(new MessageEvent("message", {
            origin: "null",
            source: fakeContentWindow,
            data: {type: "cosmos:custom-height", token: "wrong_token_9999", height: 900},
        }));
        await nextTick();
        expect(iframeEl.style.height).toBe("480px");

        // 3. 合法消息更新高度
        window.dispatchEvent(new MessageEvent("message", {
            origin: "null",
            source: fakeContentWindow,
            data: {type: "cosmos:custom-height", token: mountToken, height: 760},
        }));
        await nextTick();
        expect(iframeEl.style.height).toBe("760px");

        // 4. 下限与上限钳制 [240, 4000]
        window.dispatchEvent(new MessageEvent("message", {
            origin: "null",
            source: fakeContentWindow,
            data: {type: "cosmos:custom-height", token: mountToken, height: 12},
        }));
        await nextTick();
        expect(iframeEl.style.height).toBe(`${SAFE_HTML_HEIGHT_MIN}px`);

        window.dispatchEvent(new MessageEvent("message", {
            origin: "null",
            source: fakeContentWindow,
            data: {type: "cosmos:custom-height", token: mountToken, height: 99_999},
        }));
        await nextTick();
        expect(iframeEl.style.height).toBe(`${SAFE_HTML_HEIGHT_MAX}px`);
    });
});
