/**
 * 新建、改名时查有没有同一种类的同名条目（docs/specs/canon/author-ui.md 输出 4、38）。同名不拦：两个人可以同名；但要让作者先看见，
 * 免得误建一份、之后在正文与关系里认错。打字停一下再查；作者在结果回来之前就确认时，`confirm` 先查完，头一次查到时返回 false。
 */

import {onScopeDispose, shallowRef, watch} from "vue";
import type {ShallowRef} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon";

import type {CanonClient} from "../shared/contracts";

/** 打字停这么久再查。 */
const SAME_NAME_DEBOUNCE_MS = 200;

export interface SameNameOptions {
    readonly call: CanonClient["call"];
    readonly position: () => ReadPosition;
    /** 在填的名字；不在填（窗口关着、改的不是名字）时为 null。 */
    readonly name: () => string | null;
    readonly kind: () => string;
    /** 改名时的条目自己：它不算同名。 */
    readonly self?: string;
}

export interface SameName {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
}

export function useSameName(options: SameNameOptions): {readonly found: Readonly<ShallowRef<SameName | null>>; confirm(): Promise<boolean>} {
    const found = shallowRef<SameName | null>(null);
    let run = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** 这个名字与种类查过了没有：查过又没有同名的，确认时不再等一次。 */
    let checked = "";
    const given = (): {name: string; kind: string; key: string} | null => {
        const name = options.name()?.trim() ?? "";
        const kind = options.kind().trim();
        return name === "" ? null : {name, kind, key: JSON.stringify([name, kind])};
    };
    const look = async (): Promise<void> => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        const mine = ++run;
        const now = given();
        if (now === null) return;
        // 全等的排在最前（project.md 的 `findEntries`），头一页够用。
        const result = await options.call("findEntries", {query: now.name, ...(now.kind === "" ? {} : {kinds: [now.kind]}), position: options.position(), limit: 20});
        if (mine !== run) return;
        checked = now.key;
        const same = result.ok ? result.value.items.find((item) => item.name.trim() === now.name && item.id !== options.self) : undefined;
        found.value = same === undefined ? null : {id: same.id, name: same.name, kind: same.kind};
    };
    watch(() => given()?.key ?? "", (key) => {
        if (timer !== undefined) clearTimeout(timer);
        run += 1;
        found.value = null;
        checked = "";
        if (key !== "") timer = setTimeout(() => void look(), SAME_NAME_DEBOUNCE_MS);
    }, {immediate: true});
    onScopeDispose(() => {
        if (timer !== undefined) clearTimeout(timer);
        run += 1;
    });
    return {
        found,
        confirm: async () => {
            if (found.value !== null || given()?.key === checked) return true;
            const key = given()?.key;
            await look();
            // 等的时候名字又改了：这一次确认不算数。
            return found.value === null && checked === key && given()?.key === key;
        },
    };
}
