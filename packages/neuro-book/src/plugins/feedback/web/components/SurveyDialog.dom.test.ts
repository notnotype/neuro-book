/**
 * SurveyDialog（同名 .md；docs/specs/feedback/surveys.md 输出 7 到 10）：测试扮演宿主，受控的 `open` 写回去，`submit` 记下交来的原文
 * 并回测试给的结果。状态行与漏答的标记、关闭前的确认、各种提交结果、交出的原文就是 `shared/compose.ts` 组出的那一份。
 *
 * 换步的过渡、外框高度的过渡是几何与动画，happy-dom 不排版：这里看换步后的内容与焦点，过渡由 Lab 与 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {composeResponse} from "../../shared/compose";
import type {SubmitOutcome} from "../../shared/contracts";
import {SAMPLE_ENVIRONMENT, SAMPLE_SURVEY} from "../lab/samples";
import {feedbackCatalogs} from "../text";
import SurveyDialog from "./SurveyDialog.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

/**
 * `outcome`：`submit` 回的结果；给一个函数时由测试决定什么时候 settle。`transitions`：照真实的 `<Transition>` 挂（Vue Test Utils
 * 缺省把它换成立即换内容的替身）。
 */
async function render(outcome: SubmitOutcome | (() => Promise<SubmitOutcome>) = "submitted", options: {readonly transitions?: boolean} = {}) {
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
    const submitted: string[] = [];
    const closes: boolean[] = [];
    const submitErrors: unknown[] = [];
    const wrapper = mount(SurveyDialog, {
        global: {provide: provideText(port), ...(options.transitions === true ? {stubs: {transition: false}} : {})},
        props: {
            survey: SAMPLE_SURVEY,
            environment: SAMPLE_ENVIRONMENT,
            open: true,
            submit: async (rawBody: string) => {
                submitted.push(rawBody);
                return typeof outcome === "function" ? outcome() : outcome;
            },
            // 扮演宿主：受控的开合写回去。
            "onUpdate:open": (value: boolean) => {
                closes.push(value);
                void wrapper.setProps({open: value});
            },
            "onSubmitError": (error: unknown) => {
                submitErrors.push(error);
            },
        },
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, submitted, closes, submitErrors};
}

const panel = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-feedback-dialog]");
const state = (): string | null => panel()?.getAttribute("data-feedback-dialog") ?? null;
const statusLine = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-feedback-dialog] [data-dialog-status]");
const status = (): string => statusLine()?.textContent?.trim() ?? "";
const question = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-feedback-question='${id}']`)!;
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (label: string): HTMLButtonElement | undefined => buttons().find((candidate) => candidate.textContent?.trim() === label);

async function click(label: string): Promise<void> {
    const target = button(label);
    expect(target, `没有“${label}”按钮`).toBeDefined();
    target!.click();
    await flushPromises();
}

/** 在一道题里点一个选项（单选、多选的选项格、评分的数字键），按看得见的文字找。 */
async function choose(questionId: string, label: string): Promise<void> {
    const control = [...question(questionId).querySelectorAll<HTMLElement>("[role='radio'], input[type='checkbox']")]
        .find((candidate) => (candidate.closest("label") ?? candidate).textContent?.trim() === label);
    expect(control, `第 ${questionId} 题没有“${label}”`).toBeDefined();
    control!.click();
    await flushPromises();
}

async function press(key: string): Promise<void> {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
    await flushPromises();
}

async function write(questionId: string, value: string): Promise<void> {
    const box = question(questionId).querySelector("textarea")!;
    box.value = value;
    box.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

/** 两道必答题答上，走到发送一步。 */
async function answerRequired(): Promise<void> {
    await choose("genre", "长篇");
    await choose("overall", "4");
    await click("下一步");
}

describe("SurveyDialog", () => {
    it("作答一步：状态行写已答几道；漏答时被拦下，标出漏答的题、原因换进状态行、焦点到第一道漏答的题；答上之后标记撤掉", async () => {
        await render();
        expect(state()).toBe("answer");
        expect(status()).toBe("已答 0 / 4");
        await choose("features", "大纲");
        expect(status()).toBe("已答 1 / 4");

        await click("下一步");
        expect(state()).toBe("answer");
        expect(status()).toBe("还有 2 道必答题没答");
        expect(question("genre").hasAttribute("data-missing")).toBe(true);
        expect(question("overall").hasAttribute("data-missing")).toBe(true);
        expect(question("features").hasAttribute("data-missing")).toBe(false);
        expect(question("genre").contains(document.activeElement)).toBe(true);

        await choose("genre", "短篇");
        expect(question("genre").hasAttribute("data-missing")).toBe(false);
        expect(status()).toBe("还有 1 道必答题没答");
        await choose("overall", "2");
        expect(question("overall").hasAttribute("data-missing")).toBe(false);
        expect(status()).toBe("已答 3 / 4");

        await click("下一步");
        expect(state()).toBe("preview");
        // 发送一步的状态行空着。
        expect(status()).toBe("");
    });

    it("状态行：原因按出错画（Dialog 的 status），只有原因被念出；“已答 n / 共”不播报", async () => {
        await render();
        expect(statusLine()!.hasAttribute("data-dialog-status-error")).toBe(false);
        expect(statusLine()!.getAttribute("aria-live")).toBe("polite");
        const progress = [...statusLine()!.querySelectorAll<HTMLElement>("[aria-live='off']")].map((element) => element.textContent?.trim());
        expect(progress).toEqual(["已答 0 / 4"]);

        await click("下一步");
        expect(statusLine()!.hasAttribute("data-dialog-status-error")).toBe(true);
        expect(statusLine()!.querySelector("[aria-live='off']")).toBeNull();
        expect(status()).toBe("还有 2 道必答题没答");
    });

    it("打开时焦点在第一道题上", async () => {
        await render();
        expect(question("genre").contains(document.activeElement)).toBe(true);
    });

    it("文字超出上限时被拦下，状态行写是第几题；改短之后放行", async () => {
        await render();
        await choose("genre", "长篇");
        await choose("overall", "4");
        await write("wish", "字".repeat(101));
        await click("下一步");
        expect(state()).toBe("answer");
        expect(status()).toBe("第 4 题超出字数上限");
        expect(question("wish").contains(document.activeElement)).toBe(true);
        await write("wish", "字".repeat(100));
        expect(status()).toBe("已答 3 / 4");
        await click("下一步");
        expect(state()).toBe("preview");
    });

    it("交给 submit 的是发送一步显示的那份原文：shared/compose.ts 组出的，没答的题不在里面，勾上环境时带着环境", async () => {
        const {submitted} = await render();
        await choose("genre", "长篇");
        await choose("overall", "4");
        await write("wish", "  希望大纲能和正文对照着看。\n");
        await click("下一步");
        const raw = document.querySelector("[data-feedback-raw]")!;
        expect(raw.textContent).not.toContain("environment");
        const toggle = document.querySelector<HTMLInputElement>("[data-feedback-env-toggle] input")!;
        toggle.click();
        await flushPromises();
        expect(raw.textContent).toContain("environment");

        await click("提交");
        const expected = composeResponse({survey: SAMPLE_SURVEY, answers: {genre: "long", overall: 4, wish: "  希望大纲能和正文对照着看。\n"}, environment: SAMPLE_ENVIRONMENT});
        expect(submitted).toEqual([expected]);
        // 显示的原文是同一份排成多行：代码块的标题行写着去向，环境那几行带“新增”的 `+` 标记（原文里没有 `+`）。
        expect(raw.textContent?.replace(/[\s+]/gu, "")).toBe(`POST/feedback/v1/responses${JSON.stringify(JSON.parse(expected), null, 2).replace(/\s/gu, "")}`);
    });

    it("提交中：上一步停用、提交显示加载态、关不掉；settle 之后换成结果，焦点到完成", async () => {
        let settle: (outcome: SubmitOutcome) => void = () => undefined;
        const {closes} = await render(() => new Promise((resolve) => {
            settle = resolve;
        }));
        await answerRequired();
        await click("提交");
        expect(state()).toBe("submitting");
        expect(button("上一步")!.disabled).toBe(true);
        expect(button("提交")!.getAttribute("aria-busy")).toBe("true");
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(closes).toEqual([]);
        expect(state()).toBe("submitting");

        settle("submitted");
        await flushPromises();
        expect(state()).toBe("done");
        expect(document.activeElement).toBe(button("完成"));
    });

    it("submit reject 时（宿主约定不 reject）按提交失败处理，不卡在提交中；错误交给宿主", async () => {
        const thrown = new Error("boom");
        const {submitErrors} = await render(() => Promise.reject(thrown));
        await answerRequired();
        await click("提交");
        expect(state()).toBe("failed");
        expect(submitErrors).toEqual([thrown]);
        expect(document.activeElement).toBe(button("重新作答"));
    });

    it("点窗口外面不关（窗口不挡页面），写没写文字都一样", async () => {
        const {closes} = await render();
        expect(document.querySelector("[data-dialog-overlay]")).toBeNull();
        document.body.dispatchEvent(new PointerEvent("pointerdown", {button: 0, bubbles: true}));
        document.body.dispatchEvent(new PointerEvent("pointerup", {button: 0, bubbles: true}));
        await flushPromises();
        expect(closes).toEqual([]);
        expect(state()).toBe("answer");
        expect(document.querySelector("[role='alertdialog']")).toBeNull();
    });

    it.each([
        ["submitted", "done", "已提交，谢谢"],
        ["pending", "pending", "已保存，稍后自动发送"],
        ["ended", "ended", "这份问卷已经结束"],
        ["full", "full", "这份问卷已经收满"],
    ] as const)("结果 %s：写“%s”的状态与一句结果，只有完成；完成关掉对话框", async (outcome, attribute, sentence) => {
        const {closes} = await render(outcome);
        await answerRequired();
        await click("提交");
        expect(state()).toBe(attribute);
        expect(panel()!.querySelector("[data-feedback-result] h2")?.textContent).toBe(sentence);
        // 结果自己播报：在一个 status 播报区里；焦点到的“完成”只念自己的名字，不引用这一句。
        const announced = panel()!.querySelector<HTMLElement>("[role='status']");
        expect(announced?.textContent).toContain(sentence);
        expect(button("完成")!.getAttribute("aria-describedby")).toBeNull();
        expect(panel()!.textContent).toContain(SAMPLE_SURVEY.title);
        expect(button("关闭")).toBeUndefined();
        await click("完成");
        expect(closes).toEqual([false]);
    });

    it("提交失败：关闭与重新作答；重新作答回到作答一步，答案都在", async () => {
        await render("failed");
        await answerRequired();
        await click("提交");
        expect(state()).toBe("failed");
        expect(panel()!.querySelector("[data-feedback-result] h2")?.textContent).toBe("提交失败");
        // 失败要用户接着做，按 alert 播报。
        expect(panel()!.querySelector("[role='alert']")?.textContent).toContain("提交失败");
        expect(button("关闭")).toBeDefined();
        expect(document.activeElement).toBe(button("重新作答"));
        await click("重新作答");
        expect(state()).toBe("answer");
        expect(status()).toBe("已答 2 / 4");
    });

    it("照真实的过渡换步：进了发送一步焦点在这一步的开头，有了结果焦点在完成", async () => {
        await render("submitted", {transitions: true});
        await choose("genre", "长篇");
        await choose("overall", "4");
        await click("下一步");
        await expect.poll(() => document.activeElement?.getAttribute("data-step")).toBe("preview");
        await click("提交");
        await expect.poll(() => document.activeElement).toBe(button("完成"));
        expect(state()).toBe("done");
    });

    it("写过文字时关闭先确认：继续编辑回到原处，放弃才关；没写文字时直接关", async () => {
        const {closes} = await render();
        await write("wish", "写了一句");
        await click("关闭");
        const confirm = document.querySelector<HTMLElement>("[role='alertdialog']");
        expect(confirm?.textContent).toContain("放弃没保存的修改？");
        await click("继续编辑");
        expect(closes).toEqual([]);
        expect(state()).toBe("answer");

        await click("关闭");
        await click("放弃");
        expect(closes).toEqual([false]);
    });

    it("提交失败时写过文字：Esc 与关闭都先确认，放弃才关", async () => {
        const {closes} = await render("failed");
        await choose("genre", "长篇");
        await choose("overall", "4");
        await write("wish", "写了一句");
        await click("下一步");
        await click("提交");
        expect(state()).toBe("failed");

        await press("Escape");
        expect(document.querySelector("[role='alertdialog']")?.textContent).toContain("放弃没保存的修改？");
        await click("继续编辑");
        expect(closes).toEqual([]);
        expect(state()).toBe("failed");

        await click("关闭");
        expect(document.querySelector("[role='alertdialog']")?.textContent).toContain("放弃没保存的修改？");
        await click("放弃");
        expect(closes).toEqual([false]);
    });

    it("只写了空白、或只选了选项时直接关；再打开从空白的作答一步开始", async () => {
        const {wrapper, closes} = await render();
        await choose("genre", "长篇");
        await write("wish", "   ");
        await click("关闭");
        expect(document.querySelector("[role='alertdialog']")).toBeNull();
        expect(closes).toEqual([false]);

        await wrapper.setProps({open: true});
        await flushPromises();
        expect(state()).toBe("answer");
        expect(status()).toBe("已答 0 / 4");
    });
});
