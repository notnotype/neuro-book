/**
 * 页边薄纸（`workbench.margin-sheets`，`shared/margin-sheets.ts`）：汇集贡献，按 id 交出能直接挂的组件。
 *
 * - 句柄在 `published` 时记下、`revoke` 时去掉；贡献方入口停止时那张纸随即没有了，正开着的也卸下。
 * - 第一次挂上时才加载。加载失败或渲染出错只让这张纸不显示并记诊断，此后按没有这张纸算（顶栏的动作随之不画），重新交付时再试。
 *
 * 用渲染函数而不是单文件组件：窗口的合同测试在 bun test 中导入真实的工作台插件，bun 不能加载 `.vue`。
 */

import {defineComponent, h, markRaw, onErrorCaptured, onUnmounted, shallowRef} from "vue";
import type {Component} from "vue";

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {MarginSheetDeclaration} from "../shared/margin-sheets";
import type {WorkbenchMarginSheetImplementation} from "./contracts";

export interface MarginSheetSource {
    /** 这张纸的组件（发 `close`）；没有登记、已撤回或出过错时为 null。同一次交付始终是同一个组件；读它是响应式的。 */
    component(id: string): Component | null;
}

type MarginSheetHandle = ContributionHandle<MarginSheetDeclaration, WorkbenchMarginSheetImplementation>;

export class MarginSheets implements MarginSheetSource {
    readonly #sheets = shallowRef<ReadonlyMap<string, {readonly handle: MarginSheetHandle; readonly component: Component}>>(new Map());
    readonly #report: (message: string) => void;

    constructor(signal: AbortSignal, report: (message: string) => void) {
        this.#report = report;
        signal.addEventListener("abort", () => (this.#sheets.value = new Map()), {once: true});
    }

    component(id: string): Component | null {
        return this.#sheets.value.get(id)?.component ?? null;
    }

    receiver(): ContributionReceiver<MarginSheetDeclaration, WorkbenchMarginSheetImplementation> {
        return {
            published: (handle) => {
                this.#sheets.value = new Map(this.#sheets.value).set(handle.id, {handle, component: markRaw(this.#frame(handle))});
            },
            revoke: (handle) => this.#drop(handle),
        };
    }

    #drop(handle: MarginSheetHandle): void {
        if (this.#sheets.value.get(handle.id)?.handle !== handle) return;
        const next = new Map(this.#sheets.value);
        next.delete(handle.id);
        this.#sheets.value = next;
    }

    #frame(handle: MarginSheetHandle): Component {
        const fail = (what: string, error: unknown): void => {
            this.#report(`页边薄纸 ${handle.id} ${what}：${error instanceof Error ? error.message : String(error)}`);
            this.#drop(handle);
        };
        return defineComponent({
            name: "WorkbenchMarginSheet",
            emits: ["close"],
            setup(_props, {emit}) {
                const loaded = shallowRef<Component | null>(null);
                let mounted = true;
                onUnmounted(() => {
                    mounted = false;
                });
                // 每次加载都经 implementation() 取实现：撤回后内核拒绝，不再用旧实现。
                void (async () => handle.implementation().load())().then(
                    (component) => {
                        if (mounted) loaded.value = markRaw(component);
                    },
                    (error: unknown) => {
                        if (mounted) fail("加载失败", error);
                    },
                );
                onErrorCaptured((error) => {
                    fail("出错，已卸下", error);
                    return false;
                });
                return () => (loaded.value === null ? null : h(loaded.value, {onClose: () => emit("close")}));
            },
        });
    }
}
