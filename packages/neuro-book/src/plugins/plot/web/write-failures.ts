/** 失败码到文案键的对照。单独一个文件：`write-queue.ts` 用到页面元素，不带 DOM 类型的一侧（测试、共用计算）只要这张表。 */

/** 写入被拒时常碰到的几种，写成作者看得懂、知道下一步做什么的一句。 */
export const FAILURE_TEXTS = {
    "version-conflict": "writeFailure.changed",
    "baseline-conflict": "writeFailure.changed",
    "value-conflict": "writeFailure.changed",
    "element-missing": "writeFailure.changed",
    "author-source-required": "writeFailure.confirmAgain",
    "not-found": "writeFailure.gone",
    "element-from-change": "writeFailure.fromChange",
    "write-failed": "writeFailure.notWritten",
    "world-locked": "writeFailure.locked",
    "world-read-only": "writeFailure.readOnly",
    busy: "writeFailure.busy",
    unavailable: "writeFailure.offline",
    disconnected: "writeFailure.offline",
    "external-failed": "writeFailure.offline",
    "unknown-outcome": "writeFailure.unknown",
    "write-unknown": "writeFailure.unknown",
} as const;

/** 整次写入没通过检查（`validation-failed`）时，逐条问题里的码。只列作者自己做得到什么的几种。 */
export const PROBLEM_TEXTS = {
    "quote-not-found": "writeFailure.quoteGone",
    "basis-mismatch": "writeFailure.quoteGone",
    "number-without-basis": "writeFailure.quoteGone",
    "entry-missing": "writeFailure.entryGone",
    "ref-invalid": "writeFailure.entryGone",
    "unknown-field": "writeFailure.fieldGone",
    "component-disabled": "writeFailure.fieldGone",
    "type-mismatch": "writeFailure.outOfRange",
    "constraint-violated": "writeFailure.outOfRange",
    "number-out-of-range": "writeFailure.outOfRange",
} as const;
