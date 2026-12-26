/**
 * “Bot”页夹具的样本：两个 bot（一个换过头像、一个用预设），以及按场景脚本化的页面模型依赖。写入有短暂的延迟，像真的请求一样能看到
 * 写入中；`uploading`、`main-loading` 这类场景让对应的请求一直不定。
 */

import {shallowRef} from "vue";
import type {Component} from "vue";

import type {BotItem} from "nbook/plugins/bots/shared/contracts";
import type {BotMemoryActions} from "nbook/plugins/bots/web/memory-actions";
import {createBotSettingsModel} from "nbook/plugins/bots/web/settings-page";
import type {AvatarWriteResult, BotSettingsModel, CreateResult, PresetOption, PresetsResult, ProfileOption, RemoveResult, RenameOutcome} from "nbook/plugins/bots/web/settings-page";
import type {EnsureResult, ListState} from "nbook/plugins/bots/web/store";

const PRESET = new URL("../../builtin/lyra/avatar.webp", import.meta.url).href;
const GENERAL_AVATAR = new URL("../../builtin/general/avatar.webp", import.meta.url).href;
const CUSTOM = new URL("../../../stickers/builtin/lyra/bixin.webp", import.meta.url).href;

export const SAMPLE_BOTS: readonly BotItem[] = [
    {id: "lyra", name: "星璃", main: {state: "held"}, unread: 0, latestSeq: 4, seenSeq: 4, last: null, avatar: {version: "custom", custom: true}, profile: "nbook.bots.companion", pinnedAt: null, health: {personaChanged: false, memory: []}, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}},
    {id: "nova", name: "诺娃", main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: "preset", custom: false}, profile: "user.night-shift", pinnedAt: null, health: {personaChanged: false, memory: []}, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}},
];

/** 岗位目录：诺娃用的 `user.night-shift` 不在里面，看得到解析不到时的样子。 */
export const SAMPLE_PROFILES: readonly ProfileOption[] = [
    {key: "nbook.bots.companion", name: "星璃", description: "陪你写书的搭档，会记事、会主动搭话。", selectable: true},
    {key: "nbook.bots.general", name: "助手", description: "什么都能帮一点。", selectable: true},
    {key: "user.jiao-dui-yuan", name: "校对员", description: "只挑错字与前后矛盾，不改文风。", selectable: true},
];

/** 内置的一个预设；多个预设的样子在 `NewBotDialog` 的场景里摆。 */
export const SAMPLE_PRESETS: readonly PresetOption[] = [{id: "nbook.bots.lyra", name: "星璃", plugin: "nbook.bots"}];
/** 应用自带的两个预设，次序同 `presets()`：星璃在前、助手其次（bots.md 输出 20）。 */
export const BUILTIN_PRESETS: readonly PresetOption[] = [...SAMPLE_PRESETS, {id: "nbook.bots.general", name: "助手", plugin: "nbook.bots"}];
export const samplePresetAvatar = (presetId: string): string | null => (presetId === "nbook.bots.lyra" ? PRESET : presetId === "nbook.bots.general" ? GENERAL_AVATAR : null);

/** 样本 bot 的头像：版本是样本里写死的 `custom`、`preset`，换成本地的两张图；版本为 null 时画首字。 */
export const sampleAvatar = (bot: BotItem): string | null => {
    if (bot.avatar.version === null) return null;
    return bot.avatar.custom ? CUSTOM : PRESET;
};

/** 人设与记忆一组的动作：Lab 里没有编辑器与资源管理器，只在控制台记下要执行什么。 */
export const sampleMemory: BotMemoryActions = {
    openPersona: async (botId) => {
        console.info("nbook.editor.open", {address: `bots://${botId}/persona.md`, mode: "permanent"});
        return true;
    },
    revealMemory: async (botId) => {
        console.info("nbook.files.reveal", {address: `bots://${botId}`, expand: true});
        return true;
    },
};

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
const after = <T>(value: T, ms = 400): Promise<T> => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** 场景 id 去掉 `-english` 后缀（英文界面由 `withBotsPageText` 按后缀切换）。 */
const base = (scene: string): string => scene.replace(/-english$/, "");

