import {shallowRef} from "vue";
import type {RecordDefinition, RecordHandle, StorageService} from "nbook/shared/storage";

/** 一个作品窗口共享一份队列。切换编辑页时，在途的保存继续；冲突保留本地草稿，等作者选择重新读取。 */
export function createProjectDraft<T>(storage: StorageService, record: RecordDefinition<T>, empty: () => T, valid: (value: T) => boolean) {
    const board = shallowRef<T>(empty());
    const status = shallowRef<"loading" | "ready" | "saving" | "error">("loading");
    const error = shallowRef("");
    const dirty = shallowRef(false);
    let handle: RecordHandle<T> | undefined;
    let revision: string | null = null;
    async function load() {
        if (status.value === "saving") return;
        status.value = "loading";
        try {
            const opened = await storage.open(record);
            if (!opened.ok) throw new Error(opened.code);
            const snapshot = await opened.handle.read();
            if (snapshot.status !== "missing" && snapshot.status !== "ok") throw new Error(snapshot.status === "error" ? snapshot.code : snapshot.status);
            const value = snapshot.status === "ok" ? snapshot.value : empty();
            if (!valid(value)) throw new Error("corrupt");
            handle = opened.handle;
            revision = snapshot.revision;
            board.value = value;
            dirty.value = false;
            status.value = "ready";
        } catch (cause) { fail(cause); }
    }
    function fail(cause: unknown) {
        error.value = cause instanceof Error ? cause.message : "unavailable";
        status.value = "error";
    }
    async function flush() {
        if (!handle || status.value === "saving") return;
        status.value = "saving";
        try {
            while (dirty.value) {
                const next = board.value;
                const result = await handle.save(next, {expect: revision});
                if (!result.ok) throw new Error(result.code);
                revision = result.revision;
                dirty.value = next !== board.value;
            }
            status.value = "ready";
        } catch (cause) { fail(cause); }
    }
    function set(next: T) {
        if (status.value !== "ready" && status.value !== "saving") return;
        board.value = next;
        dirty.value = true;
        void flush();
    }
    void load();
    return {board, status, error, dirty, load, flush, set};
}
