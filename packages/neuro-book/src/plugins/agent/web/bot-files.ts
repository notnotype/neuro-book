/**
 * Bot 面板头“记忆与文件”分区的宿主状态（docs/specs/bots/delegates.md 输出 5）：当前 Bot 的人设文件与 `memory/` 下的 Markdown
 * （`provider.files(owner.id)`）。这一页开着时把每一份都读下来（目录要摘要、字数与检索），文件变了只重读变了的；点开一份能读，
 * 也能就地改了保存。没有文件能力的归属插件不露出该分区。
 *
 * 保存只走文件服务的条件写（`FilesService.write`，带读到时的基线）：路径规则、写授权、符号链接与原子替换都由服务端的
 * `bots://` 方案判，这里只多收一道：能改的只有人设文件与目录里列着的那些 Markdown。
 *
 * 没保存的字存在这里而不在组件里：换到聊天、换一位 Bot 再回来都还在。
 */

import {computed, effectScope, ref, shallowRef, watch} from "vue";
import type {ComputedRef, EffectScope, Ref} from "vue";

import {formatListTime} from "@notnotype/nb-agent-ui";
import {parseFileAddress, watchUnitOf} from "nbook/plugins/files/shared/contracts";
import type {Baseline, FilesService} from "nbook/plugins/files/shared/contracts";

import {excerptOf, wordsOf} from "./bot-files-text";
import {contactKey} from "./contact-opener";
import {createMemoryLists} from "./memory-lists";
import type {OwnerProvider} from "./owner-providers";
import type {SessionHost} from "./session-host";
import type {AgentT} from "./work-text";

/** 一份文件读成什么样；`missing` 只有人设会是：没写过人设的 Bot 回落岗位默认，照样能在这里写第一份。 */
export type BotFileContent =
    | {readonly kind: "loading"}
    | {readonly kind: "missing"}
    | {readonly kind: "failed"; readonly code: string}
    | {readonly kind: "ready"; readonly text: string; readonly excerpt: string; readonly words: number; readonly updated: string | null};

export interface BotFileEntry {
    readonly kind: "persona" | "memory-file";
    /** 人设是 `persona`，记忆是相对 `memory/` 的路径。 */
    readonly id: string;
    /** 给人看的篇名：记忆去掉 `.md`。 */
    readonly title: string;
    /** 相对 Bot 目录的路径。 */
    readonly path: string;
    readonly address: string;
    readonly content: BotFileContent;
    /** 有没保存的字。 */
    readonly unsaved: boolean;
}

/** 正在改的这一份。`problem.conflict`：文件在别处被改过，可以选用自己的盖上去。 */
export interface BotFileEdit {
    readonly text: string;
    readonly dirty: boolean;
    readonly saving: boolean;
    readonly problem: {readonly text: string; readonly conflict: boolean} | null;
    /** 有没保存的字又要走：等用户选保存、丢弃还是留下。 */
    readonly leaving: boolean;
}

export interface BotFilesView {
    readonly bot: {readonly name: string; readonly avatar: string | null};
    readonly persona: BotFileEntry;
    readonly memoriesState: {readonly kind: "loading"} | {readonly kind: "failed"; readonly message: string} | {readonly kind: "ready"; readonly files: readonly BotFileEntry[]};
    /** 抽页里开着的那一份；停在目录时为 null。 */
    readonly open: BotFileEntry | null;
    readonly edit: BotFileEdit | null;
    /** 刚保存的那一份的地址，几秒后回到 null。 */
    readonly saved: string | null;
    readonly reminders: readonly {readonly id: string; readonly text: string}[];
}

export type BotFilesAction =
    /** 打开一份，或回到目录（null）；有没保存的字时先问。 */
    | {readonly type: "open"; readonly address: string | null}
    | {readonly type: "edit"}
    | {readonly type: "input"; readonly text: string}
    /** `overwrite`：冲突之后用自己的盖上去。 */
    | {readonly type: "save"; readonly overwrite?: boolean}
    /** 不要这次的改动，回到阅读。 */
    | {readonly type: "discard"}
    | {readonly type: "leave"; readonly choice: "save" | "discard" | "stay"}
    | {readonly type: "openInEditor"; readonly kind: BotFileEntry["kind"]; readonly address: string}
    | {readonly type: "reveal"}
    | {readonly type: "retry"};