/** 按场景建一个页面模型。`control` 是夹具里摆成审批模式一行的组件。 */
export function sampleModel(scene: string, control: Component): BotSettingsModel {
    const kind = base(scene);
    const list: ListState = scene === "loading" ? {kind: "loading"} : scene === "failed" ? {kind: "failed", code: "unavailable"} : {kind: "ready"};
    const initial = kind === "empty" || scene === "loading" || scene === "failed" ? [] : kind === "single" ? SAMPLE_BOTS.slice(0, 1) : SAMPLE_BOTS;
    const items = shallowRef<readonly BotItem[]>(initial);
    let serial = 1;
    const listState = shallowRef<ListState>(list);
    const avatarOf = (custom: boolean) => ({version: custom ? "custom" : "preset", custom});
    const setAvatar = (botId: string, custom: boolean): void => {
        items.value = items.value.map((bot) => (bot.id === botId ? {...bot, avatar: avatarOf(custom)} : bot));
    };
    const model = createBotSettingsModel({
        items,
        listState,
        reload: () => {
            listState.value = {kind: "loading"};
            void after(null, 600).then(() => {
                items.value = SAMPLE_BOTS;
                listState.value = {kind: "ready"};
            });
        },
        ensureMain: (botId): Promise<EnsureResult> => {
            if (scene === "main-loading") return never();
            if (scene === "main-failed") return after({ok: false, code: "session-busy"}, 0);
            return after({ok: true, sessionId: `bot-${botId}`}, 200);
        },
        rename: async (botId, name): Promise<RenameOutcome> => {
            if (scene === "name-failed") return after({ok: false, failure: {code: "storage-failed"}});
            const result = await after({ok: true as const, name});
            items.value = items.value.map((bot) => (bot.id === botId ? {...bot, name} : bot));
            return result;
        },
        uploadAvatar: async (botId): Promise<AvatarWriteResult> => {
            if (scene === "uploading") return never();
            await after(null, 900);
            setAvatar(botId, true);
            return {ok: true, avatar: avatarOf(true)};
        },
        resetAvatar: async (botId): Promise<AvatarWriteResult> => {
            await after(null, 900);
            setAvatar(botId, false);
            return {ok: true, avatar: avatarOf(false)};
        },
        // Profile 列表像真的请求一样晚到一会儿：“岗位”一行的说明先占着位置，到了不挪动下面的行。
        profiles: () => after(SAMPLE_PROFILES, 300),
        onProfilesChanged: () => () => undefined,
        setProfile: async (botId, profile) => {
            await after(null, 600);
            if (kind === "profile-busy") return {ok: false, failure: {code: "busy"}};
            items.value = items.value.map((bot) => (bot.id === botId ? {...bot, profile} : bot));
            return {ok: true};
        },
        approvalControl: async () => control,
        report: (code, message) => console.warn(`bots.${code}`, message),
        presets: (): Promise<PresetsResult> => {
            if (kind === "create-loading") return never();
            if (kind === "create-failed") return after({ok: false, code: "timeout"}, 300);
            return after({ok: true, presets: SAMPLE_PRESETS}, 300);
        },
        // 新建与删除：回执先到，列表随后才跟上（像 `botsChanged` 晚一步），看得到选中与焦点等列表。
        create: async (preset, name): Promise<CreateResult> => {
            await after(null, 600);
            serial += 1;
            const botId = `lyra-${serial}`;
            void after(null, 200).then(() => {
                items.value = [...items.value, {...SAMPLE_BOTS[0]!, id: botId, name, avatar: {version: "preset", custom: false}, main: {state: "none"}, unread: null}];
            });
            return {ok: true, botId};
        },
        remove: async (botId): Promise<RemoveResult> => {
            if (kind === "removing") return never();
            await after(null, 900);
            void after(null, 200).then(() => {
                items.value = items.value.filter((bot) => bot.id !== botId);
            });
            return {ok: true};
        },
        notifyFailure: (botId, line) => console.warn("bots.remove-failed", botId, line),
    });
    // 摆出写入中与失败原因一行：开场就做一次。
    if (scene === "uploading") void model.uploadAvatar("lyra", new Blob([]));
    if (scene === "name-failed") {
        model.nameInput("小璃");
        model.nameEnter();
    }
    if (kind === "removing") void model.remove("lyra");
    if (kind === "profile-busy") void model.setProfile("nbook.bots.general");
    return model;
}
