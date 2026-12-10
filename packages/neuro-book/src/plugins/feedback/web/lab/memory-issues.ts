/**
 * 内存里的问题报告来源：实现窗口调服务端的窄接口（`../issues.ts` 的 `IssuesApi`），语义对着 `backend/issues.ts` 与 `backend/issue-setting.ts`
 * 写：列表从新到旧；回答“不发送”时待发的全部标“不发送”；列表、发送设置或前提变了都推 `changed`（带整份列表）。Lab 场景与 dom 测试共用：
 * 一份实例可以接几个 `IssuesStore`，像几个窗口连着同一个服务端，回答一处另一处随之更新。
 * `reconnect` 模拟断线重连（事件不补发，订阅者靠 `resync` 重读）。
 */

import type {IssueBlocked, IssueList, IssueSettingStatus, IssueView} from "../../shared/issues";
import type {IssuesApi, IssuesListener} from "../issues";

export interface MemoryIssuesSeed {
    /** 从旧到新的报告（记下的先后）；`list()` 交回时倒过来。 */
    readonly reports?: readonly IssueView[];
    readonly setting?: "auto" | "never" | null;
    readonly blocked?: IssueBlocked | null;
}

export interface MemoryIssues extends IssuesApi {
    /** 现在的发送设置与前提（只读；改它走下面的方法）。 */
    readonly current: IssueSettingStatus;
    /** 现在的报告，从旧到新。 */
    readonly stored: readonly IssueView[];
    readonly stats: {
        /** 累计订阅过几次。 */
        subscriptions: number;
        /** 现在还在订阅的个数。 */
        active: number;
        /** 写发送设置的次数（`answer` 与 `setSetting`）。 */
        settingWrites: number;
    };
    /** 记下一份新报告，状态按此刻的发送设置：不发送时直接是“不发送”（`backend/issues.ts` 的 `record`）。 */
    record(report: IssueView): void;
    /** 像设置页或手改设置文件那样改发送设置（来源不分，同 `answer`）。 */
    setSetting(value: "auto" | "never" | null): void;
    /** 前提变了（基础统计关了等）。 */
    setBlocked(blocked: IssueBlocked | null): void;
    /** 对所有订阅者发 `resync`：断线重连之后的通知。 */
    reconnect(): void;
    /** 接下来的读与写失败；`false` 恢复。 */
    failCalls(failing: boolean): void;
    failSubscribe(failing: boolean): void;
    /** 暂停读（列表与状态）：读的调用不回应，直到交回的函数被调用；Lab 用它摆“读取中”。 */
    holdReads(): () => void;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createMemoryIssues(seed: MemoryIssuesSeed = {}): MemoryIssues {
    let reports: IssueView[] = [...(seed.reports ?? [])];
    const status: {setting: "auto" | "never" | null; blocked: IssueBlocked | null} = {setting: seed.setting ?? null, blocked: seed.blocked ?? null};
    const listeners = new Set<IssuesListener>();
    const stats = {subscriptions: 0, active: 0, settingWrites: 0};
    let failing = false;
    let failingSubscribe = false;
    let gate: Promise<void> | null = null;

    const listOf = (): IssueList => clone({reports: [...reports].reverse()});
    const emit = (): void => {
        for (const listener of listeners) listener.changed(listOf());
    };
    const guard = (): void => {
        if (failing) throw new Error("disconnected");
    };
    /** 回答与设置页改设置同一条路（`backend/issue-setting.ts`）：改成不发送时待发的全部标“不发送”。 */
    const write = (value: "auto" | "never" | null): boolean => {
        if (status.setting === value) return false;
        status.setting = value;
        stats.settingWrites += 1;
        if (value === "never") reports = reports.map((report) => (report.status === "pending" ? {...report, status: "never"} : report));
        emit();
        return true;
    };

    return {
        get current() {
            return {setting: status.setting, blocked: status.blocked};
        },
        get stored() {
            return reports;
        },
        stats,
        list: async () => {
            await gate;
            guard();
            return listOf();
        },
        status: async () => {
            await gate;
            guard();
            return {setting: status.setting, blocked: status.blocked};
        },
        remove: async (reportId) => {
            guard();
            const before = reports.length;
            reports = reports.filter((report) => report.reportId !== reportId);
            if (reports.length === before) return false;
            emit();
            return true;
        },
        clear: async () => {
            guard();
            const removed = reports.length;
            reports = [];
            if (removed > 0) emit();
            return removed;
        },
        answer: async (value) => {
            guard();
            // 写下之后才回应，所以窗口收到回应时联动已完成；前提不成立时服务端照样写（窗口把两个按钮停用，不会走到这里）。
            write(value);
            return true;
        },
        subscribe: async (listener) => {
            if (failingSubscribe) throw new Error("disconnected");
            listeners.add(listener);
            stats.subscriptions += 1;
            stats.active += 1;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                listeners.delete(listener);
                stats.active -= 1;
            };
        },
        record: (report) => {
            reports = [...reports, status.setting === "never" && report.status === "pending" ? {...report, status: "never"} : report];
            emit();
        },
        setSetting: (value) => {
            write(value);
        },
        setBlocked: (blocked) => {
            status.blocked = blocked;
            emit();
        },
        reconnect: () => {
            for (const listener of listeners) listener.resync();
        },
        failCalls: (value) => {
            failing = value;
        },
        failSubscribe: (value) => {
            failingSubscribe = value;
        },
        holdReads: () => {
            let release!: () => void;
            gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            return () => {
                gate = null;
                release();
            };
        },
    };
}

/** 一份报告的视图，没写的字段取缺省（环境同窗口样本的五项）。 */
export function issueView(reportId: string, patch: Partial<IssueView> = {}): IssueView {
    return {
        reportId,
        at: 0,
        tool: "other",
        issue: "",
        environment: {appVersion: "0.19.2", channel: "canary", form: "desktop", os: "linux", locale: "zh-CN"},
        profile: "nbook.agent.main",
        status: "pending",
        redactionFailed: false,
        ...patch,
    };
}
