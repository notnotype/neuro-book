/**
 * 问答在开始运行之前的失败（docs/specs/story/qa.md 的 F1、F3、F8），写配置失败（F7）与写配置时发现别处改过（`config_conflict`），
 * 以及网页问答的对话正忙（`qa_busy`：这个对话已有一轮在跑，或对话、书正在删除，或服务正在停止）。改阅读位置另有两个：
 * `qa_position_fixed`（全读对话的位置不能改）与 `qa_conflict`（保存时发现对话在这期间被别处改了）。运行开始之后的
 * 失败（F2、F4）不抛出，写进记录、作为一问的结果返回。
 */

import {ProblemError, type Problem, type QaErrorCode} from "../contract/problems";

export type {QaErrorCode};

export class QaError extends ProblemError<QaErrorCode> {
    constructor(problem: Problem<QaErrorCode>, options: {cause?: unknown} = {}) {
        super(problem, options);
        this.name = "QaError";
    }
}
