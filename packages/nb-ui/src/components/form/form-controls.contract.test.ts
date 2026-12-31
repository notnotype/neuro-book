import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {mount} from "@vue/test-utils";
import {nextTick} from "vue";
import {describe, expect, it} from "vitest";
import Checkbox from "./Checkbox.vue";
import Switch from "../controls/Switch.vue";
import Input from "./Input.vue";
import NumberInput from "./NumberInput.vue";
import Select from "../popup/Select.vue";
import Textarea from "./Textarea.vue";
import Slider from "./Slider.vue";
import RadioGroup from "./RadioGroup.vue";

describe("phase 2 form control contracts", () => {
    it("keeps Input numeric attributes, prefix slot and focus event", async () => {
        const wrapper = mount(Input, {
            props: {
                modelValue: "12",
                type: "number",
                min: "0",
                max: "20",
                step: "0.5",
            },
            slots: {prefix: "<span data-prefix>¥</span>"},
        });
        const input = wrapper.get("input");
        expect(wrapper.get("[data-prefix]").text()).toBe("¥");
        expect(input.attributes("min")).toBe("0");
        expect(input.attributes("max")).toBe("20");
        expect(input.attributes("step")).toBe("0.5");
        await input.trigger("focus");
        expect(wrapper.emitted("focus")).toHaveLength(1);
    });

    it("marks every Input native branch without changing its model contract", async () => {
        const bare = mount(Input, {props: {modelValue: "bare"}});
        const wrapped = mount(Input, {
            props: {modelValue: "wrapped"},
            slots: {prefix: "<span>@</span>"},
        });

        expect(bare.get("input").classes()).toContain("nb-ui-native-input");
        expect(wrapped.get("input").classes()).toContain("nb-ui-native-input");
        await bare.get("input").setValue("updated");
        expect(bare.emitted("update:modelValue")?.at(-1)).toEqual(["updated"]);
    });

    // 外框与聚焦光晕都出自表单控件基座 `.nb-ui-control`（styles.css）；happy-dom 不算分层样式，外观在浏览器里看，这里只守来源。
    it("variant bare 的两个分支都不挂字段外框、没有左右内边距（文字与容器的内边距对齐），出错时仍报给读屏", async () => {
        const plain = mount(Input, {props: {modelValue: "zhù yīn", variant: "bare", invalid: true}});
        const small = mount(Input, {props: {modelValue: "", variant: "bare", size: "sm"}});
        const decorated = mount(Input, {props: {modelValue: "", variant: "bare", clearable: true}, slots: {suffix: "<span>✓</span>"}});
        const framed = mount(Input, {props: {modelValue: ""}});
        expect(framed.classes()).toContain("nb-ui-control");
        expect(framed.classes()).toContain("nb-ui-control-px");
        for (const root of [plain, small, decorated]) {
            expect(root.classes()).not.toContain("nb-ui-control");
            expect(root.classes()).not.toContain("border");
            expect(root.classes().filter((name) => name === "nb-ui-control-px" || name.startsWith("px-"))).toEqual([]);
        }
        expect(plain.get("input").attributes("aria-invalid")).toBe("true");
        await plain.get("input").setValue("lín xī");
        expect(plain.emitted("update:modelValue")?.at(-1)).toEqual(["lín xī"]);
    });

    // 高度怎么随内容变要在浏览器里看（happy-dom 没有排版，`scrollHeight` 恒为 0）；这里守来源：外框与拖拽把手、值的往返。
    it("Textarea 的 variant bare 不挂字段外框与内边距、不可拖拽缩放；带框的开着 autosize 仍可拖高", async () => {
        const framed = mount(Textarea, {props: {modelValue: "一"}});
        const bare = mount(Textarea, {props: {modelValue: "二", variant: "bare", invalid: true}});
        const auto = mount(Textarea, {props: {modelValue: "三", autosize: true}});
        expect(framed.classes()).toEqual(expect.arrayContaining(["nb-ui-control", "border", "resize-y"]));
        expect(bare.classes()).not.toContain("nb-ui-control");
        expect(bare.classes()).not.toContain("border");
        expect(bare.classes()).toContain("resize-none");
        expect(bare.classes().filter((name) => name.startsWith("px-") || name.startsWith("py-"))).toEqual([]);
        expect(bare.attributes("aria-invalid")).toBe("true");
        expect(auto.classes()).toContain("resize-y");
        // 两档的字号跟主题变量走，与 Input 一致；sm 的内边距也小一档。
        const small = mount(Textarea, {props: {modelValue: "四", size: "sm"}});
        expect(framed.classes()).toContain("text-[length:var(--text-sm)]");
        expect(small.classes()).toContain("text-[length:var(--text-xs)]");
        expect(small.classes()).not.toContain("px-3");
        await bare.setValue("改过");
        expect(bare.emitted("update:modelValue")?.at(-1)).toEqual(["改过"]);
        // 行高：不给按 size（类），给了就是行内样式，调用方不用靠样式顺序去盖。
        expect((bare.element as HTMLElement).style.lineHeight).toBe("");
        const loose = mount(Textarea, {props: {modelValue: "五", variant: "bare", lineHeight: "1.7"}});
        expect((loose.element as HTMLElement).style.lineHeight).toBe("1.7");
    });

    // happy-dom 没有排版，`scrollHeight` 恒为 0：用元素上的数据属性喂内容高度，核对夹取的算法（外观与真实高度由 Lab 与 e2e 看）。
    it("Textarea 的 autosize：高度等于内容高度，至多 maxRows 行（行高为 normal 时按字号估），超出时在里面滚动；border-box 时含边框", async () => {
        const proto = HTMLTextAreaElement.prototype;
        const original = Object.getOwnPropertyDescriptor(proto, "scrollHeight");
        Object.defineProperty(proto, "scrollHeight", {configurable: true, get(this: HTMLElement) {
            return Number(this.dataset.content ?? 0);
        }});
        try {
            const wrapper = mount(Textarea, {props: {modelValue: "x", autosize: true, maxRows: 3, variant: "bare"}, attrs: {style: "line-height: 20px; padding: 0; box-sizing: content-box", "data-content": "50"}, attachTo: document.body});
            const element = wrapper.element as HTMLTextAreaElement;
            await nextTick();
            expect(element.style.height).toBe("50px");
            expect(element.style.overflowY).toBe("hidden");
            element.dataset.content = "200";
            await wrapper.setProps({modelValue: "很多行"});
            await nextTick();
            await nextTick();
            expect(element.style.height).toBe("60px");
            expect(element.style.overflowY).toBe("auto");
            wrapper.unmount();
            // 行高是 normal：按字号 14px 的 1.2 倍（16.8px）估，3 行约 50px。
            const normal = mount(Textarea, {props: {modelValue: "x", autosize: true, maxRows: 3, variant: "bare"}, attrs: {style: "font-size: 14px; padding: 0; box-sizing: content-box", "data-content": "200"}, attachTo: document.body});
            await nextTick();
            expect(Number.parseFloat((normal.element as HTMLElement).style.height)).toBeCloseTo(50.4, 1);
            normal.unmount();
            // border-box：高度含上下边框，上限含内边距与边框。
            const boxed = mount(Textarea, {props: {modelValue: "x", autosize: true, maxRows: 3, variant: "bare"}, attrs: {style: "line-height: 20px; padding: 4px 0; border-top: 1px solid; border-bottom: 1px solid; box-sizing: border-box", "data-content": "30"}, attachTo: document.body});
            await nextTick();
            expect((boxed.element as HTMLElement).style.height).toBe("32px");
            (boxed.element as HTMLElement).dataset.content = "500";
            await boxed.setProps({modelValue: "很多"});
            await nextTick();
            await nextTick();
            // 3 行 60 + 内边距 8 + 边框 2。
            expect((boxed.element as HTMLElement).style.height).toBe("70px");
            boxed.unmount();
        } finally {
            if (original === undefined) Reflect.deleteProperty(proto, "scrollHeight");
            else Object.defineProperty(proto, "scrollHeight", original);
        }
    });

    it("Textarea 的 autosize：内容少时不矮过 minRows 行；用户拖出的高度作为下限，可以高过 maxRows，拖矮的下次重量长回内容", async () => {
        const proto = HTMLTextAreaElement.prototype;
        const original = Object.getOwnPropertyDescriptor(proto, "scrollHeight");
        Object.defineProperty(proto, "scrollHeight", {configurable: true, get(this: HTMLElement) {
            return Number(this.dataset.content ?? 0);
        }});
        try {
            const wrapper = mount(Textarea, {props: {modelValue: "x", autosize: true, minRows: 4, maxRows: 6}, attrs: {style: "line-height: 20px; padding: 0; box-sizing: content-box", "data-content": "20"}, attachTo: document.body});
            const element = wrapper.element as HTMLTextAreaElement;
            await nextTick();
            expect(element.style.height).toBe("80px");
            expect(element.style.overflowY).toBe("hidden");

            // 拖高到 200（浏览器直接改行内高度），内容再变也不矮过它，内容放得下就不滚动。
            element.style.height = "200px";
            element.dataset.content = "100";
            await wrapper.setProps({modelValue: "几行"});
            await nextTick();
            await nextTick();
            expect(element.style.height).toBe("200px");
            expect(element.style.overflowY).toBe("hidden");
            // 内容比拖出的高度还多：照旧夹在 maxRows（120）以内的长法不会盖过拖出的 200，多出的在里面滚动。
            element.dataset.content = "400";
            await wrapper.setProps({modelValue: "很多行"});
            await nextTick();
            await nextTick();
            expect(element.style.height).toBe("200px");
            expect(element.style.overflowY).toBe("auto");

            // 拖矮到 30：下次重量长回内容的高度（夹在 maxRows 以内）。
            element.style.height = "30px";
            element.dataset.content = "100";
            await wrapper.setProps({modelValue: "又几行"});
            await nextTick();
            await nextTick();
            expect(element.style.height).toBe("100px");
            wrapper.unmount();
        } finally {
            if (original === undefined) Reflect.deleteProperty(proto, "scrollHeight");
            else Object.defineProperty(proto, "scrollHeight", original);
        }
    });

    it("scopes every native search and number pseudo-element selector to the marker", () => {
        const css = readFileSync(resolve(import.meta.dirname, "../../styles.css"), "utf8");
        const style = document.createElement("style");
        style.textContent = css;
        document.head.append(style);
        const selectors = [...(style.sheet?.cssRules ?? [])]
            .flatMap((rule) => "selectorText" in rule ? String(rule.selectorText).split(",") : [])
            .map((selector) => selector.trim());
        style.remove();

        const nativeDecorationSelectors = selectors.filter((selector) => /webkit-(?:search|inner-spin|outer-spin)|input\[type="number"\]/u.test(selector));
        expect(nativeDecorationSelectors.length).toBeGreaterThan(0);
        expect(nativeDecorationSelectors.every((selector) => selector.includes("input.nb-ui-native-input"))).toBe(true);
    });

    it("preserves NumberInput editing states and applies bounded stepping", async () => {
        const wrapper = mount(NumberInput, {
            props: {modelValue: "-", min: "0", max: "2", step: "0.5"},
        });
        const input = wrapper.get("input");
        await input.setValue("1.");
        expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["1."]);

        await wrapper.setProps({modelValue: "1.5"});
        await wrapper.get("button[aria-label='增加']").trigger("click");
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["2"]);

        await wrapper.setProps({modelValue: "2"});
        await wrapper.get("button[aria-label='增加']").trigger("click");
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["2"]);

        await input.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("submit")).toHaveLength(1);
    });

    it("NumberInput 的 stepFrom：值为空时加减从它起", async () => {
        const wrapper = mount(NumberInput, {props: {modelValue: "", min: "20", max: "61", stepFrom: "35"}});
        const [minus, plus] = wrapper.findAll("button");
        await plus!.trigger("click");
        await minus!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["36"], ["34"]]);
    });

    it("NumberInput 的 maxText：值到 max 时框里显示这几个字，从它减一步回到上一个数", async () => {
        const wrapper = mount(NumberInput, {props: {modelValue: "61", min: "20", max: "61", maxText: "铺满"}});
        const input = wrapper.get("input").element as HTMLInputElement;
        expect(input.value).toBe("铺满");
        await wrapper.findAll("button")[0]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["60"]]);
        await wrapper.setProps({modelValue: "34"});
        expect(input.value).toBe("34");
    });

    it("renders Select placeholder, rich options and compact direction contract", async () => {
        const wrapper = mount(Select, {
            props: {
                modelValue: "",
                placeholder: "选择格式",
                size: "sm",
                dropdownDirection: "up",
                options: [
                    {label: "Markdown", value: "md", description: "纯文本标记", iconClass: "i-lucide-file-text"},
                    {label: "PDF", value: "pdf", description: "暂不可用", disabled: true, tone: "danger"},
                ],
            },
            attachTo: document.body,
        });
        const trigger = wrapper.get("[role='combobox']");
        expect(trigger.text()).toContain("选择格式");
        expect(trigger.classes()).toContain("nb-ui-control-h-sm");
        await trigger.trigger("focus");
        expect(wrapper.emitted("focus")).toHaveLength(1);
        await trigger.trigger("keydown", {key: "Enter"});
        await nextTick();
        await nextTick();

        expect(document.body.textContent).toContain("纯文本标记");
        expect(document.body.textContent).toContain("暂不可用");
        const pdfOption = Array.from(document.querySelectorAll("[role='option']")).find((option) => option.textContent?.includes("暂不可用"));
        expect(pdfOption?.querySelector(".rounded-full")?.classList.contains("bg-[var(--status-danger)]")).toBe(true);
        expect(document.querySelector("[role='listbox']")?.getAttribute("data-side")).toBe("top");
        wrapper.unmount();
    });

    it("forwards class and attributes to the Select trigger and drops the conflicting default width", () => {
        // SelectRoot 是多根组件，Vue 不自动继承；不显式转发的话宽度与 aria-label 会被静默丢弃
        const wrapper = mount(Select, {
            props: {modelValue: "md", options: [{label: "Markdown", value: "md"}]},
            attrs: {"class": "w-[170px]", "aria-label": "导出格式", "data-testid": "format"},
        });
        const trigger = wrapper.get("[role='combobox']");
        expect(trigger.attributes("aria-label")).toBe("导出格式");
        expect(trigger.attributes("data-testid")).toBe("format");
        expect(trigger.classes()).toContain("w-[170px]");
        // 两条都留下的话谁生效取决于样式表先后，必须在类名层就去掉默认宽
        expect(trigger.classes()).not.toContain("w-full");
        wrapper.unmount();
    });

    it("keeps the Select default full width when no width class is passed", () => {
        const wrapper = mount(Select, {
            props: {modelValue: "md", options: [{label: "Markdown", value: "md"}]},
        });
        expect(wrapper.get("[role='combobox']").classes()).toContain("w-full");
        wrapper.unmount();
    });

    it("draws only the box when Checkbox has no text, names it from ariaLabel, and forwards focus", async () => {
        const wrapper = mount(Checkbox, {props: {modelValue: false, ariaLabel: "选中这一拍"}});
        const input = wrapper.get("input");

        expect(wrapper.text()).toBe("");
        expect(input.attributes("aria-label")).toBe("选中这一拍");
        await wrapper.setProps({modelValue: true});
        expect(wrapper.text()).toBe("");
        await input.trigger("focus");
        expect(wrapper.emitted("focus")).toHaveLength(1);
        wrapper.unmount();

        const labelled = mount(Checkbox, {props: {modelValue: true, label: "显示隐藏文件"}});
        expect(labelled.text()).toBe("显示隐藏文件");
        expect(labelled.get("input").attributes("aria-label")).toBeUndefined();
        labelled.unmount();
    });

    it("draws the keyboard focus on the visual checkbox as an offset outline, danger-coloured when invalid", () => {
        const visual = mount(Checkbox, {props: {modelValue: true}}).get("input + span");
        expect(visual.classes()).toContain("peer-focus-visible:[outline-color:var(--focus-outline)]");
        expect(visual.classes().some((className) => className.includes("shadow"))).toBe(false);

        const invalid = mount(Checkbox, {props: {modelValue: false, invalid: true}}).get("input + span");
        expect(invalid.classes()).toContain("peer-focus-visible:[outline-color:var(--status-danger)]");
    });
});

