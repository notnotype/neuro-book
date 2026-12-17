/**
 * 开箱引导与研究机器人的调用。它们与“首页数据从哪来”无关：后端装了就能用，没装时抛 `RouteMissingError`，
 * 界面显示“还没装上”。
 */

import type {ApiRequest} from "./http";

export type OnboardingStepStatus = "ok" | "skipped" | "failed";

export interface OnboardingStatus {
    readonly stage1: {readonly done: boolean};
    readonly stage2: {readonly done: boolean};
    readonly profile: {readonly domains: readonly string[]; readonly sourceTypes: readonly string[]; readonly microApps: readonly string[]};
    readonly credentials: {
        readonly model: {readonly configured: boolean; readonly hasKey: boolean; readonly modelId: string | null};
        readonly qq: {readonly baseUrl: string; readonly hasToken: boolean};
    };
}

export interface OnboardingStage1 {
    readonly profile: {readonly domains: string[]; readonly sourceTypes: Array<"rss" | "qq">; readonly microApps: Array<"vocab">};
    readonly model?: {readonly baseUrl: string; readonly modelId: string; readonly apiKey?: string; readonly keyless?: boolean};
    readonly qq?: {readonly baseUrl?: string; readonly token?: string};
}

export interface OnboardingRunLog {
    readonly steps: ReadonlyArray<{
        readonly id: string;
        readonly title: string;
        readonly status: OnboardingStepStatus;
        readonly detail: string;
        readonly items: ReadonlyArray<{readonly label: string; readonly status: OnboardingStepStatus; readonly note: string}>;
    }>;
}

export interface ResearchToolTrace {
    readonly tool: string;
    readonly status: "ok" | "error";
    readonly summary: string;
}

export interface ResearchAnswer {
    readonly sessionId: string;
    readonly text: string;
    readonly tools: ReadonlyArray<ResearchToolTrace>;
}

export interface CosmosServices {
    readonly onboardingStatus: () => Promise<OnboardingStatus>;
    readonly onboardingSave: (input: OnboardingStage1) => Promise<OnboardingStatus>;
    readonly onboardingRun: () => Promise<OnboardingRunLog>;
    readonly researchChat: (message: string, sessionId?: string) => Promise<ResearchAnswer>;
}

export function createCosmosServices(request: ApiRequest): CosmosServices {
    return {
        onboardingStatus: () => request("GET", "/api/cosmos.onboarding/status"),
        onboardingSave: (input) => request("POST", "/api/cosmos.onboarding/stage1", input),
        onboardingRun: () => request("POST", "/api/cosmos.onboarding/stage2", {}),
        researchChat: (message, sessionId) => request("POST", "/api/cosmos.research-bot/chat", sessionId === undefined ? {message} : {message, sessionId}),
    };
}
