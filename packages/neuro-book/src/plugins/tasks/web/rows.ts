/**
 * 一个窗口里视图要的分组行（docs/specs/workbench/background-tasks.md 输出 22–26）：只在视图可见时订阅 `rowsChanged`，按窗口记
 * 范围（当前项目或全部项目）与各组的收起；转发停止与打开，把结果写成提示。自己的任务的存在性、通知与“看过”在 store.ts。
 *
 * 世代：范围变了、视图隐藏又显示，都换一代订阅；旧一代迟到的读与推送不再采用（订阅建好时已换代的立即放掉），免得旧范围的行盖住
 * 新范围的。同一代里推送与读的先后由远程链路保证（先订阅再读，读到的不会比推送旧）。
 *
 * 订阅结束（服务端入口停了、重连后重建失败）或第一次就没订上时，旧行上的停止与打开都已作废：清掉不画，视图下一次显示时重新订阅
 * （同 `models-store.ts`），或者用户点“重试”。没有行可画时 `failed` 为真，视图写明读取失败，不留一块空白。
 *
 * 定位：从状态栏条目点进来时，视图可能还没显示、手里是隐藏之前的旧行。`locate` 先记下要找什么，等这一代订阅的行到了再挑，不在旧行里找。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {Text} from "@notnotype/nb-ui/text";

import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {Notifications} from "nbook/plugins/workbench/shared/contracts";

import type {RowGroup, RowOpen, RowsPayload, tasksContract} from "../shared/contracts";
import {tasksText} from "../shared/text";

export interface RowsStore {
    /** 最近一份分组行；还没取到时为 null。 */
    readonly payload: ShallowRef<RowsPayload | null>;
    /** 范围：为真时取全部项目（命令 `nbook.tasks.toggle-all-projects` 切换）。 */
    readonly all: ShallowRef<boolean>;
    /** 收起的组（`groupKey`）。 */
    readonly collapsed: ShallowRef<ReadonlySet<string>>;
    /** 停止还没有结果的行的键。 */
    readonly stopping: ShallowRef<ReadonlySet<string>>;
    /** 窗口有没有绑定项目：没有时范围开关没有意义。 */
    readonly hasProject: ComputedRef<boolean>;
    /** 这一代订阅读不到行（订不上、读失败或订阅中途结束），并且没有行可画。 */
    readonly failed: ShallowRef<boolean>;
    /** 最近一次定位到的行；每次定位是新的对象，同一行再定位一次视图也看得到。 */
    readonly located: ShallowRef<{readonly row: string} | null>;
    /** 视图有效可见与否：可见时才订阅。 */
    setVisible(visible: boolean): void;
    setAll(all: boolean): void;
    toggleGroup(key: string): void;
    /** 读取失败后重新订阅。 */
    reload(): void;
    /** 定位到最新的一件：在跑的后台工作，或失败的自己的任务。它的组收起时展开；当前范围里没有时不动。 */
    locate(what: LocateTarget): void;
    /** 停提供方的一行；结果写成提示（输出 24）。 */
    stop(key: string, title: Text): Promise<void>;
    /** 打开一行或一个会话块；命令须是 `plugin` 贡献的，失败写成提示（输出 25）。 */
    open(target: RowOpen, plugin: string, title: Text): Promise<void>;
    /** 入口停止时放掉订阅。 */
    start(signal: AbortSignal): void;
}

/** 一组的键：按窗口记收起与展开。 */
export function groupKey(group: RowGroup): string {
    if (group.kind === "session") return `session:${group.session}`;
    return group.kind === "project" ? `project:${group.project}` : "app";
}

/** 此刻画成终态、所在组展开的自己的任务（输出 28）：视图把它交给 `TasksStore.setShown`，只有这些算看过。会话块的组头不是自己的任务。 */
export function shownOwnTasks(payload: RowsPayload | null, collapsed: ReadonlySet<string>): ReadonlySet<string> {
    if (payload === null) return new Set();
    const rows = payload.groups.filter((group) => !collapsed.has(groupKey(group))).flatMap((group) => group.rows);
    return new Set(rows.flatMap((row) => (row.own !== null && row.state !== "running" && row.state !== "waiting" ? [row.own.id] : [])));
}

export type LocateTarget = "running" | "failed";

/**
 * 要定位的那一行：在跑的取开始得最晚的，与状态栏 `background` 的第一件是同一个次序，条目写着哪件的标题就落在哪件上（前台的行状态栏不数，
 * 这里也跳过）；失败的取结束得最晚的自己的任务。
 */
export function locateRow(payload: RowsPayload, what: LocateTarget): {readonly group: string; readonly row: string} | null {
    let found: {readonly group: string; readonly row: string; readonly at: number} | null = null;
    for (const group of payload.groups) {
        for (const row of group.rows) {
            const hit = what === "running" ? (row.state === "running" || row.state === "waiting") && !row.foreground : row.state === "failed" && row.own !== null;
            if (!hit) continue;
            const at = Date.parse(what === "running" ? row.startedAt : (row.endedAt ?? row.startedAt));
            if (found === null || at > found.at) found = {group: groupKey(group), row: row.key, at};
        }
    }
    return found === null ? null : {group: found.group, row: found.row};
}

export interface RowsStoreOptions {
    readonly remote: RemoteClient<typeof tasksContract>;
    /** 窗口绑定的项目 id；书架页之类没有项目的窗口为 null。 */
    readonly project: string | null;
    readonly commands: Pick<CommandService, "get" | "execute">;
    readonly notifications: Notifications;
    readonly report: (message: string) => void;
}

