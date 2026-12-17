/**
 * 开箱引导与研究机器人的调用。它们与“首页数据从哪来”无关：后端装了就能用，没装时抛 `RouteMissingError`，
 * 界面显示“还没装上”。
 */

import type {OnboardingStatus, Stage2Log, StepStatus} from "cosmos/plugins/onboarding/shared/contracts";
import type {ResearchChatResult, ResearchToolTrace} from "cosmos/plugins/research-bot/shared/contracts";

import type {ApiRequest} from "./http";

export type {OnboardingStatus, ResearchToolTrace};
/** 合同里的 `Stage1Input` 把两个枚举数组的元素推成了 `never`，这里写请求体实际要的形状。 */
export interface OnboardingStage1 {
    readonly profile: {readonly domains: string[]; readonly sourceTypes: Array<"rss" | "qq">; readonly microApps: Array<"vocab">};
    readonly model?: {readonly baseUrl: string; readonly modelId: string; readonly apiKey?: string; readonly keyless?: boolean};
    readonly qq?: {readonly baseUrl?: string; readonly token?: string};
}
export type OnboardingRunLog = Stage2Log;
export type OnboardingStepStatus = StepStatus;
export type ResearchAnswer = Extract<ResearchChatResult, {readonly ok: true}>;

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
