/**
 * 贡献点 `projects.checks` 的接收者（docs/specs/runtime/projects.md 输出 28）：收下别的插件与本插件自己的检查，按贡献 id 排好交给
 * 工具跑。只收已发布的；贡献撤回（插件停用、激活失败）即从这里消失，正在跑的那一次检查不受影响（它拿到的是自己的实现引用）。
 */

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {CheckDeclaration, CheckImplementation} from "nbook/plugins/projects/shared/check";

import type {CheckEntry} from "./run";

type Handle = ContributionHandle<CheckDeclaration, CheckImplementation>;

export class CheckRegistry {
    readonly #published = new Map<Handle, CheckEntry>();

    readonly receiver: ContributionReceiver<CheckDeclaration, CheckImplementation, undefined> = {
        published: (handle) => {
            this.#published.set(handle, {id: handle.id, title: handle.declaration.title, implementation: handle.implementation()});
        },
        revoke: (handle) => {
            this.#published.delete(handle);
        },
    };

    /** 当前全部已发布的检查，按 id 排序（输出顺序不随插件登记顺序变）。 */
    entries(): CheckEntry[] {
        return [...this.#published.values()].sort((a, b) => a.id.localeCompare(b.id));
    }
}
