/** 会话视图交给 `SessionsFrame` 的状态（`view-host.ts` 从会话列表折出来）。 */

import type {SessionListStatus, SessionScope} from "./session-list";

export interface SessionsViewState {
    readonly scope: SessionScope;
    /** 有会话来源（装着 Agent）：没有时只有空态的句子、没有按钮。 */
    readonly available: boolean;
    /** 列表里的会话数。 */
    readonly count: number;
    readonly status: SessionListStatus;
    readonly context: "initial" | "search" | "more";
    /** 当前查询下的总数。 */
    readonly total: number;
    readonly hasMore: boolean;
    /** “全部”拿到过结果。 */
    readonly settled: boolean;
    readonly query: string;
    /** 行尾相对时间的“现在”。 */
    readonly now: number;
}
