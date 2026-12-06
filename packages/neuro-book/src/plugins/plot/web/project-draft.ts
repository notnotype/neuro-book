import {computed, shallowRef} from "vue";
import type {RecordDefinition, RecordHandle, RecordSnapshot, StorageService} from "nbook/shared/storage";

/** 一个作品窗口共享一份队列。切换编辑页时，在途的保存继续；冲突保留本地草稿，等作者选择重新读取。 */
export function createProjectDraft<T>(storage: StorageService, record: RecordDefinition<T>, empty: () => T, valid: (value: T) => boolean) {
    const board = shallowRef<T>(empty());
    const status = shallowRef<"loading" | "ready" | "saving" | "error">("loading");
    const error = shallowRef("");
    const dirty = shallowRef(false);
    const writable = computed(() => status.value === "ready" || status.value === "saving" || (status.value === "error" && dirty.value));
    let handle: RecordHandle<T> | undefined;
    let revision: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let writing: Promise<void> | undefined;

    let subscription: {release(): void} | undefined;
    let observed: RecordSnapshot<T> | undefined;

    function apply(snapshot: RecordSnapshot<T>) {
        if (snapshot.status !== "missing" && snapshot.status !== "ok") {
            fail(new Error(snapshot.status === "error" ? snapshot.code : snapshot.status));
            return;
        }
        const value = snapshot.status === "ok" ? snapshot.value : empty();
        if (!valid(value)) { fail(new Error("corrupt")); return; }
        revision = snapshot.revision;
        board.value = value;
        dirty.value = false;
        error.value = "";
        status.value = "ready";
    }
    async function load() {
        subscription?.release();
        subscription = undefined;
        observed = undefined;
        handle = undefined;
        status.value = "loading";
        try {
            const opened = await storage.open(record);
            if (!opened.ok) throw new Error(opened.code);
            handle = opened.handle;
            const sub = await opened.handle.subscribe(snapshot => {
                if (handle !== opened.handle) return;
                observed = snapshot;
                // 订阅先交付当前快照，之后只在没有本地编辑时接纳其它窗口的写入。
                if (status.value === "loading" || !dirty.value) apply(snapshot);
            }, {onEnd: reason => { if (handle === opened.handle) fail(new Error(reason)); }});
            if (!sub.ok) throw new Error(sub.code);
            if (handle === opened.handle) subscription = sub.handle;
            else sub.handle.release();
        } catch (cause) { fail(cause); }
    }
    function fail(cause: unknown) {
        error.value = cause instanceof Error ? cause.message : "unavailable";
        status.value = "error";
    }
    function cancelTimer() {
        clearTimeout(timer);
        timer = undefined;
    }
    async function write(opened: RecordHandle<T>) {
        try {
            // 在途时又有输入，等那批文字停手；切页或离散操作会提前结束等待。
            while (dirty.value && timer === undefined) {
                const next = board.value;
                observed = undefined;
                const result = await opened.save(next, {expect: revision});
                if (!result.ok) throw new Error(result.code);
                revision = result.revision;
                dirty.value = next !== board.value;
                // 保存应答和订阅是两条通道，写入途中若看到另一版，以重新读取的当前快照收尾。
                const latest = observed as RecordSnapshot<T> | undefined;
                if (!dirty.value && latest && ("revision" in latest && latest.revision !== revision)) {
                    const snapshot = await opened.read();
                    if (!dirty.value && observed === latest) apply(snapshot);
                }
            }
            if (!dirty.value && status.value !== "error") status.value = "ready";
        } catch (cause) {
            cancelTimer();
            fail(cause);
        } finally {
            writing = undefined;
        }
    }
    function flush() {
        const opened = handle;
        if (!opened || !dirty.value || status.value === "loading" || error.value === "conflict") return;
        cancelTimer();
        error.value = "";
        status.value = "saving";
        writing ??= Promise.resolve().then(() => write(opened));
        return writing;
    }
    function flushPending() {
        if (timer !== undefined) return flush();
    }
    function set(next: T, timing: "immediate" | "after-input" = "immediate") {
        if (!writable.value) return;
        board.value = next;
        dirty.value = true;
        // 保存失败后继续保留输入。重试由作者发起，冲突时仍须显式放弃本地版本才能重读。
        if (status.value === "error") return;
        if (timing === "after-input") {
            status.value = "saving";
            cancelTimer();
            timer = setTimeout(flushPending, 300);
            return;
        }
        void flush();
    }
    function reload() {
        if (status.value === "saving" || status.value === "loading") return;
        return load();
    }
    void load();
    return {board, status, error, dirty, writable, load: reload, flush, flushPending, set};
}
