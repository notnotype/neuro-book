/**
 * 模型故障眉区文案与动作判定（docs/specs/agent/conversation.md 输出 42）：覆盖登录未登/已过期、密钥缺失、模型停用一步重启用、服务商被移除，
 * 以及发话后遇到的密钥被拒（401）与额度用完。会话宿主的完整路径与动态备选模型推荐见 session-host.test.ts。
 */

import {describe, expect, it} from "bun:test";

import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import {DISMISS_FAULT_ACTION, ENABLE_MODEL_ACTION, modelNotice, runtimeModelFault} from "./model-notice";
import {agentCatalogs} from "./text";

const text = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});

const base = {
    session: true,
    failure: {code: "no-credentials", role: "deep", provider: "chat"},
    roleName: () => "深度",
    profileName: "写作",
    modelName: null,
    text,
};

describe("配置解析失败的故障眉区", () => {
    it("用 ChatGPT 登录的服务商：未登录说去登录，登录已过期用错误色说去重新登录", () => {
        expect(modelNotice({...base, providers: [{id: "chat", name: "ChatGPT", signIn: true}]})).toEqual({
            title: "ChatGPT 还没有登录",
            message: "“深度”选的模型要先登录 ChatGPT。",
            icon: "i-lucide-log-in",
            action: {id: "sign-in", label: "去登录"},
            target: {section: PROVIDERS_SECTION, focus: "chat", layer: "user"},
        });

        expect(modelNotice({...base, providers: [{id: "chat", name: "ChatGPT", signIn: true, loginState: "expired"}]})).toEqual({
            tone: "danger",
            title: "ChatGPT 登录已过期",
            message: "“深度”选的模型需要重新登录 ChatGPT。",
            icon: "i-lucide-log-in",
            action: {id: "sign-in", label: "去重新登录"},
            target: {section: PROVIDERS_SECTION, focus: "chat", layer: "user"},
        });
    });

    it("要密钥的服务商：说设置密钥", () => {
        expect(modelNotice({...base, providers: [{id: "chat", name: "KeyCo"}]})).toMatchObject({
            title: "KeyCo 还没有设置密钥",
            action: {id: "set-key", label: "设置密钥"},
        });
    });

    it("模型已停用：给出“重新启用”动作与目标引用；服务商已被删时用错误色说明已移除", () => {
        expect(modelNotice({
            ...base,
            failure: {code: "unknown-model"},
            providers: [{id: "deepseek", name: "DeepSeek"}],
            targetReference: "deepseek/deepseek-reasoner",
            lookupModel: () => ({name: "DeepSeek Reasoner", enabled: false, status: "ok"}),
        })).toEqual({
            title: "当前模型 DeepSeek Reasoner 已停用",
            message: "重新启用该模型，或在下方换用其他可用模型。",
            icon: "i-lucide-ban",
            action: {id: ENABLE_MODEL_ACTION, label: "重新启用"},
            target: {section: PROVIDERS_SECTION, focus: "deepseek", layer: "user"},
            enableReference: "deepseek/deepseek-reasoner",
        });

        expect(modelNotice({
            ...base,
            failure: {code: "unknown-model"},
            providers: [{id: "deepseek", name: "DeepSeek"}],
            targetReference: "old-relay/gpt-5",
            lookupModel: () => null,
        })).toEqual({
            tone: "danger",
            title: "服务商“old-relay”已移除",
            message: "重新选一个可用模型，或打开设置管理服务商。",
            icon: "i-lucide-circle-alert",
            action: {id: "open-settings", label: "管理服务商"},
            target: {section: PROVIDERS_SECTION, layer: "user"},
        });
    });
});

describe("发话后的运行时模型故障眉区", () => {
    it("密钥被拒（401）、登录过期与额度用完各给直白说明与一步动作；网络错误与限流不进模型故障眉区", () => {
        const providers = [
            {id: "or", name: "OpenRouter"},
            {id: "chat", name: "ChatGPT", signIn: true},
            {id: "ds", name: "DeepSeek"},
        ];
        expect(runtimeModelFault({cause: {kind: "auth", status: 401}, modelId: "or/claude-sonnet", providers, text})).toEqual({
            tone: "danger",
            title: "OpenRouter 密钥被拒（401）",
            message: "换好密钥后点“已恢复，继续”，或在下方换用其他模型。",
            icon: "i-lucide-key-round",
            action: {id: "set-key", label: "去换密钥"},
            dismissAction: {id: DISMISS_FAULT_ACTION, label: "已恢复，继续"},
            target: {section: PROVIDERS_SECTION, focus: "or", layer: "user"},
        });

        expect(runtimeModelFault({cause: {kind: "auth", status: 401}, modelId: "chat/gpt-5", providers, text})).toEqual({
            tone: "danger",
            title: "ChatGPT 登录已过期",
            message: "重新登录后点“已恢复，继续”，或在下方换用其他模型。",
            icon: "i-lucide-log-in",
            action: {id: "sign-in", label: "去重新登录"},
            dismissAction: {id: DISMISS_FAULT_ACTION, label: "已恢复，继续"},
            target: {section: PROVIDERS_SECTION, focus: "chat", layer: "user"},
        });

        expect(runtimeModelFault({cause: {kind: "quota", status: 402}, modelId: "ds/deepseek-chat", providers, text})).toEqual({
            title: "DeepSeek 额度或余额已用完",
            message: "充值后点“已恢复，继续”，或在下方换用其他模型。",
            icon: "i-lucide-gauge",
            action: {id: "check-provider", label: "去查看服务商"},
            dismissAction: {id: DISMISS_FAULT_ACTION, label: "已恢复，继续"},
            target: {section: PROVIDERS_SECTION, focus: "ds", layer: "user"},
        });

        expect(runtimeModelFault({cause: {kind: "network", status: 503}, modelId: "ds/deepseek-chat", providers, text})).toBeNull();
        expect(runtimeModelFault({cause: {kind: "rate_limit", status: 429}, modelId: "ds/deepseek-chat", providers, text})).toBeNull();
    });
});