export interface BotFilesDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner">;
    readonly providerOf: (plugin: string) => OwnerProvider | null;
    readonly files: Pick<FilesService, "list" | "watch" | "read" | "write" | "create">;
    readonly t: AgentT;
    readonly locale: () => "zh-CN" | "en-US";
    readonly now: () => number;
    /** “已保存”露几秒后收起；测试注入。 */
    readonly later: (run: () => void) => () => void;
    readonly openFile: (file: "persona" | "memory" | "memory-file", address: string) => void;
}

export interface BotFiles {
    readonly available: ComputedRef<boolean>;
    readonly shown: ComputedRef<boolean>;
    readonly attention: ComputedRef<boolean>;
    readonly view: ComputedRef<BotFilesView | null>;
    show(): void;
    hide(): void;
    /** 保存类动作在落盘并重读之后才 resolve，其余立即。 */
    handle(action: BotFilesAction): Promise<void>;
    dispose(): void;
}

type Loaded =
    | {readonly kind: "loading" | "missing"}
    | {readonly kind: "failed"; readonly code: string}
    | {readonly kind: "ready"; readonly text: string; readonly baseline: Baseline; readonly excerpt: string; readonly words: number; readonly modifiedAt: number | null};

interface Draft {
    readonly text: string;
    /** 开始改时的正文（换行归一成 LF）：与它相同就不算改过。 */
    readonly original: string;
    /** 磁盘上没有这份文件时为 null，保存先新建。 */
    readonly baseline: Baseline | null;
    /** 原文用 CRLF：输入框只有 LF，写回时换回来。 */
    readonly crlf: boolean;
}

/** 同时读几份：目录可能有上百篇，一起发会占满连接。 */
const READERS = 4;

