/** 选模型浮层“外部 Agent”一块的数据（docs/specs/agent/external-sessions.md“选模型”）。 */

import {describe, expect, test} from "bun:test";

import type {TextResolver} from "nbook/shared/localized-text";

import type {CodexCatalog, CodexOverview} from "../shared/external-chats";
import {engineConnected, engineNotice, externalAgentRow, externalEffort, externalGroups, externalModelKey, externalModels, parseExternalModelKey} from "./external-models";
import type {ExternalEngine, ExternalTexts} from "./external-models";

const NOW = 1_000_000;
const texts: ExternalTexts = {say: (key) => key, formatTime: String, now: () => NOW};
const catalog: CodexCatalog = {
    models: [
        {id: "big", name: "Big", efforts: ["none", "low", "high"], defaultEffort: "low", isDefault: true, supportsImages: true},
        {id: "plain", name: "Plain", efforts: [], defaultEffort: null, isDefault: false, supportsImages: false},
    ],
    configured: {model: null, effort: null},
};
const window = (usedPercent: number, resetsAt: number | null = NOW + 60_000) => ({minutes: 300, usedPercent, resetsAt});
const overview = (patch: Partial<CodexOverview> = {}): CodexOverview => ({
    executable: "/bin/codex", version: "1", failure: null, account: {kind: "chatgpt", email: null, plan: "plus"}, catalog, usage: {state: "none"}, at: NOW, ...patch,
});
const engine = (patch: Partial<ExternalEngine> = {}): ExternalEngine => ({
    runtime: "codex", name: "Codex", enabled: true, failure: null, catalog, overview: overview(), loading: false, loggingIn: false, installing: false, overrides: {}, ...patch,
});
const step = (patch: Partial<ExternalEngine>): string | null | undefined => {
    const notice = engineNotice(engine(patch), texts);
    return notice === null ? null : notice.action?.id;
};

test("模型行：来源、能力照官方给的，单价写订阅含，窗口不编；停用的一家与关掉的模型不出现", () => {
    const [big, plain, ...rest] = externalModels([engine(), engine({runtime: "antigravity", enabled: false})], texts);
    expect(rest).toHaveLength(0);
    expect(big).toMatchObject({key: "external:codex/big", groupId: "external:codex", reasoning: true, supportsImages: true, contextWindow: null, priceText: "externalChats.picker.included"});
    expect(plain).toMatchObject({reasoning: false, supportsImages: false});
    expect(externalGroups([engine(), engine({runtime: "antigravity", enabled: false})], texts).map((group) => group.id)).toEqual(["external:codex"]);
    expect(externalModels([engine({overrides: {plain: {enabled: false}}})], texts).map((model) => model.label)).toEqual(["Big"]);
});

describe("挑不了模型的一组留在原位，写原因与一步动作，不列模型", () => {
    test.each([
        ["没安装", {failure: {code: "not-installed"}, catalog: null}, "install"],
        ["打开过安装页", {failure: {code: "not-installed"}, catalog: null, installing: true}, "retry"],
        ["没登录", {failure: {code: "not-logged-in"}, catalog: null}, "login"],
        ["程序位置无效", {failure: {code: "invalid-path"}, catalog: null}, "manage"],
        ["清单没取到", {catalog: null, overview: null}, "retry"],
        ["连不上", {failure: {code: "network"}, catalog: null}, "retry"],
        ["正在取", {catalog: null, overview: null, loading: true}, undefined],
        ["正在登录", {loggingIn: true}, undefined],
        ["模型都关着", {overrides: {big: {enabled: false}, plain: {enabled: false}}}, "manage"],
        ["额度用完", {overview: overview({usage: {state: "ready", limits: [{name: null, windows: [window(100), window(20)]}]}})}, "usage"],
    ] as const)("%s", (_, patch, action) => {
        expect(step(patch as Partial<ExternalEngine>)).toBe(action);
        expect(externalModels([engine(patch as Partial<ExternalEngine>)], texts)).toEqual([]);
        expect(externalGroups([engine(patch as Partial<ExternalEngine>)], texts)).toHaveLength(1);
    });

    test("额度：只有一组模型用满时别的还能选；缓存里过了恢复时刻的不再算用满", () => {
        expect(step({overview: overview({usage: {state: "ready", limits: [{name: "a", windows: [window(100)]}, {name: "b", windows: [window(10)]}]}})})).toBeNull();
        expect(step({overview: overview({usage: {state: "ready", limits: [{name: null, windows: [window(100, NOW - 1)]}]}})})).toBeNull();
    });
});

test("思考档：官方的 none 是“关”；不能调档的模型没有思考档；明确选的与跟随默认的分得开", () => {
    expect(externalEffort(engine(), {model: "big", effort: "low"}, null)).toMatchObject({kind: "levels", levels: ["low", "high"], canOff: true, value: "low", source: "model"});
    expect(externalEffort(engine(), {model: "big", effort: "none"}, "none")).toMatchObject({value: "off", source: "session", follow: {source: "model", value: "low"}});
    expect(externalEffort(engine(), {model: "plain", effort: null}, null)).toMatchObject({kind: "none"});
});

test("装好并登录着就算有模型，额度用完也算；没装、没登录、停用的不算", () => {
    expect(engineConnected(engine())).toBe(true);
    expect(engineConnected(engine({failure: {code: "usage-limit"}}))).toBe(true);
    expect(engineConnected(engine({enabled: false}))).toBe(false);
    expect(engineConnected(engine({failure: {code: "not-logged-in"}, catalog: null, overview: overview({failure: {code: "not-logged-in"}, account: null})}))).toBe(false);
    expect(engineConnected(engine({catalog: null, overview: null}))).toBe(false);
});

test("模型的键来回一致；模型 id 里可以有斜杠", () => {
    for (const model of ["a/b", null]) expect(parseExternalModelKey(externalModelKey("antigravity", model))).toEqual({runtime: "antigravity", model});
    expect(parseExternalModelKey("local/m")).toBeNull();
});

test("接上模型面板的一行：就绪时写账号与套餐的显示名，不写官方接口里的原始值", () => {
    const text: TextResolver = {t: (value) => (JSON.stringify(value).includes("accountKinds.chatgpt") ? "ChatGPT" : ""), variants: () => []};
    expect(externalAgentRow(engine({enabled: false}), text)).toMatchObject({id: "codex", state: "ready", note: "ChatGPT Plus"});
    expect(externalAgentRow(engine({failure: {code: "not-logged-in"}, catalog: null, overview: null}), text)).toMatchObject({state: "signed-out", note: null});
});
