/**
 * Bot 面板头“记忆与文件”分区的宿主状态：接通当前 Bot 的真实人设文件与 `memory/` 目录（`provider.files(owner.id)`），
 * 列出文件并支持只读预览与直接用 NeuroBook 编辑器打开或定位目录；没有文件能力的归属插件不露出该分区。
 */

import {computed, effectScope, ref, shallowRef, watch} from "vue";
import type {ComputedRef, EffectScope, Ref} from "vue";

import {parseFileAddress, watchUnitOf} from "nbook/plugins/files/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";

import {contactKey} from "./contact-opener";
import {createMemoryLists} from "./memory-lists";
import type {OwnerProvider} from "./owner-providers";
import type {SessionHost} from "./session-host";
import type {AgentT} from "./work-text";

export interface BotFileEntry {
    readonly kind: "persona" | "memory-file";
    readonly id: string;
    readonly name: string;
    readonly address: string;
}

export type BotFilePreview =
    | {readonly kind: "idle"}
    | {readonly kind: "loading"}
    | {readonly kind: "ready"; readonly text: string}
    | {readonly kind: "failed"; readonly code: string};

export interface BotFilesView {
    readonly persona: BotFileEntry;
    readonly memoriesAddress: string;
    readonly memoriesState: {readonly kind: "loading"} | {readonly kind: "failed"; readonly message: string} | {readonly kind: "ready"; readonly files: readonly BotFileEntry[]};
    readonly selectedAddress: string;
    readonly preview: BotFilePreview;
    readonly reminders: readonly {readonly id: string; readonly text: string}[];
}

export interface BotFilesDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner">;
    readonly providerOf: (plugin: string) => OwnerProvider | null;
    readonly files: Pick<FilesService, "list" | "watch" | "read">;
    readonly t: AgentT;
    readonly openFile: (file: "persona" | "memory" | "memory-file", address: string) => void;
}

export interface BotFiles {
    readonly available: ComputedRef<boolean>;
    readonly shown: ComputedRef<boolean>;
    readonly attention: ComputedRef<boolean>;
    readonly view: ComputedRef<BotFilesView | null>;
    show(): void;
    hide(): void;
    select(address: string): void;
    openInEditor(kind: "persona" | "memory-file", address: string): void;
    revealFolder(): void;
    retry(): void;
    dispose(): void;
}

