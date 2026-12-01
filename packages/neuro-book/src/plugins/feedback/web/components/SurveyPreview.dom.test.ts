/**
 * SurveyPreview（同名 .md；docs/specs/feedback/surveys.md 输出 8）：对照板逐题写答案、没答写“没答”；“附上应用版本与环境”勾上之后
 * 五项展开、成为对照板的行，收起时那一块 `inert`；原文按交来的那份排成多行。受控的勾选由测试扮演对话框写回，原文由测试按勾选组出。
 *
 * 展开与收起的高度过渡是几何，happy-dom 不排版：这里看 `data-open` 与 `inert`，过渡由 Lab 与 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {rawBodyOf} from "../answers";
import type {Draft} from "../answers";
import {SAMPLE_DRAFT, SAMPLE_ENVIRONMENT, SAMPLE_SURVEY} from "../lab/samples";
import {feedbackCatalogs} from "../text";
import SurveyPreview from "./SurveyPreview.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function render(draft: Draft = SAMPLE_DRAFT) {
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
    const wrapper = mount(SurveyPreview, {
        global: {provide: provideText(port)},
        props: {
            survey: SAMPLE_SURVEY,
            draft,
            environment: SAMPLE_ENVIRONMENT,
            rawBody: rawBodyOf(SAMPLE_SURVEY, draft, null),
            withEnvironment: false,
            // 扮演对话框：勾选写回去，原文跟着重组。
            "onUpdate:withEnvironment": (value: boolean) => {
                void wrapper.setProps({withEnvironment: value, rawBody: rawBodyOf(SAMPLE_SURVEY, draft, value ? SAMPLE_ENVIRONMENT : null)});
            },
        },
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper};
}

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-feedback-summary-row]")];
const env = (): HTMLElement => document.querySelector<HTMLElement>("[data-feedback-env]")!;
const reveal = (): HTMLElement => env().querySelector<HTMLElement>(".survey-preview__env-reveal")!;
const raw = (): string => document.querySelector("[data-feedback-raw]")?.textContent ?? "";

async function toggle(): Promise<void> {
    document.querySelector<HTMLInputElement>("[data-feedback-env-toggle] input")!.click();
    await flushPromises();
}

describe("SurveyPreview", () => {
    it("对照板逐题写题目与答案：单选、多选写选项的文字，评分写几分，没答的写“没答”", async () => {
        await render({genre: "short", overall: 2});
        const answers = rows().map((row) => `${row.dataset.feedbackSummaryRow}=${row.querySelector("dd")?.textContent?.trim()}`);
        expect(answers).toEqual(["genre=短篇", "features=没答", "overall=2 / 5", "wish=没答"]);

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        await render();
        expect(rows().find((row) => row.dataset.feedbackSummaryRow === "features")?.querySelector("dd")?.textContent?.trim()).toBe("大纲、Agent 对话");
    });

    it("环境：不勾时收起、整块 inert、原文没有 environment；勾上后展开五项、成为对照板的行、原文带上；去掉勾回到原样", async () => {
        await render();
        expect(env().hasAttribute("data-open")).toBe(false);
        expect(reveal().hasAttribute("inert")).toBe(true);
        expect(rows()).toHaveLength(4);
        expect(raw()).not.toContain("environment");

        await toggle();
        expect(env().hasAttribute("data-open")).toBe(true);
        expect(reveal().hasAttribute("inert")).toBe(false);
        expect(rows().map((row) => row.dataset.feedbackSummaryRow)).toEqual(["genre", "features", "overall", "wish", "appVersion", "channel", "form", "os", "locale"]);
        expect(reveal().textContent).toContain("0.18.0");
        expect(reveal().textContent).toContain("早期验证版");
        expect(reveal().textContent).toContain("桌面版");
        expect(raw()).toContain("environment");
        expect(raw()).toContain("appVersion");

        await toggle();
        expect(env().hasAttribute("data-open")).toBe(false);
        expect(reveal().hasAttribute("inert")).toBe(true);
        expect(rows()).toHaveLength(4);
        expect(raw()).not.toContain("environment");
    });

    it("停用时勾选框不可点（提交中）", async () => {
        const {wrapper} = await render();
        await wrapper.setProps({disabled: true});
        expect(document.querySelector<HTMLInputElement>("[data-feedback-env-toggle] input")!.disabled).toBe(true);
    });
});
