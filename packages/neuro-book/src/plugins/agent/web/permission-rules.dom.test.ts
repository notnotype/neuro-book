/**
 * “以后都允许”的规则写入与设置项的写入队列（docs/specs/agent/permissions.md 输出 23）：配置是设置场景的局部宿主（产品里同一个配置实例），用户层的拥有者在内存里。
 */

import {afterEach, describe, expect, it} from "vitest";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import type {SettingsService} from "nbook/shared/settings";

import type {Rule} from "../shared/permissions";
import {agentSettings} from "../shared/settings";
import {createRulesWriter} from "./permission-rules";
import {createSettingWriter} from "./setting-writes";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
});

const rule = (pattern: string, action: Rule["action"] = "allow"): Rule => ({tool: "shell", when: {type: "command", pattern}, action});
const RULES_KEY = agentSettings.settings.permissionRules.key;

function settingsWith(rules: readonly Rule[]) {
    const settings = Object.values(agentSettings.settings).map((definition) => ({plugin: "nbook.agent", definition}));
    const host = createSettingsHost({settings, sections: [], user: {values: rules.length === 0 ? {} : {[RULES_KEY]: rules}}, notify: () => undefined, report: () => undefined});
    cleanup.push(() => host.dispose());
    return host.service("nbook.agent");
}

describe("规则写入", () => {
    it("同一拍追加两次，两条都存下，先后不变", async () => {
        const settings = settingsWith([rule("git *", "deny")]);
        const writer = createRulesWriter(settings);
        const results = await Promise.all([writer.append([rule("touch *")]), writer.append([rule("mkdir *")])]);
        expect(results.every((result) => result.ok)).toBe(true);
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("git *", "deny"), rule("touch *"), rule("mkdir *")]);
    });

    it("键还不在用户层时也能写", async () => {
        const settings = settingsWith([]);
        expect(await createRulesWriter(settings).append([rule("touch *")])).toEqual({ok: true});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("touch *")]);
    });
});

describe("写入队列（别处抢先写了）", () => {
    /** 这个写入发出之前，另一个窗口抢先写了 `other`：比较的值已经过时。只抢前 `times` 次。 */
    const raced = (settings: SettingsService, other: () => Rule[], times = 1): SettingsService => {
        let left = times;
        return {
            ...settings,
            inspect: settings.inspect.bind(settings),
            get: settings.get.bind(settings),
            update: (async (setting: never, value: never, options: never) => {
                if (left > 0) {
                    left -= 1;
                    await settings.update(agentSettings.settings.permissionRules, other());
                }
                return settings.update(setting, value, options);
            }) as SettingsService["update"],
        };
    };

    it("edit 按新值再求一次，两边的都留下", async () => {
        const settings = settingsWith([]);
        const writer = createSettingWriter(raced(settings, () => [rule("别处 *")]), agentSettings.settings.permissionRules);
        expect(await writer.edit((current) => [...current, rule("这里 *")])).toEqual({ok: true});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("别处 *"), rule("这里 *")]);
    });

    it("edit 重试一次后还冲突就交回 conflict，不再写", async () => {
        const settings = settingsWith([]);
        let counter = 0;
        const writer = createSettingWriter(raced(settings, () => [rule(`别处 ${String((counter += 1))}`)], 2), agentSettings.settings.permissionRules);
        expect(await writer.edit((current) => [...current, rule("这里 *")])).toMatchObject({ok: false, code: "conflict"});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("别处 2")]);
    });

    it("连着 edit 两次不等结算，都在上一次的结果上求", async () => {
        const settings = settingsWith([]);
        const writer = createSettingWriter(settings, agentSettings.settings.permissionRules);
        const results = await Promise.all([writer.edit((current) => [...current, rule("一 *")]), writer.edit((current) => [...current, rule("二 *")])]);
        expect(results.every((result) => result.ok)).toBe(true);
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("一 *"), rule("二 *")]);
    });
});
