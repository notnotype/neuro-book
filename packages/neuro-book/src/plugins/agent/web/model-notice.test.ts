/**
 * 模型用不了时的提示卡（docs/specs/agent/conversation.md 输出 42）：没有凭据的服务商分两种，要密钥的说设置密钥，用 ChatGPT 登录的说登录。
 * 会话宿主里的整条路径（出卡、按按钮打开设置）在 session-host.test.ts；这里只核对两种服务商的卡面。
 */

import {describe, expect, it} from "bun:test";

import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import {modelNotice} from "./model-notice";
import {agentCatalogs} from "./text";

const base = {
    session: true,
    failure: {code: "no-credentials", role: "deep", provider: "chat"},
    roleName: () => "深度",
    profileName: "写作",
    modelName: null,
    text: testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}),
};

describe("没有凭据的提示卡", () => {
    it("用 ChatGPT 登录的服务商：卡上说登录，按钮去服务商页的这一家", () => {
        expect(modelNotice({...base, providers: [{id: "chat", name: "ChatGPT", signIn: true}]})).toEqual({
            title: "ChatGPT 还没有登录",
            message: "“深度”角色绑定的模型要先登录 ChatGPT。",
            icon: "i-lucide-log-in",
            action: {id: "sign-in", label: "去登录"},
            target: {section: PROVIDERS_SECTION, focus: "chat", layer: "user"},
        });
    });

    it("要密钥的服务商：卡上说设置密钥", () => {
        expect(modelNotice({...base, providers: [{id: "chat", name: "KeyCo"}]})).toMatchObject({
            title: "KeyCo 还没有设置密钥",
            action: {id: "set-key", label: "设置密钥"},
        });
    });
});
