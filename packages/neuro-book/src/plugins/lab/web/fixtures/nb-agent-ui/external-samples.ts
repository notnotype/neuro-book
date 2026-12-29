/**
 * 选模型浮层里“外部 Agent”一块的样本（docs/specs/agent/external-sessions.md“选模型”）：引擎的样子是假的，分组、原因与模型行由产品的
 * `external-models.ts` 算，文案取产品目录，画面与主应用一致。
 */

import type {ComposerEffortView, ComposerGroupView, ComposerModelView} from "@notnotype/nb-agent-ui";

import type {CodexOverview} from "nbook/plugins/agent/shared/external-chats";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import {externalEffort, externalGroups, externalModels} from "nbook/plugins/agent/web/external-models";
import type {ExternalEngine, ExternalTexts} from "nbook/plugins/agent/web/external-models";
import {codexOverviewSample} from "nbook/plugins/agent/web/lab/codex-samples";
import type {CodexSample} from "nbook/plugins/agent/web/lab/codex-samples";

export type SampleLocale = "zh-CN" | "en-US";
const NOW = Date.UTC(2026, 11, 24, 6, 30);

export function externalTexts(locale: SampleLocale): ExternalTexts {
    return {
        say: (key, params = {}) => {
            const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], agentCatalogs.catalogs[locale]);
            return String(found ?? key).replace(/\{\{(\w+)\}\}/gu, (_, name: string) => String((params as Record<string, unknown>)[name] ?? ""));
        },
        formatTime: () => "16:40",
        now: () => NOW,
    };
}

export function sampleEngine(runtime: ExternalEngine["runtime"], sample: CodexSample | null, patch: Partial<ExternalEngine> = {}): ExternalEngine {
    const overview: CodexOverview | null = sample === null ? null : codexOverviewSample(sample);
    return {
        runtime, name: runtime === "codex" ? "Codex" : "Antigravity", enabled: true, failure: overview?.failure ?? null, catalog: overview?.catalog ?? null, overview,
        loading: false, loggingIn: false, installing: false, overrides: {}, ...patch,
    };
}

export const READY_ENGINES: readonly ExternalEngine[] = [sampleEngine("codex", "ready"), sampleEngine("antigravity", "antigravity-ready")];

/** 已经说过话的对话里，另一边的行标“要新开一场”。 */
export const lockModels = (models: readonly ComposerModelView[], locale: SampleLocale, side: "builtin" | "external"): ComposerModelView[] => (
    models.map((model) => (model.key.startsWith("external:") === (side === "external") ? {...model, locked: externalTexts(locale).say("externalChats.picker.needsNewChat")} : model))
);
export const externalParts = (engines: readonly ExternalEngine[], locale: SampleLocale = "zh-CN"): {readonly groups: ComposerGroupView[]; readonly models: ComposerModelView[]} => ({
    groups: externalGroups(engines, externalTexts(locale)),
    models: externalModels(engines, externalTexts(locale)),
});
export const codexEffort = (effort: string): ComposerEffortView => externalEffort(READY_ENGINES[0]!, {model: "gpt-6-luna", effort}, effort);
