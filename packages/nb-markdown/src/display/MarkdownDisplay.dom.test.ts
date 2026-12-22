/**
 * MarkdownDisplay 不经任何插件挂上（docs/specs/ui/markdown-display.md；nb-story 这类宿主的用法）：没有提供宿主时用内置方言
 * 加核心语法与缺省的目标分类；宿主经 `provideMarkdownHost` 换语言；组不成语言时按纯文字显示、记诊断。
 * neuro-book 的方言、作品文件的小块与流式等其余条目由 `packages/neuro-book/src/plugins/markdown/web/components/
 * MarkdownDisplay.dom.test.ts` 经它的宿主挂组件运行。
 */

import {mount} from "@vue/test-utils";
import {defineComponent, h} from "vue";
import {afterEach, describe, expect, it, vi} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideMarkdownHost} from "../host";
import type {MarkdownHost} from "../host";
import {coreSyntax, createMarkdownLanguage} from "../language";
import MarkdownDisplay from "./MarkdownDisplay.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

/** 在一个提供宿主的外层组件里挂展示器；不给 `host` 时不提供。 */
function display(text: string, host?: Partial<MarkdownHost>) {
    const Outer = defineComponent({
        props: {text: {type: String, required: true}},
        setup: (props, {attrs}) => {
            if (host !== undefined) provideMarkdownHost(host);
            return () => h(MarkdownDisplay, {...attrs, locale: "zh-CN", text: props.text});
        },
    });
    const activations: unknown[] = [];
    const wrapper = mount(Outer, {props: {text}, attrs: {onActivate: (activation: unknown) => activations.push(activation)}, attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, activations};
}

const settled = (wrapper: ReturnType<typeof display>["wrapper"]) => waitUntil("展示器画完", () => (wrapper.find("[data-markdown-display]").element.childElementCount > 0 ? true : null));

describe("不经插件挂上的展示器", () => {
    it("没有宿主：内置方言照常显示；别的方案的链接（nb-story 的出处）是引用小块，点击发 reference；外部链接发 link", async () => {
        const {wrapper, activations} = display("见[41.20](paragraph://41.20)与[官网](https://example.com)，<mark>重点</mark>。\n");
        await settled(wrapper);
        expect(wrapper.find("mark").text()).toBe("重点");
        const chip = wrapper.find("[data-reference-link='other']");
        expect(chip.text()).toBe("41.20");
        // 点链接本身：展示器在冒泡时拦下默认跳转，交给宿主（happy-dom 在链接上派发的点击没被拦下时会真的去取地址）。
        const clicks = ["a[href='paragraph://41.20']", "a[href='https://example.com']"].map((selector) => {
            const event = new MouseEvent("click", {bubbles: true, cancelable: true});
            wrapper.find(selector).element.dispatchEvent(event);
            return event.defaultPrevented;
        });
        expect(clicks).toEqual([true, true]);
        expect(activations).toEqual([{kind: "reference", target: "paragraph://41.20"}, {kind: "link", href: "https://example.com"}]);
    });

    it("宿主给的语言：只有核心语法时方言标签按原样显示", async () => {
        const {wrapper} = display("<mark>重点</mark>\n", {language: () => createMarkdownLanguage([coreSyntax])});
        await settled(wrapper);
        expect(wrapper.find("mark").exists()).toBe(false);
        expect(wrapper.text()).toContain("<mark>重点</mark>");
    });

    it("“失败与恢复”：组不成语言时按纯文字显示原文、记诊断，之后的更新照常显示新的原文", async () => {
        const reports: string[] = [];
        const {wrapper} = display("第一段 **粗**\n", {
            language: () => {
                throw new Error("组不成");
            },
            report: (event) => reports.push(event),
        });
        await waitUntil("纯文字", () => (wrapper.text() === "第一段 **粗**" ? true : null));
        expect(reports).toEqual(["markdown.display.failed"]);
        await wrapper.setProps({text: "第二段\n"});
        await waitUntil("新的原文", () => (wrapper.text() === "第二段" ? true : null));
    });
});

describe("按需加载渲染器", () => {
    it("“失败与恢复”：渲染器的块加载失败时按纯文字显示原文、记 markdown.component.load-failed；之后挂上的展示器重新加载、照常显示", async () => {
        // 换一份模块实例：本文件前面的用例已经把引擎加载进缓存了。宿主的注入键也要取同一份实例里的。
        vi.resetModules();
        // test-lint-allow module-mock: 要的是块加载失败（动态 import reject），没有真实实现能在测试里让它失败；只换掉这一个按需加载的模块
        vi.doMock("./engine", () => {
            throw new Error("块取不到");
        });
        const {default: FreshDisplay} = await import("./MarkdownDisplay.vue");
        const {provideMarkdownHost: provideFresh} = await import("../host");
        const reports: string[] = [];
        const mountFresh = (text: string) => {
            const Outer = defineComponent({
                setup: () => {
                    provideFresh({report: (event) => reports.push(event)});
                    return () => h(FreshDisplay, {locale: "zh-CN", text});
                },
            });
            const wrapper = mount(Outer, {attachTo: document.body});
            mounted.push(wrapper);
            return wrapper;
        };

        const failed = mountFresh("第一段 **粗**\n");
        await waitUntil("纯文字", () => (failed.text() === "第一段 **粗**" ? true : null));
        expect(reports).toEqual(["markdown.component.load-failed"]);

        vi.doUnmock("./engine");
        const recovered = mountFresh("第二段 **粗**\n");
        await waitUntil("重新加载后照常显示", () => (recovered.find("strong").exists() ? true : null));
        expect(recovered.find("strong").text()).toBe("粗");
        expect(reports).toEqual(["markdown.component.load-failed"]);
    });
});

describe("代码块的复制按钮（输出 10）", () => {
    it("每个代码块（包括列表里的）有一个复制按钮，复制的是整块原文；流式改了内容后复制新的全文", async () => {
        const first = "const a = 1;\n\n  缩进的一行";
        const {wrapper} = display(`说明\n\n\`\`\`ts\n${first}\n\`\`\`\n\n- 列表\n\n  \`\`\`\n  echo hi\n  \`\`\`\n`);
        await waitUntil("两个代码块", () => (wrapper.findAll("pre").length === 2 ? true : null));
        const buttons = () => wrapper.findAll("pre + * button");
        expect(buttons()).toHaveLength(2);
        // 按钮不在 `pre` 里：代码块横向滚动时它不跟着走，复制的文字也不混进按钮的名字。
        expect(wrapper.findAll("pre button")).toHaveLength(0);
        expect(wrapper.findAll("pre")[0]?.text()).toBe(first);

        await buttons()[0]!.trigger("click");
        await waitUntil("复制完成", () => (wrapper.find("[data-copy-state='copied']").exists() ? true : null));
        expect(await navigator.clipboard.readText()).toBe(first);
        await buttons()[1]!.trigger("click");
        await waitUntil("第二块复制完成", async () => ((await navigator.clipboard.readText()) === "echo hi" ? true : null));

        await wrapper.setProps({text: "```ts\nconst b = 2;\n```\n"});
        await waitUntil("新的代码块", () => (wrapper.find("pre").text() === "const b = 2;" ? true : null));
        await buttons()[0]!.trigger("click");
        await waitUntil("复制新的全文", async () => ((await navigator.clipboard.readText()) === "const b = 2;" ? true : null));
    });
});
