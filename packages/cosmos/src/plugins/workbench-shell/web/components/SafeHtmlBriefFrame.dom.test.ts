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
    it("锁定 sandbox='allow-scripts'（无 allow-same-origin）与 no-referrer，并注入 CSP", () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {headline: "测试安全简报", html: "<p>Hello Safe Sandbox</p>", appearance: "light"},
        });
        mountedWrappers.push(wrapper);

        const iframe = wrapper.get("iframe[data-cosmos-sandbox-iframe]");
        expect(iframe.attributes("sandbox")).toBe("allow-scripts");
        expect(iframe.attributes("sandbox")).not.toContain("allow-same-origin");
        expect(iframe.attributes("referrerpolicy")).toBe("no-referrer");
        expect(iframe.attributes("title")).toBe("测试安全简报");

        const srcDoc = iframe.attributes("srcdoc") ?? "";
        expect(srcDoc).toContain(SAFE_HTML_SANDBOX_CSP);
        expect(srcDoc).toContain("Hello Safe Sandbox");
    });

    it("仅采信 origin==='null' + 匹配 source + 匹配随机 mountToken 的高度消息并钳制到 [240, 4000]px", async () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {headline: "高度测试简报", html: "<p>Content</p>", appearance: "dark"},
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

    it("沙箱内按 Escape 经带 token 的消息转成 escape 事件；错误 token 与错误来源不转发", async () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {headline: "Esc 简报", html: "<p>x</p>"},
        });
        mountedWrappers.push(wrapper);

        const iframeEl = wrapper.get("iframe[data-cosmos-sandbox-iframe]").element as HTMLIFrameElement;
        const mountToken = /K="([a-f0-9]+)"/u.exec(iframeEl.getAttribute("srcdoc") ?? "")![1]!;
        const fakeContentWindow = {} as Window;
        Object.defineProperty(iframeEl, "contentWindow", {configurable: true, value: fakeContentWindow});

        const send = (init: {origin: string; source: unknown; token: string}) =>
            window.dispatchEvent(new MessageEvent("message", {
                origin: init.origin,
                source: init.source as MessageEventSource,
                data: {type: "cosmos:escape", token: init.token},
            }));

        send({origin: "null", source: fakeContentWindow, token: "wrong_token_9999"});
        send({origin: "null", source: {} as Window, token: mountToken});
        send({origin: "http://127.0.0.1:4600", source: fakeContentWindow, token: mountToken});
        await nextTick();
        expect(wrapper.emitted("escape")).toBeUndefined();

        send({origin: "null", source: fakeContentWindow, token: mountToken});
        await nextTick();
        expect(wrapper.emitted("escape")).toHaveLength(1);
    });

    it("srcdoc 首次加载之后再出现 load 视为被沙箱脚本导航走：撤掉 iframe；换外观重写 srcdoc 不算", async () => {
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {headline: "导航简报", html: "<p>x</p>", appearance: "light"},
        });
        mountedWrappers.push(wrapper);

        await wrapper.get("iframe[data-cosmos-sandbox-iframe]").trigger("load");
        expect(wrapper.find("iframe[data-cosmos-sandbox-iframe]").exists()).toBe(true);

        // 换外观：srcdoc 重写后浏览器会再发一次“首次”load
        await wrapper.setProps({appearance: "dark"});
        await wrapper.get("iframe[data-cosmos-sandbox-iframe]").trigger("load");
        expect(wrapper.find("iframe[data-cosmos-sandbox-iframe]").exists()).toBe(true);

        // 第二次 load（没有 srcdoc 变化）：脚本把 iframe 导航走了
        await wrapper.get("iframe[data-cosmos-sandbox-iframe]").trigger("load");
        expect(wrapper.find("iframe[data-cosmos-sandbox-iframe]").exists()).toBe(false);
        expect(wrapper.get("[data-cosmos-sandbox-navigated]").text()).toContain("已离开原页面");
    });

    it("五套昼夜纸墨主题切换时同步注入对应配色变量至安全 HTML 沙箱", async () => {
        const {COSMOS_THEME_IDS, COSMOS_THEMES} = await import("cosmos/shared/palette");
        const wrapper = mount(SafeHtmlBriefFrame, {
            props: {headline: "多主题简报", html: "<p>Theme</p>", appearance: "light", themeId: "warm-paper"},
        });
        mountedWrappers.push(wrapper);

        for (const themeId of COSMOS_THEME_IDS) {
            const def = COSMOS_THEMES[themeId];
            await wrapper.setProps({appearance: def.appearance, themeId});
            const srcDoc = wrapper.get("iframe[data-cosmos-sandbox-iframe]").attributes("srcdoc") ?? "";
            expect(srcDoc).toContain(`data-cosmos-theme="${themeId}"`);
            expect(srcDoc).toContain(`--surface: ${def.palette["--bg-panel"]}`);
            expect(srcDoc).toContain(`--accent: ${def.palette["--accent-main"]}`);
        }
    });
});