describe("Input 的透传属性", () => {
    it("带图标、清除按钮时读屏属性落在输入框上，data-* 与 class 留在外层控件上；没有装饰时全落在输入框上", () => {
        const decorated = mount(Input, {props: {modelValue: "", iconClass: "i-lucide-search", clearable: true}, attrs: {"aria-label": "搜索作品", "data-search": "", "class": "search-box"}});
        const input = decorated.get("input");
        expect(input.attributes("aria-label")).toBe("搜索作品");
        expect(decorated.attributes("aria-label")).toBeUndefined();
        expect(decorated.attributes("data-search")).toBe("");
        expect(decorated.classes()).toContain("search-box");

        const bare = mount(Input, {props: {modelValue: ""}, attrs: {"aria-label": "书名", "data-title": ""}});
        expect(bare.element.tagName).toBe("INPUT");
        expect(bare.attributes("aria-label")).toBe("书名");
        expect(bare.attributes("data-title")).toBe("");
    });
});

describe("像正文的输入框的宽度", () => {
    it("inline 的宽度写在行内样式上：调用方的宽度类盖不掉补回两侧留白的宽度", () => {
        const input = mount(Input, {props: {variant: "inline", modelValue: "深夜对质"}, attrs: {class: "w-full"}}).get("input");
        const area = mount(Textarea, {props: {variant: "inline", modelValue: "一句话"}}).get("textarea");
        expect(input.attributes("style")).toContain("width: var(--nb-control-inline-width)");
        expect(area.attributes("style")).toContain("width: var(--nb-control-inline-width)");
    });
});

