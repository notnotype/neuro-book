/**
 * SurveyQuestion（同名 .md；docs/specs/feedback/surveys.md 输出 7）：文字题按码点计数、超出与不能发送的字符原地写明；多选到上限后
 * 其余选项停用、答案按选项的先后；评分两端的说明接进 `aria-describedby`；漏答的标记。受控的 `value` 由测试扮演对话框写回。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {StoredSurvey} from "../../shared/contracts";
import {SAMPLE_FEATURES, SAMPLE_GENRE, SAMPLE_OVERALL, SAMPLE_WISH} from "../lab/samples";
import {feedbackCatalogs} from "../text";
import SurveyQuestion from "./SurveyQuestion.vue";

type Question = StoredSurvey["questions"][number];

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function render(question: Question, options: {readonly value?: unknown; readonly missing?: boolean} = {}) {
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
    const values: unknown[] = [];
    const wrapper = mount(SurveyQuestion, {
        global: {provide: provideText(port)},
        props: {
            question,
            index: 1,
            missing: options.missing ?? false,
            value: (options.value ?? null) as never,
            "onUpdate:value": (value: unknown) => {
                values.push(value);
                void wrapper.setProps({value: value as never});
            },
        },
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, values};
}

const root = (): HTMLElement => document.querySelector<HTMLElement>("[data-feedback-question]")!;
const count = (): HTMLElement => document.querySelector<HTMLElement>("[data-feedback-count]")!;
const problem = (): string | null => document.querySelector("[data-feedback-text-problem]")?.textContent?.trim() ?? null;
/** 这一题的组（单选、评分是 radiogroup，多选是 group），文字题是输入框。 */
const control = (): HTMLElement => root().querySelector<HTMLElement>("[role='radiogroup'], [role='group'], textarea")!;
const textOf = (ids: string | null): string[] => (ids ?? "").split(" ").filter((id) => id !== "").map((id) => document.getElementById(id)?.textContent?.trim() ?? "");
/** 组名念出的字：`aria-labelledby` 指向的各段。 */
const accessibleName = (): string => textOf(control().getAttribute("aria-labelledby")).join(" ");
/**
 * 题干一行里看得见的提示（“选答”、多选的上限，或漏答的“必答”标记）：组名引用的是题干与读屏专用的那段，同一行里不被引用的就是
 * 提示。
 */
function aside(): string {
    const ids = (control().getAttribute("aria-labelledby") ?? "").split(" ");
    const prompt = document.getElementById(ids[0]!)!;
    return [...prompt.parentElement!.children].filter((element) => !ids.includes(element.id)).map((element) => element.textContent?.trim() ?? "").join("");
}

