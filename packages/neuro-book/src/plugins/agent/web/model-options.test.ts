/**
 * 模型选择器的选项（model-options.ts）：服务商图标按实例取（同一模板的两份各用自己的），上传的图标走读取路由，模型列表与角色名
 * 来自选用数据。
 */

import {describe, expect, test} from "bun:test";

import {SAMPLE_CATALOG, SAMPLE_PROVIDERS, SAMPLE_ROWS} from "nbook/plugins/models/web/lab/sample";
import type {ModelsSnapshot, SelectionRow} from "nbook/plugins/models/shared/contracts";

import {modelGroups, modelOptions, providerIconRef, roleOptions} from "./model-options";

/** 只看用了哪个键。 */
const t = (text: {readonly key: string}): string => text.key;

const base = SAMPLE_PROVIDERS[0]!;
const ICON = `${"a".repeat(64)}.png`;
const snapshot: ModelsSnapshot = {
    providers: [
        {...base, id: "ds-1", name: "DeepSeek", icon: null},
        {...base, id: "ds-2", name: "备用", icon: {kind: "file", name: ICON}},
        {...base, id: "ds-3", name: "第三份", icon: {kind: "builtin", key: "openai"}},
        {...base, id: "ds-4", name: "首字母", icon: {kind: "initial"}},
    ],
    roles: [{id: "main", axis: "gradient", builtin: true, name: "", description: "", model: "ds-2/deepseek-flash", effort: null, icon: null, status: "ok"}],
    catalog: SAMPLE_CATALOG,
};

describe("模型选择器的选项", () => {
    test("同一模板的几份各用自己的图标：跟随模板的取模板键，上传的走读取路由，内置的取选的键，首字母画首字", () => {
        expect(snapshot.providers.map(providerIconRef)).toEqual([
            {kind: "key", set: "provider", key: base.template, fallback: "DeepSeek"},
            {kind: "url", src: `/api/nbook.models/icons/${ICON}`, fallback: "备用"},
            {kind: "key", set: "provider", key: "openai", fallback: "第三份"},
            {kind: "initial", text: "首"},
        ]);
        expect(modelGroups(snapshot, t).map((group) => group.icon?.kind)).toEqual(["key", "url", "key", "initial"]);
    });

    test("模型列表来自选用数据的行，组名是服务商的名称；角色名取按引用取到的行，还没取到时先显示引用", () => {
        const rows: SelectionRow[] = SAMPLE_ROWS.deepseek!.map((row) => ({...row, provider: "ds-2"}));
        expect(modelOptions(snapshot, rows, t).map((option) => [option.key, option.group])).toEqual(rows.map((row) => [`ds-2/${row.id}`, "备用"]));
        expect(roleOptions(snapshot, new Map())[0]).toMatchObject({modelLabel: "ds-2/deepseek-flash", modelIcon: {kind: "url"}});
        expect(roleOptions(snapshot, new Map([["ds-2/deepseek-flash", {name: "DeepSeek Flash"}]]))[0]!.modelLabel).toBe("DeepSeek Flash");
    });

    test("用不了的留在原位并写明原因：没密钥、没登录写在整家上，单个模型的写自己的", () => {
        const login = (state: "signed-out" | "expired" | "signed-in") => ({kind: "login" as const, state, account: null, error: null, limited: false});
        const providers = [
            {...base, id: "ok", key: {kind: "stored" as const}},
            {...base, id: "no-key", key: {kind: "none" as const}},
            {...base, id: "out", key: login("signed-out")},
            {...base, id: "expired", key: login("expired")},
            {...base, id: "in", key: login("signed-in")},
        ];
        const all = {...snapshot, providers};
        expect(modelGroups(all, t).map((group) => [group.id, group.unavailable])).toEqual([
            ["ok", undefined],
            ["no-key", "conversation.model.groupNoKey"],
            ["out", "conversation.model.groupSignedOut"],
            ["expired", "conversation.model.groupExpired"],
            ["in", undefined],
        ]);
        const row = SAMPLE_ROWS.deepseek![0]!;
        const rows: SelectionRow[] = [
            {...row, provider: "ok", usable: true},
            {...row, provider: "ok", usable: false, status: "missing"},
            {...row, provider: "no-key", usable: false, status: "ok"},
        ];
        expect(modelOptions(all, rows, t).map((option) => option.unavailable)).toEqual([undefined, "conversation.model.rowMissing", "conversation.model.groupNoKey"]);
    });

    test("角色的说明：用户写过的优先，内置的有现成的，自己加的没写就没有", () => {
        const main = snapshot.roles[0]!;
        const roles = [main, {...main, description: "写番外"}, {...main, id: "mine", builtin: false, name: "我的"}];
        const described = roleOptions({...snapshot, roles}, new Map()).map((role) => role.description);
        expect(described[0]).toEqual({kind: "text", ns: "nbook.models", key: "roles.builtin.main.description"});
        expect(described.slice(1)).toEqual(["写番外", undefined]);
    });

    test("非主力角色未绑定时标 followingMain 并继承主力的模型名、图标与思考档", () => {
        const main = {...snapshot.roles[0]!, effort: "high" as const};
        const roles = [
            main,
            {id: "prose", axis: "specialist" as const, builtin: true, name: "", description: "", model: null, effort: null, icon: null, status: "ok" as const},
            {id: "plot", axis: "specialist" as const, builtin: true, name: "", description: "", model: "ds-1/deepseek-pro", effort: "low" as const, icon: null, status: "ok" as const},
        ];
        const options = roleOptions({...snapshot, roles}, new Map([["ds-2/deepseek-flash", {name: "DeepSeek Flash"}], ["ds-1/deepseek-pro", {name: "DeepSeek Pro"}]]));
        expect(options[0]).toMatchObject({id: "main", modelLabel: "DeepSeek Flash", effort: "high"});
        expect(options[0]?.followingMain).toBeUndefined();
        expect(options[1]).toMatchObject({id: "prose", followingMain: true, modelLabel: "DeepSeek Flash", modelIcon: {kind: "url"}, effort: "high"});
        expect(options[2]).toMatchObject({id: "plot", modelLabel: "DeepSeek Pro", effort: "low"});
        expect(options[2]?.followingMain).toBeUndefined();
    });
});