describe("复选框的尺寸", () => {
    it("sm 是 15px 方框、--text-xs 的字；缺省 md 是 18px", () => {
        const small = mount(Checkbox, {props: {label: "日常", size: "sm", modelValue: true}});
        const normal = mount(Checkbox, {props: {label: "日常", modelValue: true}});
        const box = (wrapper: ReturnType<typeof mount>) => wrapper.get("input + span");
        expect(box(small).classes()).toEqual(expect.arrayContaining(["h-[15px]", "w-[15px]"]));
        expect(small.classes()).toContain("text-[length:var(--text-xs)]");
        expect(box(normal).classes()).toEqual(expect.arrayContaining(["h-[18px]", "w-[18px]"]));
        expect(normal.classes()).toContain("text-[length:var(--text-sm)]");
    });
});

describe("复选框与开关的文字色", () => {
    it("labelTone secondary 时文字是次要色，缺省是正文色", () => {
        const roots = [
            [mount(Checkbox, {props: {label: "日常", labelTone: "secondary"}}), mount(Checkbox, {props: {label: "日常"}})],
            [mount(Switch, {props: {label: "暗拍", labelTone: "secondary"}}), mount(Switch, {props: {label: "暗拍"}})],
        ] as const;
        for (const [secondary, normal] of roots) {
            expect(secondary.get("label").classes()).toContain("text-[var(--text-secondary)]");
            expect(secondary.get("label").classes()).not.toContain("text-[var(--text-main)]");
            expect(normal.get("label").classes()).toContain("text-[var(--text-main)]");
        }
    });
});