async function type(value: string): Promise<void> {
    const box = document.querySelector("textarea")!;
    box.value = value;
    box.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

describe("SurveyQuestion", () => {
    it("文字题按码点计数：100 个表情（各两个 UTF-16 单元）正好到上限，再多一个就超出、原地写超出几个", async () => {
        await render(SAMPLE_WISH);
        expect(count().textContent?.trim()).toBe("0 / 100");
        await type("😀".repeat(100));
        expect(count().textContent?.trim()).toBe("100 / 100");
        expect(count().hasAttribute("data-over")).toBe(false);
        expect(problem()).toBeNull();

        await type("😀".repeat(101));
        expect(count().textContent?.trim()).toBe("101 / 100");
        expect(count().hasAttribute("data-over")).toBe(true);
        expect(problem()).toBe("超出 1 个字");
        const box = document.querySelector("textarea")!;
        expect(box.getAttribute("aria-invalid")).toBe("true");
        // 原因接进输入框的说明，读屏聚焦时念得到。
        // 原因换下了提醒那一句，说明跟着换：念原因与计数，藏起来的提醒不念。
        const described = textOf(box.getAttribute("aria-describedby"));
        expect(described).toContain("超出 1 个字");
        expect(described).toContain("101 / 100");
        expect(described).not.toContain("不要写姓名、联系方式等能认出身份的信息");

        await type("😀".repeat(100));
        expect(problem()).toBeNull();
        expect(textOf(box.getAttribute("aria-describedby"))).toEqual(["不要写姓名、联系方式等能认出身份的信息", "100 / 100"]);
    });

    it("文字里有控制字符时写明不能发送；输入框不截断，原样留着", async () => {
        const {values} = await render(SAMPLE_WISH);
        await type("第一行\u0007响铃");
        expect(problem()).toBe("有不能发送的控制字符");
        expect(values.at(-1)).toBe("第一行\u0007响铃");
        await type("第一行\n第二行");
        expect(problem()).toBeNull();
    });

    it("多选：题干旁写上限，选满之后其余选项停用、写已选几项；答案按选项的先后排", async () => {
        const {values} = await render(SAMPLE_FEATURES);
        const meta = aside;
        const boxes = (): HTMLInputElement[] => [...root().querySelectorAll<HTMLInputElement>("input[type='checkbox']")];
        expect(meta()).toBe("最多选 2 项");
        boxes()[2]!.click();
        await flushPromises();
        boxes()[0]!.click();
        await flushPromises();
        expect(values.at(-1)).toEqual(["outline", "agent"]);
        expect(meta()).toBe("已选 2 / 2");
        expect(boxes().map((box) => box.disabled)).toEqual([false, true, false, true]);
    });

    it("评分：五个数字键；两端有说明时接进说明，没有说明时不画也不接", async () => {
        const {values} = await render(SAMPLE_OVERALL);
        const group = root().querySelector<HTMLElement>("[role='radiogroup']")!;
        const keys = [...group.querySelectorAll<HTMLElement>("[role='radio']")];
        expect(keys.map((key) => key.textContent?.trim())).toEqual(["1", "2", "3", "4", "5"]);
        const ends = document.getElementById((group.getAttribute("aria-describedby") ?? "").split(" ").at(-1)!);
        expect(ends?.textContent?.replace(/\s/gu, "")).toBe("很不顺手很顺手");
        keys[3]!.click();
        await flushPromises();
        expect(values).toEqual([4]);

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        await render({...SAMPLE_OVERALL, lowLabel: "", highLabel: ""});
        expect(root().textContent).not.toContain("很顺手");
        expect(root().querySelector("[role='radiogroup']")?.getAttribute("aria-describedby") ?? "").toBe("");
    });

    it("漏答：根带 data-missing、选项组标 aria-invalid，题干旁换成“必答”标记（不只靠颜色）；选答题的题干旁写“选答”，必答题平时不写", async () => {
        const {wrapper} = await render(SAMPLE_GENRE);
        expect(aside()).toBe("");
        await wrapper.setProps({missing: true});
        await flushPromises();
        expect(root().hasAttribute("data-missing")).toBe(true);
        expect(control().getAttribute("aria-invalid")).toBe("true");
        expect(aside()).toBe("必答");

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        await render(SAMPLE_WISH);
        expect(root().hasAttribute("data-missing")).toBe(false);
        expect(aside()).toBe("选答");
    });

    it.each([
        ["单选", SAMPLE_GENRE],
        ["多选", {...SAMPLE_FEATURES, required: true}],
        ["评分", SAMPLE_OVERALL],
        ["文字", {...SAMPLE_WISH, required: true}],
    ] as const)("可访问性（%s，必答）：组名指向题干，读屏知道这题必答", async (_kind, question) => {
        await render(question);
        expect(accessibleName().startsWith(question.prompt)).toBe(true);
        // 单选、评分组写 aria-required，文字框是原生 required；复选组不能带 aria-required，组名里接上“必答”。
        const required = control().getAttribute("aria-required") === "true" || (control() as HTMLTextAreaElement).required === true || accessibleName() === `${question.prompt} 必答`;
        expect(required).toBe(true);
    });

    it.each([
        ["单选", {...SAMPLE_GENRE, required: false}],
        ["多选", SAMPLE_FEATURES],
        ["评分", {...SAMPLE_OVERALL, required: false}],
        ["文字", SAMPLE_WISH],
    ] as const)("可访问性（%s，选答）：组名只有题干，不标必答", async (_kind, question) => {
        await render(question);
        expect(accessibleName()).toBe(question.prompt);
        expect(control().getAttribute("aria-required") === "true").toBe(false);
        expect((control() as HTMLTextAreaElement).required === true).toBe(false);
    });
});