export function createRowsStore(options: RowsStoreOptions): RowsStore {
    const {remote, commands, notifications, report} = options;
    const payload = shallowRef<RowsPayload | null>(null);
    const all = shallowRef(false);
    const collapsed = shallowRef<ReadonlySet<string>>(new Set());
    const stopping = shallowRef<ReadonlySet<string>>(new Set());
    const failed = shallowRef(false);
    const located = shallowRef<{readonly row: string} | null>(null);
    let wanted: LocateTarget | null = null;
    /** `payload` 是这一代订阅读到的；换代之后、新的行到之前为假。 */
    let fresh = false;
    let visible = false;
    let stopped = false;
    let generation = 0;
    let release: (() => void) | null = null;

    const filter = () => ({project: options.project, all: all.value || options.project === null});

    /** 有行可用时完成等着的定位。 */
    const settleLocate = (): void => {
        if (wanted === null || !fresh || payload.value === null) return;
        const target = locateRow(payload.value, wanted);
        wanted = null;
        if (target === null) return;
        if (collapsed.value.has(target.group)) collapsed.value = new Set([...collapsed.value].filter((key) => key !== target.group));
        located.value = {row: target.row};
    };

    const resubscribe = (): void => {
        generation += 1;
        release?.();
        release = null;
        fresh = false;
        failed.value = false;
        if (!visible || stopped) return;
        const mine = generation;
        const take = (next: RowsPayload): void => {
            if (mine !== generation) return;
            payload.value = next;
            fresh = true;
            failed.value = false;
            settleLocate();
        };
        /** 行都作废了：清掉不画，写明读取失败。 */
        const lose = (): void => {
            if (mine !== generation) return;
            payload.value = null;
            fresh = false;
            failed.value = true;
        };
        const read = async (): Promise<void> => {
            const result = await remote.rows(filter());
            if (result.ok) take(result.value);
            else {
                report(`tasks: rows failed: ${result.code}`);
                // 手里有行（这一代推来的，或隐藏之前的）时照旧画着，等下一次推送；一行都没有时才写读取失败。
                if (payload.value === null) lose();
            }
        };
        void (async () => {
            let ended = false;
            const subscription = await remote.events.rowsChanged.subscribe(filter(), take, {
                onResync: () => void read(),
                onEnd: (reason) => {
                    ended = true;
                    if (mine !== generation) return;
                    report(`tasks: rows subscription ended: ${reason}`);
                    release = null;
                    lose();
                },
            });
            if (!subscription.ok) {
                report(`tasks: rows subscribe failed: ${subscription.code}`);
                lose();
                return;
            }
            if (mine !== generation || ended) {
                subscription.value.release();
                return;
            }
            release = () => subscription.value.release();
            await read();
        })();
    };

    return {
        payload,
        all,
        collapsed,
        stopping,
        failed,
        located,
        hasProject: computed(() => options.project !== null),
        setVisible(next) {
            if (next === visible) return;
            visible = next;
            if (!next) wanted = null;
            resubscribe();
        },
        setAll(next) {
            if (next === all.value) return;
            all.value = next;
            resubscribe();
        },
        toggleGroup(key) {
            const next = new Set(collapsed.value);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            collapsed.value = next;
        },
        reload: resubscribe,
        locate(what) {
            wanted = what;
            settleLocate();
        },
        async stop(key, title) {
            if (stopping.value.has(key)) return;
            stopping.value = new Set([...stopping.value, key]);
            try {
                const result = await remote.stop({key});
                if (result.ok) {
                    // 被拒的原因是提供方给的文字值，原样当提示的正文（它可能是别的插件目录里的文字引用）。
                    if (result.value.outcome === "rejected") notifications.notify({tone: "warning", title, message: result.value.reason ?? tasksText("stop.rejected")});
                    else if (result.value.outcome === "unknown") notifications.notify({tone: "warning", title, message: tasksText("stop.unknown")});
                } else if (result.code === "row-gone") notifications.notify({tone: "info", title, message: tasksText("stop.gone")});
                // 窗口与服务端对能不能停看法不一（行刚变）：这一行本就不该有“停止”，不弹提示，下一份行到了按钮就没了。
                else if (result.code === "not-stoppable") report(`tasks: stop ${key} refused: not stoppable`);
                else {
                    report(`tasks: stop ${key} failed: ${result.code}`);
                    notifications.notify({tone: "warning", title, message: tasksText("stop.unknown")});
                }
            } finally {
                const next = new Set(stopping.value);
                next.delete(key);
                stopping.value = next;
            }
        },
        async open(target, plugin, title) {
            // 打开的命令只认提供方自己贡献的：看命令表里的贡献方，不看 id 的前缀（id 前缀不证明归属）。
            const meta = commands.get(target.command);
            if (!meta.ok || meta.value.source !== plugin) {
                report(`tasks: open refused: ${target.command} is not contributed by ${plugin}`);
                notifications.notify({tone: "warning", title, message: tasksText("open.unavailable")});
                return;
            }
            const result = await commands.execute(target.command, target.args ?? {}, {source: "user"});
            if (!result.ok) notifications.notify({tone: "warning", title, message: result.reason});
        },
        start(signal) {
            const stop = (): void => {
                stopped = true;
                generation += 1;
                release?.();
                release = null;
            };
            // 入口在 `start` 之前就停了（插件入口在两次 `start` 之间还要等一次服务解析）：abort 已经派发过，监听不会再触发。
            if (signal.aborted) stop();
            else signal.addEventListener("abort", stop, {once: true});
        },
    };
}
