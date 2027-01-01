/**
 * SceneActionStrip（同名 .md）与 `editorSceneTier` 行为测试：
 * - 关着 / 停着 / 浮着三态的按下态、图标与读屏名；
 * - 待挑稿子安静微点在关闭态显示、打开态隐藏，且不改变按钮宽度；
 * - 计数徽标 0 ↔ N 与 99+；
 * - 460px / 340px 逐级让位与 24px 滞回。
 */

import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import {editorSceneTier, estimateSceneActionsWidth} from "./scene-actions";
import type {SceneActionItem} from "./scene-actions";
import SceneActionStrip from "./SceneActionStrip.vue";

const cheat = (patch: Partial<SceneActionItem> = {}): SceneActionItem => ({
    id: "cheat",
    title: "本章剧情",
    icon: "i-lucide-panel-right",
    pressed: false,
    floating: false,
    badge: null,
    dot: false,
    disabledReason: null,
    ...patch,
});

describe("SceneActionStrip", () => {
    it("关着、停着、浮着三态：按下态、浮窗图标与点击事件均正确", async () => {
        const wrapper = mount(SceneActionStrip, {props: {actions: [cheat()], divider: true}});
        expect(wrapper.find(".scene-action-strip__sep").exists()).toBe(true);
        const btn = wrapper.get('[data-scene-action="cheat"]');
        expect(btn.attributes("aria-pressed")).toBe("false");
        expect(btn.attributes("data-scene-action-form")).toBe("closed");
        expect(btn.find(".i-lucide-panel-right").exists()).toBe(true);
        await btn.trigger("click");
        expect(wrapper.emitted("run")).toEqual([["cheat"]]);

        await wrapper.setProps({actions: [cheat({pressed: true, floating: false, ariaLabel: "本章剧情，已打开"})]});
        expect(btn.attributes("aria-pressed")).toBe("true");
        expect(btn.attributes("data-scene-action-form")).toBe("dock");
        expect(btn.attributes("aria-label")).toBe("本章剧情，已打开");
        expect(btn.find(".i-lucide-panel-right").exists()).toBe(true);

        await wrapper.setProps({actions: [cheat({pressed: true, floating: true, ariaLabel: "本章剧情，浮窗已打开"})]});
        expect(btn.attributes("aria-pressed")).toBe("true");
        expect(btn.attributes("data-scene-action-form")).toBe("float");
        expect(btn.attributes("aria-label")).toBe("本章剧情，浮窗已打开");
        expect(btn.find(".i-lucide-picture-in-picture-2").exists()).toBe(true);
        wrapper.unmount();
    });

    it("安静微点在关闭且有待挑稿子时显示，面板打开后隐藏；纯图标态保留微点、隐去文字", async () => {
        const wrapper = mount(SceneActionStrip, {props: {actions: [cheat({dot: true, ariaLabel: "本章剧情，有新稿子待挑"})]}});
        expect(wrapper.find("[data-scene-action-dot]").exists()).toBe(true);
        expect(wrapper.get('[data-scene-action="cheat"]').attributes("aria-label")).toBe("本章剧情，有新稿子待挑");

        await wrapper.setProps({compact: true});
        expect(wrapper.find(".scene-action-strip__label").exists()).toBe(false);
        expect(wrapper.find("[data-scene-action-dot]").exists()).toBe(true);

        await wrapper.setProps({actions: [cheat({pressed: true, dot: true})]});
        expect(wrapper.find("[data-scene-action-dot]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("计数槽在 0 与正数之间保留占位，超 99 写 99+；不可用时禁用并写原因", async () => {
        const pending: SceneActionItem = {
            id: "pending",
            title: "待处理",
            icon: "i-lucide-circle-alert",
            pressed: false,
            badge: 2,
            hasBadge: true,
            dot: false,
            disabledReason: null,
        };
        const wrapper = mount(SceneActionStrip, {props: {actions: [pending]}});
        expect(wrapper.get("[data-scene-action-badge]").text()).toBe("2");

        await wrapper.setProps({actions: [{...pending, badge: 120}]});
        expect(wrapper.get("[data-scene-action-badge]").text()).toBe("99+");

        await wrapper.setProps({actions: [{...pending, badge: null}]});
        expect(wrapper.find("[data-scene-action-badge]").exists()).toBe(false);
        expect(wrapper.find(".scene-action-strip__badge--zero").exists()).toBe(true);

        await wrapper.setProps({actions: [{...pending, pressed: null, badge: null, hasBadge: false, disabledReason: "先打开一章正文"}]});
        const btn = wrapper.get('[data-scene-action="pending"]');
        expect(btn.attributes("disabled")).toBeDefined();
        expect(btn.attributes("aria-pressed")).toBeUndefined();
        expect(btn.attributes("aria-label")).toBe("待处理，先打开一章正文");
        expect(btn.attributes("title")).toBe("待处理，先打开一章正文");
        wrapper.unmount();
    });
});

describe("editorSceneTier", () => {
    it("按 460 / 340 分三档，往回放宽保留 24px 滞回", () => {
        expect([null, 600, 460, 459, 340, 339, 260].map((w) => editorSceneTier(w))).toEqual([0, 0, 0, 1, 1, 2, 2]);
        // 从档位 1 放宽：不到 484 保持档位 1，到 484 回档位 0；缩到 339 进档位 2
        expect(editorSceneTier(470, 1)).toBe(1);
        expect(editorSceneTier(484, 1)).toBe(0);
        expect(editorSceneTier(339, 1)).toBe(2);
        // 从档位 2 放宽：不到 364 保持档位 2，到 364 回档位 1，直接拉宽到 484 回档位 0
        expect(editorSceneTier(360, 2)).toBe(2);
        expect(editorSceneTier(364, 2)).toBe(1);
        expect(editorSceneTier(484, 2)).toBe(0);
    });

    it("宽度估算在紧凑态下明显小于完整态，带计数按钮预算对齐 100px / 54px", () => {
        const full = estimateSceneActionsWidth([cheat()], false, true);
        const compact = estimateSceneActionsWidth([cheat()], true, true);
        expect(full).toBeGreaterThanOrEqual(80);
        expect(compact).toBeLessThan(full);

        const pending = cheat({id: "pending", title: "待处理", hasBadge: true, badge: 2});
        expect(estimateSceneActionsWidth([pending], false, false)).toBe(100);
        expect(estimateSceneActionsWidth([pending], true, false)).toBe(54);
    });
});