describe("滑块的刻度点", () => {
    it("只画范围内的点，位置与 reka 收在轨道内的钮中心一致：两端各收半个钮宽", () => {
        const wrapper = mount(Slider, {props: {modelValue: 50, min: 0, max: 100, marks: [0, 50, 100, 120]}});
        const marks = wrapper.findAll("[data-slider-mark]");
        // 120 在范围外，不画。
        expect(marks).toHaveLength(3);
        // 钮宽 12：0 处中心在 6px，正中在 50%，100 处在 100% − 6px。
        expect(marks.map((mark) => mark.attributes("style"))).toEqual([
            "left: calc(0% + 6px);",
            "left: calc(50% + 0px);",
            "left: calc(100% + -6px);",
        ]);
        expect(marks.every((mark) => mark.attributes("aria-hidden") === "true")).toBe(true);
    });

    it("不给刻度时一个点都不画", () => {
        expect(mount(Slider, {props: {modelValue: 10}}).findAll("[data-slider-mark]")).toHaveLength(0);
    });
});

describe("单选的圆点", () => {
    it("圆点常驻、按选中与否缩放：切换时有过渡，不是插拔", async () => {
        const wrapper = mount(RadioGroup, {props: {modelValue: "a", options: [{label: "居中单栏", value: "a"}, {label: "双页对照", value: "b"}]}});
        const dots = () => wrapper.findAll("[role='radio'] > span");
        expect(dots()).toHaveLength(2);
        expect(dots().map((dot) => dot.attributes("data-state"))).toEqual(["checked", "unchecked"]);
        await wrapper.setProps({modelValue: "b"});
        expect(dots().map((dot) => dot.attributes("data-state"))).toEqual(["unchecked", "checked"]);
    });
});
