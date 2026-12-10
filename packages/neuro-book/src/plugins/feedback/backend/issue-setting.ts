/**
 * 发送设置与前提的联动（issue-reports.md 输出 8、10、12、14、16）：服务端插件监听设置的变化，来源不分：询问页的两个按钮（经
 * `issuesContract.answerIssueSetting`）、设置页的两个选项、手改设置文件，都走同一条路，所以“在设置页改设置也算回答”不用窗口配合。
 *
 * 每次变化把现在的取值与上一次比：
 * - 变成 `never`：待发的全部标“不发送”（输出 14）；
 * - 变成 `auto`：记下同意时的报告格式版本（输出 10），并按随机延迟发一次（输出 12 的“改成自动发送”）；标“不发送”的不再发，之后新记的照常发；
 * - 变成 `auto` 或 `never`（回答了）：撤回已交出的询问（输出 10）；
 * - 变回 `null`（只有服务端在报告格式升级时这样写，输出 16）：不算回答，不撤询问、不标不发送；
 * - 前提从不成立变成成立（只会因基础统计重新打开）：设置是 `auto` 时按随机延迟发一次。
 * 之后让窗口重读状态（`changed`），让询问再判一次（设置变回没问过、基础统计变了，都可能让询问条件成立）。
 *
 * 排在一条链上、每次读现在的值：监听器与 `answerIssueSetting` 同时触发时，后到的那一次看到“没有变化”就什么也不做；
 * `answerIssueSetting` 等链走完再回应，所以窗口收到回应时联动已完成。
 */

import type {IssueService} from "./issues";

type Setting = "auto" | "never" | null;
type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface IssueSettingFollowerOptions {
    readonly service: IssueService;
    /** 发送设置此刻的取值。 */
    readonly setting: () => Setting;
    /** 前提此刻成不成立。 */
    readonly prerequisite: () => boolean;
    /** 写发送设置（用户层）；`undefined` 是清掉这一层的值（回到没问过）。交回有没有写下。 */
    readonly write: (value: Setting | undefined) => Promise<boolean>;
    /** 撤回已交出的询问。 */
    readonly withdraw: () => void;
    /** 排一次发送的随机延迟。 */
    readonly trigger: () => void;
    /** 让窗口重读发送设置与前提，并让询问再判一次。 */
    readonly changed: () => void;
    readonly warn: Warn;
}

export class IssueSettingFollower {
    readonly #options: IssueSettingFollowerOptions;
    #chain: Promise<void> = Promise.resolve();
    #setting: Setting;
    #ready: boolean;

    constructor(options: IssueSettingFollowerOptions) {
        this.#options = options;
        this.#setting = options.setting();
        this.#ready = options.prerequisite();
    }

    /**
     * 启动：报告格式升级时（输出 16）把设置清回没问过；之后以现在的取值为基准。清设置之前先清同意的记录：中途退出时留下的是
     * “设置是自动发送、没有同意记录”，下次启动照样判为过期，会收敛。
     */
    async start(): Promise<void> {
        await this.#serial(async () => {
            if (this.#options.setting() === "auto" && (await this.#options.service.revokeStaleConsent())) {
                if (!(await this.#options.write(undefined))) this.#options.warn("feedback.issue-setting-unwritable", "the send setting could not be reset after the report format changed");
            }
            this.#setting = this.#options.setting();
            this.#ready = this.#options.prerequisite();
        });
    }

    /** 设置或前提可能变了：按现在的值联动一次。交回的 Promise 在联动完成之后 resolve。 */
    follow(): Promise<void> {
        return this.#serial(() => this.#step());
    }

    /** 等已排下的联动走完（停止时）。 */
    settled(): Promise<void> {
        return this.#chain;
    }

    #serial(task: () => Promise<void>): Promise<void> {
        const run = this.#chain.then(task);
        this.#chain = run.catch((error: unknown) => {
            this.#options.warn("feedback.issue-setting-failed", "following the send setting failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        });
        return this.#chain;
    }

    async #step(): Promise<void> {
        const {service, withdraw, trigger, changed} = this.#options;
        const setting = this.#options.setting();
        const ready = this.#options.prerequisite();
        const previous = this.#setting;
        const wasReady = this.#ready;
        this.#setting = setting;
        this.#ready = ready;
        if (setting === previous && ready === wasReady) return;

        if (setting !== previous) {
            if (setting === "never") await service.markNever();
            if (setting === "auto") await service.recordConsent();
            if (setting !== null) withdraw();
        }
        if (setting === "auto" && (previous !== "auto" || (ready && !wasReady))) trigger();
        changed();
    }
}
