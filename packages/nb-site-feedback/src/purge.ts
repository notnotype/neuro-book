/**
 * 定时任务 `purge`（docs/specs/site/feedback.md 输入一节、输出 5、9、11、14 与副作用一节“不留在库文件里”）。
 *
 * 一轮的步骤：
 * 1. 三个限流器按时间清空：没有新请求时，上一个窗口的来源地址也按时离开内存（输出 11）。
 * 2. 逐份问卷删到期的逐份答卷（结束时刻之后满保留天数），按批删，每批一条语句（自己是一个事务）、批间让出；删完一份就记下
 *    删除的时刻。汇总与整份的份数不动（输出 9）。
 * 3. 在事务之外做截断式检查点：删掉的内容经 `secure_delete` 从库文件的页里抹掉，插入时的 WAL 帧里还有，截断才清掉
 *    （同统计模块 `purge.ts`）。每一轮都做，哪怕没有要删的：问卷与单份答卷的删除（输出 5、14）也靠这一步清 WAL。
 *    有读者拿着旧快照时做不完，记一行 warn，下一轮再做。
 *
 * 每批之前看模块的“正在关闭”标志，置位就收手。
 */

import type {Database} from "bun:sqlite";

import type {FeedbackLog} from "./log";
import {isDbUnavailable, type FeedbackStore} from "./store";

/** `purge` 的间隔；固定，不做成配置（site.feedback 输入一节：每 10 分钟一次）。 */
export const PURGE_INTERVAL_MS = 600_000;

/** 一批至多删这么多份答卷；依据同统计模块的 `PURGE_BATCH_ROWS`。 */
export const PURGE_BATCH_ROWS = 500;

export interface PurgeOptions {
    readonly db: Database;
    readonly store: FeedbackStore;
    readonly limiters: readonly {sweep(): void}[];
    readonly clock: {now(): number};
    readonly retentionDays: number;
    readonly log: FeedbackLog;
    readonly closing: () => boolean;
}

function yieldToEventLoop(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

export function createPurge(options: PurgeOptions): () => Promise<void> {
    const {db, store, log, closing} = options;
    const checkpoint = db.query<{busy: number}, []>("PRAGMA wal_checkpoint(TRUNCATE)");

    const truncateWal = (): void => {
        try {
            if ((checkpoint.get()?.busy ?? 0) === 0) return;
            log.warn("feedback.checkpoint_busy", "WAL could not be truncated while a reader holds an older snapshot; retrying at the next purge");
        } catch (error) {
            if (!isDbUnavailable(error)) throw error;
            log.warn("feedback.checkpoint_busy", "WAL could not be truncated; retrying at the next purge", {dbCode: error.code ?? "unknown"});
        }
    };

    return async () => {
        for (const limiter of options.limiters) limiter.sweep();
        try {
            for (const survey of store.expired(options.clock.now(), options.retentionDays)) {
                for (;;) {
                    if (closing()) return;
                    if (store.purgeBatch(survey.id, PURGE_BATCH_ROWS) === 0) break;
                    await yieldToEventLoop();
                }
                if (closing()) return;
                store.markResponsesDeleted(survey.id, options.clock.now());
            }
        } finally {
            // 前面的批提交过、后面出错时也清 WAL：删掉的行已经查不到了，插入时的帧不能等到错误消失的那一轮才清。
            // 正在关闭时不做：强制停止时入口不等 `close()` 就关库。
            if (!closing()) truncateWal();
        }
    };
}
