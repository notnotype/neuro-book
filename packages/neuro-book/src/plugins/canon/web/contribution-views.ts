/**
 * 浏览器入口交来的界面的注册表（现在只有附加分页 `canon.entry-tabs`，docs/specs/canon/author-ui.md 输出 36）：按贡献 id 查，第一次
 * 查到一个句柄时加载它的组件，同一次交付只加载一次；换了句柄（贡献方重新激活）才重新加载；贡献方停了以后句柄撤回、查不到。
 */

import {shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";
import type {Text} from "@notnotype/nb-ui/text";

export interface ContributionViewImplementation {
    /** 只取得组件定义；宿主创建实例（附加分页的组件收到 `{context: EntryTabContext}`）。 */
    load(): Promise<Component>;
}

type Handle<D> = ContributionHandle<D, ContributionViewImplementation>;

/** 一个贡献的界面此刻的情况。 */
export type ContributionViewSlot =
    | {readonly status: "none"}
    | {readonly status: "loading"; readonly title: Text}
    | {readonly status: "ready"; readonly title: Text; readonly component: Component}
    | {readonly status: "failed"; readonly title: Text; readonly reason: string};

/** 一个贡献点交来的界面；`D` 是经约定键补全过的声明（`title` 总在）。 */
export class ContributionViews<D extends {readonly title?: Text}> {
    readonly #published = shallowRef<ReadonlyMap<string, Handle<D>>>(new Map());
    readonly #loads = new WeakMap<Handle<D>, ShallowRef<ContributionViewSlot>>();

    /** 交来的全部（贡献 id 与补全过的声明）；响应式。 */
    entries(): readonly {readonly id: string; readonly declaration: D}[] {
        return [...this.#published.value.values()].map((handle) => ({id: handle.id, declaration: handle.declaration}));
    }

    receiver(): ContributionReceiver<D, ContributionViewImplementation> {
        return {
            published: (handle) => {
                this.#published.value = new Map(this.#published.value).set(handle.id, handle);
            },
            revoke: (handle) => {
                if (this.#published.value.get(handle.id) !== handle) return;
                const next = new Map(this.#published.value);
                next.delete(handle.id);
                this.#published.value = next;
            },
        };
    }

    /** 这个贡献 id 的界面；响应式，在 computed 与渲染里读。第一次读到一个句柄时开始加载它的组件。 */
    view(id: string): ContributionViewSlot {
        const handle = this.#published.value.get(id);
        if (handle === undefined) return {status: "none"};
        let slot = this.#loads.get(handle);
        if (slot === undefined) {
            // 声明经约定键补全过，`title` 总在。
            const title = handle.declaration.title!;
            const loading = shallowRef<ContributionViewSlot>({status: "loading", title});
            slot = loading;
            this.#loads.set(handle, loading);
            void handle.implementation().load().then(
                (component) => {
                    loading.value = {status: "ready", title, component};
                },
                (error: unknown) => {
                    loading.value = {status: "failed", title, reason: error instanceof Error ? error.message : String(error)};
                },
            );
        }
        return slot.value;
    }
}
