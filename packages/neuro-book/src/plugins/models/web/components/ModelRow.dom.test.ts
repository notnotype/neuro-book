/**
 * ModelRow（同名 .md）：单行 Switch 开关、能力图标、上下文窗口、单价、缺上下文窗口入口、未在最新名单标、
 * 停用角色占用行内确认、鉴权失败详情里的“去换密钥”。
 */

import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {generatedRows, SAMPLE_PROVIDERS} from "nbook/plugins/models/web/lab/sample";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import type {CheckState} from "../models-store";
import {modelsCatalogs} from "../text";
import ModelRow from "./ModelRow.vue";
import modelRowSource from "./ModelRow.vue?raw";
import ProviderDetail from "./ProviderDetail.vue";
import providerDetailSource from "./ProviderDetail.vue?raw";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const row = (patch: Partial<ModelRowData> = {}): ModelRowData => ({id: "qwen3:8b", name: "qwen3:8b", group: null, enabled: false, origin: "source", kind: "unknown", contextWindow: null, maxOutput: null, vision: false, reasoning: false, efforts: [], thinking: {kind: "none"}, compaction: null, price: null, headers: {}, status: "incomplete", usable: false, unlisted: false, overridden: [], source: null, ...patch}) as ModelRowData;

function render(model: ModelRowData, extra: Record<string, unknown> = {}) {
    const wrapper = mount(ModelRow, {global, props: {model, ...extra}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("缺上下文窗口", () => {
    it("是按钮：可访问名称带模型名，点了发 edit；Switch 仍停用", async () => {
        const wrapper = render(row());
        const button = wrapper.get("[data-model-fill-window]");
        expect(button.element.tagName).toBe("BUTTON");
        expect(button.text()).toBe("缺上下文窗口");
        expect(button.attributes("aria-label")).toBe("缺上下文窗口：qwen3:8b");
        await button.trigger("click");
        expect(wrapper.emitted("edit")).toHaveLength(1);
        expect(wrapper.get("[data-model-switch]").attributes("disabled")).toBeDefined();
    });

    it("只读时按钮停用、点不出 edit；有窗口的行没有这个按钮", async () => {
        const readonly = render(row(), {disabled: true});
        expect(readonly.get("[data-model-fill-window]").attributes("disabled")).toBeDefined();
        await readonly.get("[data-model-fill-window]").trigger("click");
        expect(readonly.emitted("edit")).toBeUndefined();
        const complete = render(row({contextWindow: 8192, status: "ok", usable: true}));
        expect(complete.find("[data-model-fill-window]").exists()).toBe(false);
    });
});

describe("单行信息与交互", () => {
    it("展示看图/推理能力图标、窗口、单价与“未在最新名单”", () => {
        const wrapper = render(row({
            id: "deepseek-v4-flash",
            name: "DeepSeek V4 Flash",
            enabled: true,
            contextWindow: 1_000_000,
            price: [0.3, 1.2, 0, 0],
            vision: true,
            reasoning: true,
            efforts: ["low", "high"],
            status: "ok",
            usable: true,
            unlisted: true,
        }));
        expect(wrapper.find(".i-lucide-eye").exists()).toBe(true);
        expect(wrapper.find(".i-lucide-brain").exists()).toBe(true);
        expect(wrapper.get("[data-model-window]").text()).toBe("1M");
        expect(wrapper.get("[data-model-price]").text()).toBe("$0.3 / $1.2");
        expect(wrapper.get("[data-model-unlisted]").text()).toBe("未在最新名单");
        // 名字后保留 id（传 displayId 时展示去重复前缀的短 id；与显示名完全相同时不重复写两遍）。
        expect(wrapper.get("[data-model-id]").text()).toBe("deepseek-v4-flash");
        const stripped = render(row({id: "anthropic/claude-opus-5-fast", name: "Claude Opus 5", contextWindow: 1_000_000, status: "ok", usable: true}), {displayId: "claude-opus-5-fast"});
        expect(stripped.get("[data-model-id]").text()).toBe("claude-opus-5-fast");
        const sameName = render(row({id: "o4-mini", name: "o4-mini", contextWindow: 200_000, status: "ok", usable: true}));
        expect(sameName.find("[data-model-id]").exists()).toBe(false);
    });

    it("没有单价或窗口时列中留空不排短横线，悬停提示仍保留“单价未知”", () => {
        const wrapper = render(row({
            id: "local-7b",
            name: "Local 7B",
            enabled: true,
            contextWindow: 32_768,
            price: null,
            status: "ok",
            usable: true,
        }));
        expect(wrapper.get("[data-model-price]").text()).toBe("");
        const noCtx = render(row({id: "beta-preview", name: "Beta Preview", contextWindow: null, price: null}));
        expect(noCtx.get("[data-model-window]").text()).toBe("");
        expect(noCtx.get("[data-model-price]").text()).toBe("");
    });

    it("停用被角色占用的模型先在行内确认，取消不发 toggle，确认才发 false", async () => {
        const wrapper = render(row({id: "claude-sonnet", name: "Claude Sonnet", enabled: true, contextWindow: 200_000, status: "ok", usable: true}), {roles: ["主力"]});
        await wrapper.get("[data-model-switch]").trigger("click");
        expect(wrapper.emitted("toggle")).toBeUndefined();
        const confirm = wrapper.get("[data-model-confirm]");
        expect(confirm.text()).toContain("主力");
        await confirm.findAll("button").find((button) => button.text().trim() === "取消")!.trigger("click");
        expect(wrapper.find("[data-model-confirm]").exists()).toBe(false);
        expect(wrapper.emitted("toggle")).toBeUndefined();

        await wrapper.get("[data-model-switch]").trigger("click");
        await wrapper.get("[data-model-confirm]").findAll("button").find((button) => button.text().trim() === "停用")!.trigger("click");
        expect(wrapper.emitted("toggle")).toEqual([[false]]);
    });

    it("鉴权测试失败弹窗里点“去换密钥”发 replace-key", async () => {
        const wrapper = render(
            row({id: "qwen-max", name: "Qwen Max", enabled: true, contextWindow: 128_000, status: "ok", usable: true}),
            {check: {status: "done", at: 0, result: {ok: false, kind: "auth", code: "401", raw: "401 invalid key"}}},
        );
        await wrapper.get("[data-check-failed]").trigger("click");
        await flushPromises();
        const goKey = [...document.body.querySelectorAll<HTMLButtonElement>("[data-check-detail] button")].find((button) => button.textContent?.trim() === "去换密钥");
        expect(goKey).toBeDefined();
        goKey!.click();
        await flushPromises();
        expect(wrapper.emitted("replace-key")).toHaveLength(1);
    });

    it("登录型订阅服务商：单价列与提示写“订阅包含”；鉴权测试失败写“登录已失效”并给“去重新登录”", async () => {
        const wrapper = render(
            row({id: "gpt-5.4", name: "GPT-5.4", enabled: true, contextWindow: 400_000, price: [2.5, 10, 0, 0], status: "ok", usable: true}),
            {
                includedInPlan: true,
                isLogin: true,
                check: {status: "done", at: 0, result: {ok: false, kind: "auth", code: "401", raw: "401 token expired"}},
            },
        );
        expect(wrapper.get("[data-model-price]").text()).toBe("订阅包含");
        expect(wrapper.get("[data-model-price]").text()).not.toContain("$");

        await wrapper.get("[data-check-failed]").trigger("click");
        await flushPromises();
        const detail = document.body.querySelector("[data-check-detail]")!;
        expect(detail.textContent).toContain("登录已失效");
        expect(detail.textContent).not.toContain("密钥无效");
        const relogin = [...detail.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "去重新登录");
        expect(relogin).toBeDefined();
        relogin!.click();
        await flushPromises();
        expect(wrapper.emitted("replace-key")).toHaveLength(1);
    });

    it("B-01/B-02/B-03：标签收进独立可让位容器、操作列宽 50px 不左溢、短 id 显隐由整表单个 ResizeObserver 驱动而非每行各挂一个", async () => {
        // B-01：多标签与名称分槽，名称区保底最小宽度、标签容器允许收缩不把名字挤成 0px。
        const tagged = render(
            row({id: "claude-opus-ultra-long", name: "Super Ultra Long Enterprise Claude Opus Reasoning Model", origin: "manual", enabled: true, contextWindow: 200_000, status: "ok", usable: true}),
            {roles: ["主力", "深度", "润色"], hideId: true},
        );
        expect(tagged.find(".model-row__tags").exists()).toBe(true);
        expect(tagged.findAll(".model-row__tags .model-row__tag")).toHaveLength(4);
        // B-03：ModelRow 接受表级测出的 hideId，不再自行建 ResizeObserver。
        expect(tagged.get("[data-model-id]").classes()).toContain("model-row__id--hidden");
        expect(tagged.get("[data-model-id]").attributes("aria-hidden")).toBe("true");

        // B-02：两个 24px 按钮加 2px 间距共 50px，ModelRow 与 ProviderDetail 的列轨不得窄于 50px。
        expect(modelRowSource).toContain("50px 32px");
        expect(modelRowSource).not.toContain("46px 32px");
        expect(providerDetailSource).not.toContain("46px 32px");

        // B-03：挂 20 行模型时，ModelRow 自己建 0 个 ResizeObserver，整张 ProviderDetail 表只建 1 个。
        const OriginalRO = globalThis.ResizeObserver;
        let created = 0;
        class CountingRO {
            constructor(_cb: ResizeObserverCallback) {
                created += 1;
            }
            observe(): void {}
            unobserve(): void {}
            disconnect(): void {}
        }
        globalThis.ResizeObserver = CountingRO as unknown as typeof ResizeObserver;
        try {
            const detail = mount(ProviderDetail, {
                global,
                props: {provider: SAMPLE_PROVIDERS[0]!, rows: generatedRows(20)},
                attachTo: document.body,
            });
            mounted.push(detail);
            await flushPromises();
            expect(detail.findAll("[data-model-row]")).toHaveLength(20);
            expect(created).toBe(1);
        } finally {
            globalThis.ResizeObserver = OriginalRO;
        }
    });

    it("M4/S1/S3/S5：告警文字允许省略号防半字裁切、长模型名不压碎标签、暗色次要列对比度不低于 AA、清理冗余样式", () => {
        const warnRow = render(row({id: "old-model", name: "Old Model", status: "missing", contextWindow: 128_000, enabled: true, usable: false}));
        const warn = warnRow.get(".model-row__warn");
        expect(warn.attributes("title")).toBe("服务商已不再提供");
        // M4 #2：告警文字允许按省略号收窄，不再 flex-shrink: 0 被外层一刀切半字。
        expect(modelRowSource).toMatch(/\.model-row__warn\s*\{[^}]*text-overflow:\s*ellipsis/u);
        // S3：单枚小标保持完整，标签容器不与长模型名抢收缩（由 max-width 守住名称最小宽度）。
        expect(modelRowSource).toMatch(/\.model-row__tags\s*\{[^}]*flex:\s*0\s+0\s+auto/u);
        expect(modelRowSource).toMatch(/\.model-row__tags\s*\{[^}]*max-width:/u);
        // S5：取消低于 AA 的 52% / 68% / 72% 透明稀释。
        expect(modelRowSource).not.toContain("52%, transparent");
        expect(modelRowSource).not.toContain("68%, transparent");
        expect(modelRowSource).not.toContain("72%, transparent");
        // S1：冗余的 .model-row__window--empty 已移除。
        expect(modelRowSource).not.toContain("model-row__window--empty");
    });

    it("S4：单模型检测状态从 running 变为 done（checks.size 不变）时，ProviderDetail 重新测量短 id 显隐", async () => {
        const detail = mount(ProviderDetail, {
            global,
            props: {
                provider: SAMPLE_PROVIDERS[0]!,
                rows: [row({id: "deepseek-pro", name: "DeepSeek Pro", enabled: true, contextWindow: 128_000, status: "ok", usable: true})],
                checks: new Map<string, CheckState>([["deepseek/deepseek-pro", {status: "done", at: 0, result: {ok: true}}]]),
            },
            attachTo: document.body,
        });
        mounted.push(detail);
        await flushPromises();

        const root = detail.element as HTMLElement;
        const ident = root.querySelector<HTMLElement>(".model-row__ident")!;
        const name = root.querySelector<HTMLElement>(".model-row__name")!;
        const idNode = root.querySelector<HTMLElement>("[data-model-id]")!;
        const statusEl = root.querySelector<HTMLElement>(".model-row__status")!;
        Object.defineProperty(ident, "clientWidth", {value: 200, configurable: true});
        Object.defineProperty(name, "scrollWidth", {value: 90, configurable: true});
        Object.defineProperty(idNode, "offsetWidth", {value: 70, configurable: true});
        let statusWidth = 60;
        Object.defineProperty(statusEl, "offsetWidth", {get: () => statusWidth, configurable: true});

        // done -> running（Map.size 始终为 1）：状态较宽（60px），总需 90+6+70+60+4=230 > 199，应触发重测并隐藏短 id。
        await detail.setProps({checks: new Map<string, CheckState>([["deepseek/deepseek-pro", {status: "running"}]])});
        await waitUntil("running 触发重测隐藏短 id", () => idNode.classList.contains("model-row__id--hidden"));

        // running -> done（Map.size 仍为 1）：状态变窄（20px），总需 190 <= 199，应再次触发重测并解除隐藏。
        statusWidth = 20;
        await detail.setProps({checks: new Map<string, CheckState>([["deepseek/deepseek-pro", {status: "done", at: 1, result: {ok: true}}]])});
        await waitUntil("done 触发重测恢复短 id", () => !idNode.classList.contains("model-row__id--hidden"));
    });

    it("硅基流动列表：非 Pro/ 模型排在 Pro/ 之前，且 Pro/ 模型显示仅扣充值余额轻提示", async () => {
        const sfProvider = {
            ...SAMPLE_PROVIDERS[0]!,
            id: "siliconflow",
            template: "siliconflow",
            name: "硅基流动",
            baseUrl: "https://api.siliconflow.cn/v1",
        };
        const detail = mount(ProviderDetail, {
            global,
            props: {
                provider: sfProvider,
                rows: [
                    row({id: "Pro/deepseek-ai/DeepSeek-V3", name: "Pro/deepseek-ai/DeepSeek-V3", enabled: true, contextWindow: 64_000, status: "ok", usable: true}),
                    row({id: "deepseek-ai/DeepSeek-V3", name: "deepseek-ai/DeepSeek-V3", enabled: true, contextWindow: 64_000, status: "ok", usable: true}),
                ],
            },
            attachTo: document.body,
        });
        mounted.push(detail);
        await flushPromises();

        const renderedRows = detail.findAll("[data-model-row]");
        expect(renderedRows.map((node) => node.attributes("data-model-row"))).toEqual([
            "deepseek-ai/DeepSeek-V3",
            "Pro/deepseek-ai/DeepSeek-V3",
        ]);
        expect(renderedRows[0]!.find("[data-model-billing-hint]").exists()).toBe(false);
        expect(renderedRows[1]!.get("[data-model-billing-hint]").text()).toBe("仅扣充值余额，不可用赠送代金券");
    });
});
