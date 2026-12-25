/**
 * 版本历史窗口的状态（docs/specs/workspace/history.md 输出 17–21）：打开一份文件、列出版本、读选中那一版与现在的正文、恢复。
 *
 * 打开与恢复之后都重读列表：恢复自己也是一次写入，会多出一版。读取按序号认：换了文件或重读之后，先前那次的回答不再采用。
 */

import {computed, ref, shallowRef} from "vue";

import type {FileVersion, FileVersions, RestoreOutcome, VersionRef} from "../shared/contracts";

/** 窗口要的几个动作；Lab 与测试给内存里的一份。 */
export interface VersionsApi {
    /** 先保存窗口里这份文档没保存的字，它们才在列表里、也才算“现在”。 */
    save(address: string): Promise<void>;
    /** 读不到为 null。 */
    versions(address: string): Promise<FileVersions | null>;
    /** `ref` 为 null 是磁盘上现在的正文；读不到为 null。 */
    text(address: string, ref: VersionRef | null): Promise<string | null>;
    restore(address: string, ref: VersionRef): Promise<RestoreOutcome>;
}

/** 恢复失败的几种原因，对应目录里的 `errors.*`。 */
export type RestoreFailure = "documents-blocked" | "history-unavailable" | "not-found" | "content-missing" | "conflict" | "other";

export const versionKey = (version: Pick<FileVersion, "ref">): string => `${String(version.ref.entry)}:${version.ref.side}`;

const FAILURES: ReadonlySet<string> = new Set(["history-unavailable", "not-found", "content-missing", "conflict"]);

export function createVersionsSession(api: VersionsApi) {
    const open = ref(false);
    const address = ref("");
    const name = ref("");
    const status = ref<"loading" | "ready" | "failed" | "unavailable">("loading");
    const versions = shallowRef<ReadonlyArray<FileVersion>>([]);
    const selectedKey = ref<string | null>(null);
    const textStatus = ref<"loading" | "ready" | "failed">("loading");
    /** 选中那一版与现在的正文，一起换：对照不会拿新的一侧配旧的一侧。 */
    const texts = shallowRef<{readonly version: string; readonly now: string} | null>(null);
    const restoring = ref(false);
    const failure = ref<RestoreFailure | null>(null);
    const restored = ref(false);
    let listRun = 0;
    let textRun = 0;

    const selected = computed(() => versions.value.find((version) => versionKey(version) === selectedKey.value) ?? null);

    async function readText(): Promise<void> {
        const run = ++textRun;
        const version = selected.value;
        texts.value = null;
        if (version === null) return;
        textStatus.value = "loading";
        const target = address.value;
        const [then, now] = await Promise.all([api.text(target, version.ref), api.text(target, null)]);
        if (run !== textRun) return;
        if (then === null) {
            textStatus.value = "failed";
            return;
        }
        // 文件现在不在（删掉了）时按空的对照。
        texts.value = {version: then, now: now ?? ""};
        textStatus.value = "ready";
    }

    async function load(save: boolean): Promise<void> {
        const run = ++listRun;
        const target = address.value;
        if (save) await api.save(target);
        if (run !== listRun) return;
        const found = await api.versions(target);
        if (run !== listRun) return;
        if (found === null) {
            status.value = "failed";
            return;
        }
        versions.value = found.versions;
        status.value = found.available ? "ready" : "unavailable";
        // 先落在上一版：打开历史多半是要看“刚才改了什么”，现在这一版对照出来是空的。
        selectedKey.value = found.versions.length === 0 ? null : versionKey(found.versions.find((version) => !version.current) ?? found.versions[0]!);
        await readText();
    }

    return {
        open, address, name, status, versions, selectedKey, selected, textStatus, texts, restoring, failure, restored,
        show(target: string, title: string): Promise<void> {
            address.value = target;
            name.value = title;
            status.value = "loading";
            versions.value = [];
            selectedKey.value = null;
            texts.value = null;
            failure.value = null;
            restored.value = false;
            open.value = true;
            return load(true);
        },
        retry(): Promise<void> {
            status.value = "loading";
            return load(true);
        },
        retryText: readText,
        select(key: string): Promise<void> {
            if (key === selectedKey.value) return Promise.resolve();
            selectedKey.value = key;
            failure.value = null;
            restored.value = false;
            return readText();
        },
        async restore(): Promise<void> {
            const version = selected.value;
            if (version === null || restoring.value) return;
            restoring.value = true;
            failure.value = null;
            const outcome = await api.restore(address.value, version.ref);
            restoring.value = false;
            if (outcome.status === "documents-blocked") failure.value = "documents-blocked";
            else if (outcome.status === "failed") failure.value = FAILURES.has(outcome.code) ? (outcome.code as RestoreFailure) : "other";
            else {
                restored.value = true;
                await load(false);
            }
        },
    };
}

export type VersionsSession = ReturnType<typeof createVersionsSession>;

/** 一天一组，组按列表里的先后（新的在前）。 */
export function versionDays(versions: ReadonlyArray<FileVersion>): ReadonlyArray<{readonly day: string; readonly at: number; readonly versions: ReadonlyArray<FileVersion>}> {
    const days: Array<{day: string; at: number; versions: FileVersion[]}> = [];
    for (const version of versions) {
        const at = new Date(version.at);
        const day = `${String(at.getFullYear())}-${String(at.getMonth() + 1)}-${String(at.getDate())}`;
        const last = days.at(-1);
        if (last?.day === day) last.versions.push(version);
        else days.push({day, at: at.getTime(), versions: [version]});
    }
    return days;
}

/** 章节是目录里的 `index.md`：名字取目录名；别的取文件名，都去掉扩展名。 */
export function documentName(address: string): string {
    const parts = address.replace(/^[a-z]+:\/\//u, "").split("/").filter(Boolean);
    const file = parts.at(-1) ?? address;
    return file === "index.md" && parts.length > 1 ? parts.at(-2)! : file.replace(/\.md$/u, "");
}

/** 只看这一版时不画开头的 YAML 头：那是章名、状态这些，作者读的是正文。 */
export const bodyOf = (text: string): string => text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, "").replace(/^\s*\n/u, "");
