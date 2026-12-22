/**
 * @notnotype/nb-history 公开面。
 *
 * 用法:
 *   const history = await WorkspaceHistory.open({databasePath});
 *   await history.registerObservedWrite({kind: "agent", sessionId: "s1"}, "manuscript/ch1.md", "正文…");
 *   const inbox = await history.inbox("user-1");
 *   await history.close();
 */
export {WorkspaceHistory} from "./workspace-history";
export type {ChangeEntry, ChangeSelector, RecordContent, RecordInput} from "./workspace-history";
export type {RevertStep} from "./revert-plan";
export {FORMAT_VERSION} from "./db";
export {
    DEFAULT_HISTORY_CONFIG,
    HistoryError,
    HistoryFormatError,
    HistoryInboxMutationError,
    afterStateHash,
    beforeStateHash,
    operationPath,
} from "./types";
export type {
    DeletedFileInfo,
    FileOperation,
    HistoryConfig,
    HistoryInboxMutationErrorCode,
    InboxGroup,
    OpenOptions,
    OperationActor,
    OperationGroup,
    OperationLogEntry,
    PathPurgeReport,
    PruneReport,
    TextDiffResult,
    TimelineEntry,
    UnseenGroup,
} from "./types";
