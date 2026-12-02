/**
 * “Bot”页夹具的样本：两个 bot（一个换过头像、一个用预设），以及按场景脚本化的页面模型依赖。写入有短暂的延迟，像真的请求一样能看到
 * 写入中；`uploading`、`main-loading` 这类场景让对应的请求一直不定。
 */

import {shallowRef} from "vue";
import type {Component} from "vue";

import type {BotItem} from "nbook/plugins/bots/shared/contracts";
import type {BotMemoryActions} from "nbook/plugins/bots/web/memory-actions";
import {createBotSettingsModel} from "nbook/plugins/bots/web/settings-page";
import type {AvatarWriteResult, BotSettingsModel, RenameOutcome} from "nbook/plugins/bots/web/settings-page";
import type {EnsureResult, ListState} from "nbook/plugins/bots/web/store";

const PRESET = new URL("../../builtin/lyra/avatar.webp", import.meta.url).href;
const CUSTOM = new URL("../../../stickers/builtin/lyra/bixin.webp", import.meta.url).href;

export const SAMPLE_BOTS: readonly BotItem[] = [
    {id: "lyra", name: "星璃", main: {state: "held"}, unread: 0, latestSeq: 4, seenSeq: 4, last: null, avatar: {version: "custom", custom: true}, profile: "nbook.bots.companion", pinnedAt: null},
    {id: "nova", name: "诺娃", main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: "preset", custom: false}, profile: "user.night-shift", pinnedAt: null},
];

/** 样本 bot 的头像：版本是样本里写死的 `custom`、`preset`，换成本地的两张图；版本为 null 时画首字。 */
export const sampleAvatar = (bot: BotItem): string | null => {
    if (bot.avatar.version === null) return null;
    return bot.avatar.custom ? CUSTOM : PRESET;
};

/** 人设与记忆一组的动作：Lab 里没有编辑器与资源管理器，只在控制台记下要执行什么。 */
export const sampleMemory: BotMemoryActions = {
    openPersona: async (botId) => console.info("nbook.editor.open", {address: `bots://${botId}/persona.md`, mode: "permanent"}),
    revealMemory: async (botId) => console.info("nbook.files.reveal", {address: `bots://${botId}`, expand: true}),
};

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
const after = <T>(value: T, ms = 400): Promise<T> => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** 按场景建一个页面模型。`control` 是夹具里摆成审批模式一行的组件。 */
export function sampleModel(scene: string, control: Component): BotSettingsModel {
    const list: ListState = scene === "loading" ? {kind: "loading"} : scene === "failed" ? {kind: "failed", code: "unavailable"} : {kind: "ready"};
    const items = shallowRef<readonly BotItem[]>(scene === "empty" || scene === "loading" || scene === "failed" ? [] : SAMPLE_BOTS);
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
        profileNames: () => after(new Map([["nbook.bots.companion", "常驻助手"]]), 300),
        approvalControl: async () => control,
        report: (code, message) => console.warn(`bots.${code}`, message),
    });
    // 摆出写入中与失败原因一行：开场就做一次。
    if (scene === "uploading") void model.uploadAvatar("lyra", new Blob([]));
    if (scene === "name-failed") {
        model.nameInput("小璃");
        model.nameEnter();
    }
    return model;
}
