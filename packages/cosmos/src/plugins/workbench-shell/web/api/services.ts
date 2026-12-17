/**
 * 开箱引导与研究机器人的调用。它们与“首页数据从哪来”无关：后端装了就能用，没装时抛 `RouteMissingError`，
 * 界面显示“还没装上”。
 */

import type {OnboardingStatus, Stage1Input, Stage2Log, StepStatus} from "cosmos/plugins/onboarding/shared/contracts";
import type {ResearchChatResult, ResearchToolTrace} from "cosmos/plugins/research-bot/shared/contracts";

import type {ApiRequest} from "./http";

export type {OnboardingStatus, ResearchToolTrace, Stage1Input};
export type OnboardingRunLog = Stage2Log;
export type OnboardingStepStatus = StepStatus;
export type ResearchAnswer = Extract<ResearchChatResult, {readonly ok: true}>;

export interface CosmosServices {
    readonly onboardingStatus: () => Promise<OnboardingStatus>;
    readonly onboardingSave: (input: Stage1Input) => Promise<OnboardingStatus>;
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
