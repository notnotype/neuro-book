/**
 * 原生 TypeScript 有界循环组合子（替代自定义 JSON 谓词 DSL）：
 * 在确定性重放账本之上执行受硬上限保护的有界迭代，支持早停收敛、硬门/质量退化自动回退至上一合规快照与未收敛标记。
 */

export type BoundedLoopStopReason =
    | "zero_rounds"
    | "converged"
    | "regressed_rolled_back"
    | "max_rounds_reached";

export interface BoundedLoopRoundOutcome<TSnapshot, TReport> {
    readonly snapshot: TSnapshot;
    readonly report: TReport;
    /** 当前轮产出的快照已经满足收敛条件，立即早停并采用该快照。 */
    readonly converged: boolean;
    /** 当前轮快照相对上一合规快照发生硬门失败、新违规或无进展振荡，自动回退推荐指针至上一合规快照并终止循环。 */
    readonly regressed?: boolean;
    /** 若需进入下一轮，给图谱 `loop_back` 回边展示的简短原因标签（如“回修第 1/2 轮 · 2 处硬伤”或“Tick 2 → 3”）。 */
    readonly loopBackLabel?: string;
}

export interface BoundedLoopRoundRecord<TSnapshot, TReport> {
    readonly round: number;
    readonly snapshot: TSnapshot;
    readonly report: TReport;
    readonly converged: boolean;
    readonly regressed: boolean;
    readonly loopBackLabel?: string;
}

export interface BoundedLoopResult<TSnapshot, TReport> {
    /** 最终推荐采用的合规快照（若发生退化回退，指向回退后的上一合规快照）。 */
    readonly activeSnapshot: TSnapshot;
    readonly roundsExecuted: number;
    readonly stopReason: BoundedLoopStopReason;
    readonly history: readonly BoundedLoopRoundRecord<TSnapshot, TReport>[];
}

export interface BoundedLoopOptions<TSnapshot, TReport> {
    readonly initialSnapshot: TSnapshot;
    /** 本次请求配置的最大轮数（`0..hardCap`）。 */
    readonly maxRounds: number;
    /** 领域硬上限（例如写作精修固定 `hardCap = 2`）；`maxRounds > hardCap` 或非法整数时直接拒绝。 */
    readonly hardCap: number;
    readonly signal?: AbortSignal;
    readonly executeRound: (input: {
        readonly round: number;
        readonly currentSnapshot: TSnapshot;
    }) => Promise<BoundedLoopRoundOutcome<TSnapshot, TReport>>;
    /** 每轮开始前触发（可用于向宿主活态图谱注入真实 `round` 边界）。 */
    readonly onRoundStart?: (event: {
        readonly round: number;
        readonly maxRounds: number;
        readonly currentSnapshot: TSnapshot;
    }) => void | Promise<void>;
    /** 每轮结束并判定是否回环或退化回退后触发。 */
    readonly onRoundEnd?: (event: {
        readonly round: number;
        readonly maxRounds: number;
        readonly record: BoundedLoopRoundRecord<TSnapshot, TReport>;
        readonly willLoopBack: boolean;
        readonly loopBackLabel?: string;
    }) => void | Promise<void>;
    /** 整个循环退出前触发（汇报最终 `stopReason` 与激活快照）。 */
    readonly onLoopExit?: (event: {
        readonly stopReason: BoundedLoopStopReason;
        readonly roundsExecuted: number;
        readonly activeSnapshot: TSnapshot;
    }) => void | Promise<void>;
}

export async function runBoundedLoop<TSnapshot, TReport>(
    options: BoundedLoopOptions<TSnapshot, TReport>,
): Promise<BoundedLoopResult<TSnapshot, TReport>> {
    const {
        initialSnapshot,
        maxRounds,
        hardCap,
        signal,
        executeRound,
        onRoundStart,
        onRoundEnd,
        onLoopExit,
    } = options;
    if (!Number.isSafeInteger(hardCap) || hardCap < 1) {
        throw new RangeError(`hardCap must be a positive integer, got ${String(hardCap)}.`);
    }
    if (!Number.isSafeInteger(maxRounds) || maxRounds < 0 || maxRounds > hardCap) {
        throw new RangeError(`maxRounds must be an integer in [0, ${String(hardCap)}], got ${String(maxRounds)}.`);
    }
    if (maxRounds === 0) {
        await onLoopExit?.({
            stopReason: "zero_rounds",
            roundsExecuted: 0,
            activeSnapshot: initialSnapshot,
        });
        return {
            activeSnapshot: initialSnapshot,
            roundsExecuted: 0,
            stopReason: "zero_rounds",
            history: [],
        };
    }

    let bestCompliantSnapshot = initialSnapshot;
    const history: BoundedLoopRoundRecord<TSnapshot, TReport>[] = [];

    for (let round = 1; round <= maxRounds; round++) {
        signal?.throwIfAborted();
        await onRoundStart?.({
            round,
            maxRounds,
            currentSnapshot: bestCompliantSnapshot,
        });
        const outcome = await executeRound({
            round,
            currentSnapshot: bestCompliantSnapshot,
        });
        const regressed = outcome.regressed === true;
        const converged = outcome.converged && !regressed;
        const willLoopBack = !regressed && !converged && round < maxRounds;
        const record: BoundedLoopRoundRecord<TSnapshot, TReport> = {
            round,
            snapshot: outcome.snapshot,
            report: outcome.report,
            converged,
            regressed,
            ...(outcome.loopBackLabel === undefined ? {} : {loopBackLabel: outcome.loopBackLabel}),
        };
        history.push(record);
        await onRoundEnd?.({
            round,
            maxRounds,
            record,
            willLoopBack,
            ...(outcome.loopBackLabel === undefined ? {} : {loopBackLabel: outcome.loopBackLabel}),
        });
        if (regressed) {
            await onLoopExit?.({
                stopReason: "regressed_rolled_back",
                roundsExecuted: round,
                activeSnapshot: bestCompliantSnapshot,
            });
            return {
                activeSnapshot: bestCompliantSnapshot,
                roundsExecuted: round,
                stopReason: "regressed_rolled_back",
                history,
            };
        }
        bestCompliantSnapshot = outcome.snapshot;
        if (converged) {
            await onLoopExit?.({
                stopReason: "converged",
                roundsExecuted: round,
                activeSnapshot: bestCompliantSnapshot,
            });
            return {
                activeSnapshot: bestCompliantSnapshot,
                roundsExecuted: round,
                stopReason: "converged",
                history,
            };
        }
    }

    await onLoopExit?.({
        stopReason: "max_rounds_reached",
        roundsExecuted: maxRounds,
        activeSnapshot: bestCompliantSnapshot,
    });
    return {
        activeSnapshot: bestCompliantSnapshot,
        roundsExecuted: maxRounds,
        stopReason: "max_rounds_reached",
        history,
    };
}
