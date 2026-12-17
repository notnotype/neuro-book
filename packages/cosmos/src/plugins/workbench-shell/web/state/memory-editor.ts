/**
 * `memory/` 在线编辑的草稿。首页侧栏和精读弹层里的研究栏共用一份，放在组件外面：
 * 关面板、收起研究栏、切页签和换文件都不丢没保存的字。
 *
 * 保存只覆盖“读到时的那个版本”。别处改过就保留草稿、记下冲突，由用户决定覆盖还是放弃。
 */

import {computed, ref, shallowRef} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {serializeMemoryChange} from "../data/memory";
import type {MemoryPort} from "../data/memory";

export const MEMORY_FILES = ["PROFILE.md", "vocab.md", "notes.md"] as const;
export type MemoryFileName = (typeof MEMORY_FILES)[number];

export interface MemoryDraft {
    readonly text: string;
    /** 磁盘上最近一次读到或写进去的内容。 */
    readonly base: string;
    /** `base` 的哈希；文件还不存在时为 undefined。 */
    readonly hash: string | undefined;
    /** `failed`：没读到过，不能保存（不知道会盖掉什么）。 */
    readonly status: "loading" | "ready" | "failed";
    readonly saving: boolean;
    readonly conflict: boolean;
}

export interface MemoryEditor {
    readonly file: Ref<MemoryFileName>;
    readonly drafts: ShallowRef<Readonly<Record<MemoryFileName, MemoryDraft>>>;
    /** 任一文件有没保存的改动。 */
    readonly dirty: ComputedRef<boolean>;
    /** 读当前文件；有没保存的改动时保留草稿。读失败抛错。 */
    open(): Promise<void>;
    edit(value: string): void;
    /** 丢掉当前文件的改动，换成磁盘上的内容。读失败抛错，草稿保留。 */
    discard(): Promise<void>;
    /** 保存当前文件。写失败抛错；`skipped` 表示此刻没有可保存的东西。 */
    save(): Promise<"saved" | "conflict" | "skipped">;
}

const EMPTY: MemoryDraft = {text: "", base: "", hash: undefined, status: "loading", saving: false, conflict: false};

export function createMemoryEditor(memory: MemoryPort): MemoryEditor {
    const file = ref<MemoryFileName>("notes.md");
    const drafts = shallowRef<Readonly<Record<MemoryFileName, MemoryDraft>>>({"PROFILE.md": EMPTY, "vocab.md": EMPTY, "notes.md": EMPTY});
    const latestRead = new Map<MemoryFileName, number>();

    function patch(name: MemoryFileName, change: Partial<MemoryDraft>): void {
        drafts.value = {...drafts.value, [name]: {...drafts.value[name], ...change}};
    }

    async function read(name: MemoryFileName, keepEdits: boolean): Promise<void> {
        const readId = (latestRead.get(name) ?? 0) + 1;
        latestRead.set(name, readId);
        try {
            const current = await memory.read(name);
            if (latestRead.get(name) !== readId) return;
            const draft = drafts.value[name];
            if (keepEdits && draft.status === "ready" && draft.text !== draft.base) return;
            const content = current?.content ?? "";
            patch(name, {text: content, base: content, hash: current?.hash, status: "ready", conflict: false});
        } catch (error) {
            if (latestRead.get(name) === readId && drafts.value[name].status !== "ready") patch(name, {status: "failed"});
            throw error;
        }
    }

    return {
        file,
        drafts,
        dirty: computed(() => MEMORY_FILES.some((name) => drafts.value[name].text !== drafts.value[name].base)),
        open: () => read(file.value, true),
        edit(value) {
            patch(file.value, {text: value});
        },
        discard: () => read(file.value, false),
        async save() {
            const name = file.value;
            const {text, base, hash, status, saving, conflict} = drafts.value[name];
            if (status !== "ready" || saving || (text === base && !conflict)) return "skipped";
            patch(name, {saving: true});
            try {
                return await serializeMemoryChange(memory, async () => {
                    // 读的时候文件还不存在：合同没有“只在不存在时写”，写之前再看一眼，别盖掉刚建出来的内容。
                    const appeared = hash === undefined ? await memory.read(name) : null;
                    const outcome = appeared === null ? await memory.write(name, text, hash) : ({status: "conflict"} as const);
                    if (outcome.status === "conflict") {
                        const latest = appeared ?? (await memory.read(name));
                        // 记下磁盘上的新版本：再点一次保存就是明确覆盖它。
                        patch(name, {base: latest?.content ?? "", hash: latest?.hash, conflict: true});
                        return "conflict" as const;
                    }
                    patch(name, {base: text, hash: outcome.hash, conflict: false});
                    return "saved" as const;
                });
            } finally {
                patch(name, {saving: false});
            }
        },
    };
}
