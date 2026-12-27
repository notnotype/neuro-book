/**
 * 数据源提供方运行时契约重导出与内部诊断条目定义。
 * 公开契约集中在 `../contracts/provider.ts`，以便 `@notnotype/nb-plugin-sdk/radar` 零后端依赖打包类型。
 */

export {toSourceDeclaration} from "../contracts";
export type {
    FetchChapterOptions,
    FetchedBookReviewsBundle,
    FetchedChapterCommentsBundle,
    ProviderBudget,
    ProviderContext,
    ProviderContext as RadarProviderContext,
    RadarCdpPageExecutor,
    RadarCdpPageSession,
    RadarCdpWithPageOptions,
    RadarHttpExecutor,
    RadarHttpRequestInit,
    RadarHttpResult,
    RadarSourceProvider,
    RawParagraphCommentBundleInput,
} from "../contracts";

export interface RadarDiagnosticEntry {
    readonly level: "info" | "warn";
    readonly event: string;
    readonly message: string;
    readonly data: Readonly<Record<string, unknown>>;
}
