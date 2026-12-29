/** 外部引擎（Codex 与 Antigravity）全貌的样本：Lab 场景与组件测试共用。时刻都相对固定的 `AT`，画面不随日子变。 */

import type {CodexOverview} from "../../shared/external-chats";

const AT = Date.UTC(2026, 11, 24, 6, 30);
const HOUR = 3_600_000;

export type CodexSample =
    | "ready"
    | "logged-out"
    | "not-installed"
    | "invalid-path"
    | "start-failed"
    | "usage-failed"
    | "api-key"
    | "no-limits"
    | "full"
    | "several"
    | "antigravity-ready"
    | "antigravity-logged-out"
    | "antigravity-gcp"
    | "antigravity-usage-failed";

const READY: CodexOverview = {
    executable: "/usr/local/bin/codex",
    version: "0.166.0",
    failure: null,
    account: {kind: "chatgpt", email: "writer@example.com", plan: "plus"},
    catalog: {
        models: [
            {id: "gpt-6-luna", name: "GPT-6 Luna", supportsImages: true, efforts: ["low", "medium", "high", "xhigh", "max"], defaultEffort: "medium", isDefault: true},
            {id: "gpt-6-sol", name: "GPT-6 Sol", supportsImages: true, efforts: ["medium", "high"], defaultEffort: "high", isDefault: false},
            {id: "gpt-6-mini", name: "GPT-6 Mini", supportsImages: false, efforts: [], defaultEffort: null, isDefault: false},
        ],
        configured: {model: null, effort: null},
    },
    usage: {state: "ready", limits: [{name: null, windows: [{minutes: 300, usedPercent: 42, resetsAt: AT + 2.5 * HOUR}, {minutes: 10_080, usedPercent: 86, resetsAt: AT + 76 * HOUR}]}]},
    at: AT,
};

const ANTIGRAVITY_READY: CodexOverview = {
    executable: "/usr/local/bin/agy",
    version: "1.6.4",
    failure: null,
    account: {kind: "google", email: "author@example.com", plan: "Google AI Ultra"},
    catalog: {
        models: [
            {id: "gemini-4-neon", name: "Gemini Neon", supportsImages: true, efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high", isDefault: true},
            {id: "gemini-4-carbon", name: "Gemini Carbon", supportsImages: true, efforts: ["low", "medium", "high"], defaultEffort: "medium", isDefault: false},
            {id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)", supportsImages: false, efforts: [], defaultEffort: null, isDefault: false},
            {id: "claude-opus-5-5", name: "Claude Opus 5.5", supportsImages: true, efforts: ["low", "medium", "high"], defaultEffort: "high", isDefault: false},
        ],
        configured: {model: null, effort: null},
    },
    usage: {
        state: "ready",
        limits: [
            {name: "Gemini Models", windows: [{minutes: 300, usedPercent: 31, resetsAt: AT + 2 * HOUR}, {minutes: 10_080, usedPercent: 72, resetsAt: AT + 68 * HOUR}]},
            {name: "Claude and GPT models", windows: [{minutes: 300, usedPercent: 18, resetsAt: AT + 4 * HOUR}, {minutes: 10_080, usedPercent: 40, resetsAt: AT + 120 * HOUR}]},
        ],
    },
    at: AT,
};

const unusable = (base: CodexOverview, patch: Partial<CodexOverview>): CodexOverview => ({
    ...base,
    account: null,
    catalog: {models: [], configured: {model: null, effort: null}},
    usage: {state: "none"},
    ...patch,
});

/** 场景里时刻的写法：月日时分。 */
export const sampleMoment = (at: number): string => new Intl.DateTimeFormat("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}).format(at);

export function codexOverviewSample(sample: CodexSample = "ready"): CodexOverview {
    switch (sample) {
        case "ready": return READY;
        case "logged-out": return unusable(READY, {failure: {code: "not-logged-in"}});
        case "not-installed": return unusable(READY, {executable: null, version: null, failure: {code: "not-installed"}});
        case "invalid-path": return unusable(READY, {executable: null, version: null, failure: {code: "invalid-path"}});
        case "start-failed": return unusable(READY, {version: null, failure: {code: "start-failed"}});
        case "usage-failed": return {...READY, usage: {state: "failed", detail: "timeout"}};
        case "api-key": return {...READY, account: {kind: "api-key", email: null, plan: null}, usage: {state: "none"}};
        case "no-limits": return {...READY, usage: {state: "none"}};
        case "full": return {...READY, usage: {state: "ready", limits: [{name: null, windows: [{minutes: 300, usedPercent: 100, resetsAt: AT + 0.4 * HOUR}, {minutes: 10_080, usedPercent: 64, resetsAt: AT + 76 * HOUR}]}]}};
        case "several": return {...READY, usage: {state: "ready", limits: [
            {name: null, windows: [{minutes: 43_200, usedPercent: 7, resetsAt: AT + 500 * HOUR}]},
            {name: "GPT-6-Codex-Spark", windows: [{minutes: 300, usedPercent: 0, resetsAt: null}, {minutes: 10_080, usedPercent: 12, resetsAt: AT + 90 * HOUR}]},
        ]}};
        case "antigravity-ready": return ANTIGRAVITY_READY;
        case "antigravity-logged-out": return unusable(ANTIGRAVITY_READY, {failure: {code: "not-logged-in"}});
        case "antigravity-gcp": return {...ANTIGRAVITY_READY, account: {kind: "gcp", email: null, plan: null}, usage: {state: "none"}};
        case "antigravity-usage-failed": return {...ANTIGRAVITY_READY, usage: {state: "failed", detail: "timeout"}};
    }
}