export function createBotFiles(deps: BotFilesDeps): BotFiles {
    const scope: EffectScope = effectScope(true);
    return scope.run(() => {
        const wanted = ref(false);
        const selected = ref<string | null>(null);
        const preview = shallowRef<BotFilePreview>({kind: "idle"});
        const memories = createMemoryLists({
            files: deps.files,
            failedText: (code) => deps.t("conversation.chats.memoryFailed", {code}),
        });

        const ownerKey = computed(() => {
            const owner = deps.host.owner.value;
            return owner == null || deps.host.sessionId.value === null ? null : contactKey(owner);
        });
        const source = computed(() => {
            const owner = deps.host.owner.value;
            const sessionId = deps.host.sessionId.value;
            if (owner == null || sessionId === null) return null;
            const provider = deps.providerOf(owner.plugin);
            if (provider === null) return null;
            const addresses = provider.files(owner.id);
            if (addresses === null) return null;
            return {owner, sessionId, provider, addresses};
        });

        // 换 Bot 或换聊天时自动收起，不把上一位的文件页带过去。
        watch([ownerKey, deps.host.sessionId as Ref<string | null>], () => {
            wanted.value = false;
            selected.value = null;
            preview.value = {kind: "idle"};
        }, {flush: "sync"});

        // 仅在打开这一页时订阅记忆目录，平时不增额外监视。
        watch(() => (wanted.value && source.value !== null ? source.value.addresses.memories : null), (address) => {
            memories.follow(address === null ? [] : [address]);
        }, {immediate: true});

        const selectedAddress = computed(() => {
            const current = source.value;
            if (current === null) return null;
            return selected.value ?? current.addresses.persona;
        });

        // 选中文件变化或页打开时读取当前文件内容用于预览；捕读取异常，避免 reject 时永久卡在 loading（B6）。
        let reader: AbortController | null = null;
        const readSelected = async (address: string): Promise<void> => {
            reader?.abort();
            const controller = new AbortController();
            reader = controller;
            preview.value = {kind: "loading"};
            try {
                const result = await deps.files.read(address, {signal: controller.signal});
                if (controller.signal.aborted) return;
                preview.value = result.ok ? {kind: "ready", text: result.value.text} : {kind: "failed", code: result.code};
            } catch (error) {
                if (controller.signal.aborted) return;
                preview.value = {kind: "failed", code: error instanceof Error && error.message !== "" ? error.message : "read-error"};
            }
        };

        watch([wanted, selectedAddress], ([open, address]) => {
            if (!open || address === null) {
                reader?.abort();
                reader = null;
                preview.value = {kind: "idle"};
                return;
            }
            void readSelected(address);
        }, {immediate: true});

        // 页签打开时订阅当前 Bot 目录变更：在编辑器里改完保存后自动重读预览（B6）。
        let stopFileWatch: (() => void) | null = null;
        watch(() => (wanted.value && source.value !== null ? source.value.addresses.persona : null), (personaAddress) => {
            stopFileWatch?.();
            stopFileWatch = null;
            if (personaAddress === null) return;
            const parsed = parseFileAddress(personaAddress);
            const unit = parsed.ok ? watchUnitOf(parsed.address) : null;
            if (unit === null) return;
            stopFileWatch = deps.files.watch(unit, (message) => {
                if ((message.kind === "batch" || message.kind === "resync") && wanted.value && selectedAddress.value !== null) {
                    void readSelected(selectedAddress.value);
                }
            });
        }, {immediate: true});

        // 选中的记忆文件若被外部删除，立刻回落到人设说明并重读，避免标题显示人设而正文残存旧记忆（B6）。
        watch(() => {
            const current = source.value;
            if (!wanted.value || current === null) return null;
            const state = memories.of(current.addresses.memories);
            if (state.kind !== "ready") return null;
            return {persona: current.addresses.persona, base: current.addresses.memories, files: state.files};
        }, (snapshot) => {
            if (snapshot === null || selected.value === null || selected.value === snapshot.persona) return;
            const stillExists = snapshot.files.some((path) => `${snapshot.base}/${path}` === selected.value);
            if (!stillExists) selected.value = null;
        });

        const reminders = computed(() => {
            const current = source.value;
            if (current === null) return [];
            return current.provider.reminders({ownerId: current.owner.id, sessionId: current.sessionId}).map((item) => ({id: item.id, text: item.text}));
        });

        const view = computed<BotFilesView | null>(() => {
            const current = source.value;
            if (current === null) return null;
            const listState = memories.of(current.addresses.memories);
            const persona: BotFileEntry = {
                kind: "persona",
                id: "persona",
                name: deps.t("conversation.botFiles.personaFile"),
                address: current.addresses.persona,
            };
            const memoriesState = listState.kind === "ready"
                ? {
                    kind: "ready" as const,
                    files: listState.files.map((path): BotFileEntry => ({
                        kind: "memory-file",
                        id: path,
                        name: path,
                        address: `${current.addresses.memories}/${path}`,
                    })),
                }
                : listState;
            return {
                persona,
                memoriesAddress: current.addresses.memories,
                memoriesState,
                selectedAddress: selectedAddress.value ?? persona.address,
                preview: preview.value,
                reminders: reminders.value,
            };
        });

        return {
            available: computed(() => source.value !== null),
            shown: computed(() => wanted.value && source.value !== null),
            attention: computed(() => reminders.value.length > 0),
            view,
            show: () => {
                if (source.value !== null) wanted.value = true;
            },
            hide: () => {
                wanted.value = false;
            },
            select: (address) => {
                selected.value = address;
            },
            openInEditor: (kind, address) => {
                deps.openFile(kind, address);
            },
            revealFolder: () => {
                const current = source.value;
                // 传 Bot 根目录（`memory` = `bots://<id>`），即使 `memory/` 子目录尚未创建也能在资源管理器中定位展开（C1）。
                if (current !== null) deps.openFile("memory", current.addresses.memory);
            },
            retry: () => {
                const current = source.value;
                if (current === null) return;
                memories.reload(current.addresses.memories);
                if (selectedAddress.value !== null) void readSelected(selectedAddress.value);
            },
            dispose: () => {
                stopFileWatch?.();
                stopFileWatch = null;
                reader?.abort();
                memories.dispose();
                scope.stop();
            },
        };
    })!;
}
