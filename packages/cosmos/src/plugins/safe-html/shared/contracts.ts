/**
 * `cosmos.safe-html` 公开合同：安全 HTML 简报校验、srcDoc 构造与外部不可信 HTML 清洗服务键。
 */

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

export const SAFE_HTML_LIMITS = {
    maxHeadlineLength: 300,
    maxSummaryLength: 600,
    maxEvidence: 30,
    maxHtmlBytes: 262_144, // 256 KiB
} as const;

export interface SafeHtmlEvidenceRef {
    readonly itemId: string;
    readonly quote: string;
    readonly sourceName: string;
}

export interface ValidatedSafeHtmlBrief {
    readonly headline: string;
    readonly summary: string;
    readonly html: string;
    readonly htmlSha256: string;
    readonly byteSize: number;
    readonly evidence: readonly SafeHtmlEvidenceRef[];
}

export type SafeHtmlFailureReason =
    | "invalid_json"
    | "invalid_schema"
    | "size_exceeded"
    | "disallowed_tag"
    | "disallowed_script"
    | "external_url"
    | "disallowed_css";

export type SafeHtmlValidationResult =
    | {readonly ok: true; readonly data: ValidatedSafeHtmlBrief}
    | {readonly ok: false; readonly reasonCode: SafeHtmlFailureReason};

export interface ValidateSafeHtmlOptions {
    /** 默认 `true`（允许交互简报内联脚本）；纯静态简报可设为 `false` 阻断 `<script>` 与 `on*` 事件属性。 */
    readonly allowInlineScripts?: boolean;
}

export type NormalizedInline =
    | {readonly type: "text"; readonly text: string}
    | {readonly type: "code"; readonly text: string}
    | {readonly type: "link"; readonly text: string; readonly url: string}
    | {readonly type: "strong"; readonly inlines: readonly NormalizedInline[]}
    | {readonly type: "emphasis"; readonly inlines: readonly NormalizedInline[]};

export type NormalizedHtmlBlock =
    | {readonly type: "paragraph"; readonly inlines: readonly NormalizedInline[]}
    | {readonly type: "heading"; readonly level: number; readonly inlines: readonly NormalizedInline[]}
    | {readonly type: "image"; readonly sourceUrl: string; readonly alt?: string}
    | {readonly type: "code"; readonly text: string}
    | {readonly type: "quote"; readonly blocks: readonly NormalizedHtmlBlock[]}
    | {readonly type: "list"; readonly ordered: boolean; readonly items: readonly {readonly inlines: readonly NormalizedInline[]}[]}
    | {readonly type: "table"; readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[]}
    | {readonly type: "divider"};

export interface NormalizedHtmlDraft {
    readonly blocks: readonly NormalizedHtmlBlock[];
    readonly contentText: string;
    readonly status: "complete" | "partial";
    readonly warnings: readonly string[];
}

export interface CosmosSafeHtmlService {
    validateBrief(raw: unknown, options?: ValidateSafeHtmlOptions): SafeHtmlValidationResult;
    buildSrcDoc(options: {readonly html: string; readonly token: string; readonly appearance?: SafeHtmlAppearance}): string;
    normalizeUntrustedHtml(html: string, baseUrl?: string): NormalizedHtmlDraft;
}

export const cosmosSafeHtmlKey: ServiceKey<CosmosSafeHtmlService> = defineServiceKey<CosmosSafeHtmlService>("cosmos.safe-html/safe-html");