export function createBotFiles(deps: BotFilesDeps): BotFiles {
    const scope: EffectScope = effectScope(true);
    return scope.run(() => {
        const wanted = ref(false);
        const openAddress = ref<string | null>(null);
        const contents = shallowRef<ReadonlyMap<string, Loaded>>(new Map());
        const drafts = shallowRef<ReadonlyMap<string, Draft>>(new Map());
        const saving = ref<string | null>(null);
        const problem = shallowRef<{readonly address: string; readonly text: string; readonly conflict: boolean} | null>(null);
        /** 等用户决定的去处：`to` 为 null 是回目录。 */
        const leaving = shallowRef<{readonly to: string | null} | null>(null);
        const saved = ref<string | null>(null);
        let clearSaved: (() => void) | null = null;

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

        // ─── 读 ─────────────────────────────────────────────────────────────

        const put = (address: string, loaded: Loaded): void => {
            contents.value = new Map(contents.value).set(address, loaded);
        };
        /** 每份正在读的那一遍；文件又变了就作废它、重读。 */
        const reading = new Map<string, AbortController>();
        const waiting: (() => void)[] = [];
        let busy = 0;
        const acquire = async (): Promise<void> => {
            if (busy >= READERS) await new Promise<void>((resolve) => waiting.push(resolve));
            busy += 1;
        };
        const release = (): void => {
            busy -= 1;
            waiting.shift()?.();
        };
        async function load(address: string): Promise<void> {
            reading.get(address)?.abort();
            const controller = new AbortController();
            reading.set(address, controller);
            // 重读时留着旧正文，读到再换：抽页不闪回“正在读取”。
            if (contents.value.get(address)?.kind !== "ready") put(address, {kind: "loading"});
            await acquire();
            let loaded: Loaded;
            try {
                if (controller.signal.aborted) return;
                const result = await deps.files.read(address, {signal: controller.signal});
                if (result.ok) {
                    const {text, baseline, modifiedAt} = result.value;
                    loaded = {kind: "ready", text, baseline, excerpt: excerptOf(text), words: wordsOf(text), modifiedAt: modifiedAt ?? null};
                } else {
                    loaded = result.code === "not-found" && address === source.value?.addresses.persona ? {kind: "missing"} : {kind: "failed", code: result.code};
                }
            } catch (error) {
                loaded = {kind: "failed", code: error instanceof Error && error.message !== "" ? error.message : "read-error"};
            } finally {
                release();
            }
            if (controller.signal.aborted) return;
            reading.delete(address);
            put(address, loaded);
        }
        const stopReading = (): void => {
            for (const controller of reading.values()) controller.abort();
            reading.clear();
        };

        // 换 Bot 或换聊天时自动收起，不把上一位的文件页带过去；没保存的字按地址留着。
        watch([ownerKey, deps.host.sessionId as Ref<string | null>], () => {
            wanted.value = false;
            openAddress.value = null;
            leaving.value = null;
        }, {flush: "sync"});

        // 仅在打开这一页时订阅记忆目录，平时不增额外监视。
        watch(() => (wanted.value && source.value !== null ? source.value.addresses.memories : null), (address) => {
            memories.follow(address === null ? [] : [address]);
        }, {immediate: true});

        /** 这一页列着的地址，人设在前；页没开时为空。换行拼成一个字符串来比：数组每次都是新的，会让监听跟着任何依赖触发。 */
        const listed = computed(() => {
            const current = source.value;
            if (!wanted.value || current === null) return "";
            const state = memories.of(current.addresses.memories);
            const files = state.kind === "ready" ? state.files.map((path) => `${current.addresses.memories}/${path}`) : [];
            return [current.addresses.persona, ...files].join("\n");
        });
        const listedAddresses = (): readonly string[] => (listed.value === "" ? [] : listed.value.split("\n"));

        watch(listed, (_value, before) => {
            const addresses = listedAddresses();
            if (addresses.length === 0) {
                // 页收起：下次打开重读，收起期间没有订阅。
                stopReading();
                contents.value = new Map();
                return;
            }
            const known = new Set((before ?? "").split("\n"));
            for (const address of addresses) if (!known.has(address)) void load(address);
            // 开着的那份在别处被删了：没有没保存的字就回目录。
            const open = openAddress.value;
            const state = source.value === null ? null : memories.of(source.value.addresses.memories);
            if (open !== null && state?.kind === "ready" && !addresses.includes(open) && !dirtyAt(open)) {
                dropDraft(open);
                openAddress.value = null;
            }
        }, {immediate: true});

        // 页开着时订阅当前 Bot 目录：在编辑器里改完、Bot 自己记了新东西，这里跟着换。
        let stopFileWatch: (() => void) | null = null;
        watch(() => (wanted.value && source.value !== null ? source.value.addresses.persona : null), (persona) => {
            stopFileWatch?.();
            stopFileWatch = null;
            if (persona === null) return;
            const parsed = parseFileAddress(persona);
            const unit = parsed.ok ? watchUnitOf(parsed.address) : null;
            if (unit === null) return;
            const prefix = persona.slice(0, persona.indexOf("://") + 3);
            stopFileWatch = deps.files.watch(unit, (message) => {
                if (message.kind === "resync") {
                    for (const address of listedAddresses()) void load(address);
                    return;
                }
                if (message.kind !== "batch") return;
                const changed = message.events.map((event) => `${prefix}${event.path}`);
                for (const address of listedAddresses()) {
                    if (changed.some((path) => address === path || address.startsWith(`${path}/`))) void load(address);
                }
            });
        }, {immediate: true});

        // ─── 改与保存 ───────────────────────────────────────────────────────

        const putDraft = (address: string, draft: Draft): void => {
            drafts.value = new Map(drafts.value).set(address, draft);
        };
        function dropDraft(address: string): void {
            const next = new Map(drafts.value);
            next.delete(address);
            drafts.value = next;
            if (problem.value?.address === address) problem.value = null;
        }
        function dirtyAt(address: string): boolean {
            const draft = drafts.value.get(address);
            return draft !== undefined && draft.text !== draft.original;
        }
        function startEdit(): void {
            const address = openAddress.value;
            if (address === null || drafts.value.has(address) || !listedAddresses().includes(address)) return;
            const loaded = contents.value.get(address);
            if (loaded?.kind === "missing") putDraft(address, {text: "", original: "", baseline: null, crlf: false});
            if (loaded?.kind !== "ready") return;
            const original = loaded.text.replace(/\r\n/gu, "\n");
            putDraft(address, {text: original, original, baseline: loaded.baseline, crlf: loaded.text.includes("\r\n")});
        }
        function failureText(code: string): string {
            switch (code) {
                case "conflict": return deps.t("conversation.botFiles.saveConflict");
                case "not-found": return deps.t("conversation.botFiles.saveGone");
                case "permission-denied":
                case "protected-path":
                case "outside-root": return deps.t("conversation.botFiles.saveDenied");
                case "too-large": return deps.t("conversation.botFiles.saveTooLarge");
                default: return deps.t("conversation.botFiles.saveFailed", {code});
            }
        }
        /** 交回写没写成。 */
        async function save(overwrite: boolean): Promise<boolean> {
            const address = openAddress.value;
            const draft = address === null ? undefined : drafts.value.get(address);
            if (address === null || draft === undefined || saving.value !== null) return false;
            if (draft.text === draft.original) {
                dropDraft(address);
                return true;
            }
            saving.value = address;
            problem.value = null;
            let failed: string | null = null;
            try {
                failed = await store(address, draft, overwrite);
            } catch (error) {
                failed = error instanceof Error && error.message !== "" ? error.message : "write-error";
            }
            if (failed === null) {
                // 重读一遍取落盘后的时间，读到再退出编辑：抽页正文、目录摘要与时间一起换。
                await load(address);
                dropDraft(address);
                saved.value = address;
                clearSaved?.();
                clearSaved = deps.later(() => {
                    saved.value = null;
                });
            } else {
                problem.value = {address, text: failureText(failed), conflict: failed === "conflict"};
            }
            saving.value = null;
            return failed === null;
        }
        /** 写一次，交回失败码；成功为 null。 */
        async function store(address: string, draft: Draft, overwrite: boolean): Promise<string | null> {
            let baseline = draft.baseline;
            if (baseline === null && !overwrite) {
                const created = await deps.files.create(address, "file");
                // 开始写之后别处先建了它：按冲突问，不盖掉。
                if (!created.ok) return created.code;
            }
            if (baseline === null || overwrite) {
                const current = await deps.files.read(address);
                if (!current.ok) return current.code;
                baseline = current.value.baseline;
                // 新建成了而写失败时，再按一次保存从这份空文件接着写。
                if (draft.baseline === null) putDraft(address, {...draft, baseline});
            }
            const text = draft.crlf ? draft.text.replace(/\n/gu, "\r\n") : draft.text;
            const written = await deps.files.write(address, text, baseline);
            if (!written.ok) return written.code;
            // 先按写下的字换上：接着的重读可能被文件变化触发的那一遍作废，那时也不该闪回旧正文。
            const before = contents.value.get(address);
            put(address, {kind: "ready", text, baseline: written.value.baseline, excerpt: excerptOf(text), words: wordsOf(text), modifiedAt: before?.kind === "ready" ? before.modifiedAt : null});
            return null;
        }

        /** 走之前先看有没有没保存的字；没有就直接走，只点进编辑没动过的不留。 */
        function go(to: string | null): void {
            const from = openAddress.value;
            if (from === to || saving.value !== null) return;
            if (from !== null && dirtyAt(from)) {
                leaving.value = {to};
                return;
            }
            if (from !== null) dropDraft(from);
            if (to === null || listedAddresses().includes(to)) openAddress.value = to;
        }
        async function leave(choice: "save" | "discard" | "stay"): Promise<void> {
            const target = leaving.value;
            const from = openAddress.value;
            if (target === null || from === null) return;
            if (choice === "save" && !(await save(false))) {
                // 没写成：留在原处看原因。
                leaving.value = null;
                return;
            }
            leaving.value = null;
            if (choice === "stay") return;
            if (choice === "discard") dropDraft(from);
            go(target.to);
        }

        // ─── 给界面 ─────────────────────────────────────────────────────────

        const reminders = computed(() => {
            const current = source.value;
            if (current === null) return [];
            return current.provider.reminders({ownerId: current.owner.id, sessionId: current.sessionId}).map((item) => ({id: item.id, text: item.text}));
        });
        const contentAt = (address: string): BotFileContent => {
            const loaded = contents.value.get(address);
            if (loaded === undefined) return {kind: "loading"};
            if (loaded.kind !== "ready") return loaded;
            const {text, excerpt, words, modifiedAt} = loaded;
            return {kind: "ready", text, excerpt, words, updated: modifiedAt === null ? null : formatListTime(modifiedAt, deps.now(), deps.locale())};
        };
        const memoryEntry = (base: string, path: string): BotFileEntry => {
            const address = `${base}/${path}`;
            return {
                kind: "memory-file",
                id: path,
                title: path.replace(/\.md$/iu, ""),
                path: `${base.split("/").at(-1) ?? ""}/${path}`,
                address,
                content: contentAt(address),
                unsaved: dirtyAt(address),
            };
        };

        const view = computed<BotFilesView | null>(() => {
            const current = source.value;
            if (current === null) return null;
            const {persona: personaAddress, memories: base} = current.addresses;
            const contact = current.provider.contacts.value.find((item) => item.id === current.owner.id);
            const persona: BotFileEntry = {
                kind: "persona",
                id: "persona",
                title: deps.t("conversation.botFiles.personaFile"),
                path: personaAddress.split("/").at(-1) ?? personaAddress,
                address: personaAddress,
                content: contentAt(personaAddress),
                unsaved: dirtyAt(personaAddress),
            };
            const listState = memories.of(base);
            const memoriesState = listState.kind === "ready"
                ? {kind: "ready" as const, files: listState.files.map((path) => memoryEntry(base, path))}
                : listState;
            const address = openAddress.value;
            const open = address === null ? null : address === personaAddress
                ? persona
                // 文件没了而字还没保存时目录里已经没有它，照样要能看到、复制。
                : (memoriesState.kind === "ready" ? memoriesState.files.find((item) => item.address === address) : undefined) ?? memoryEntry(base, address.slice(base.length + 1));
            const draft = address === null ? undefined : drafts.value.get(address);
            return {
                bot: {name: contact?.name ?? "", avatar: contact?.avatar ?? null},
                persona,
                memoriesState,
                open,
                edit: draft === undefined ? null : {
                    text: draft.text,
                    dirty: draft.text !== draft.original,
                    saving: saving.value === address,
                    problem: problem.value !== null && problem.value.address === address ? {text: problem.value.text, conflict: problem.value.conflict} : null,
                    leaving: leaving.value !== null,
                },
                saved: saved.value,
                reminders: reminders.value,
            };
        });

        async function handle(action: BotFilesAction): Promise<void> {
            const current = source.value;
            if (current === null) return;
            const address = openAddress.value;
            switch (action.type) {
                case "open":
                    go(action.address);
                    return;
                case "edit":
                    startEdit();
                    return;
                case "input": {
                    const draft = address === null ? undefined : drafts.value.get(address);
                    if (address !== null && draft !== undefined && saving.value === null) putDraft(address, {...draft, text: action.text});
                    return;
                }
                case "save":
                    await save(action.overwrite === true);
                    return;
                case "discard":
                    if (address !== null && saving.value === null) dropDraft(address);
                    leaving.value = null;
                    return;
                case "leave":
                    await leave(action.choice);
                    return;
                case "openInEditor":
                    deps.openFile(action.kind, action.address);
                    return;
                case "reveal":
                    // 传 Bot 根目录（`memory` = `bots://<id>`），即使 `memory/` 子目录尚未创建也能在资源管理器中定位展开（C1）。
                    deps.openFile("memory", current.addresses.memory);
                    return;
                case "retry":
                    if (memories.of(current.addresses.memories).kind === "failed") memories.reload(current.addresses.memories);
                    for (const item of listedAddresses()) if (contents.value.get(item)?.kind === "failed") void load(item);
                    return;
            }
        }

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
                leaving.value = null;
            },
            handle,
            dispose: () => {
                stopFileWatch?.();
                stopFileWatch = null;
                clearSaved?.();
                stopReading();
                memories.dispose();
                scope.stop();
            },
        };
    })!;
}
