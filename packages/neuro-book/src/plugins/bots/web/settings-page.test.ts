/**
 * “Bot”页的页面模型（docs/specs/bots/bots.md 输出 14、15、16 的失败行与写入中、17）：列表状态、选中、名字字段的草稿与提交、失败行、
 * 头像写入中、主对话与岗位。依赖是脚本化的替身：远程调用按测试给的时机 resolve，形状同 `botsContract` 与 `BotsStore`。
 */

import {describe, expect, test} from "bun:test";
import {defineComponent, shallowRef} from "vue";
import type {Component} from "vue";

import type {BotItem, BotUnavailable} from "../shared/contracts";
import {createBotSettingsModel} from "./settings-page";
import type {AvatarWriteResult, BotSettingsDeps, RenameOutcome} from "./settings-page";
import type {EnsureResult, ListState} from "./store";

function bot(id: string, name: string, extra: Partial<BotItem> = {}): BotItem {
    return {id, name, main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: "v1", custom: false}, profile: "nbook.bots.companion", pinnedAt: null, ...extra};
}

/** 一个之后由测试 resolve 的 Promise。 */
function later<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return {promise, resolve};
}

const flush = async (): Promise<void> => {
    for (let round = 0; round < 4; round += 1) await Promise.resolve();
};

const CONTROL: Component = defineComponent({name: "FakeApprovalControl", render: () => null});

function setup(options: {readonly items?: readonly BotItem[]; readonly list?: ListState; readonly names?: () => Promise<ReadonlyMap<string, string>>; readonly control?: () => Promise<Component | null>; readonly ensure?: (botId: string) => Promise<EnsureResult> | EnsureResult} = {}) {
    const items = shallowRef<readonly BotItem[]>(options.items ?? [bot("lyra", "星璃"), bot("nova", "诺娃")]);
    const listState = shallowRef<ListState>(options.list ?? {kind: "ready"});
    const calls = {renames: [] as Array<[string, string]>, ensured: [] as string[], uploads: [] as string[], resets: [] as string[], reloads: 0, reports: [] as string[]};
    let renameAnswer = (): Promise<RenameOutcome> | RenameOutcome => ({ok: true, name: ""});
    let ensureAnswer = options.ensure ?? ((botId: string): Promise<EnsureResult> | EnsureResult => ({ok: true, sessionId: `bot-${botId}`}));
    let writeAnswer = (): Promise<AvatarWriteResult> | AvatarWriteResult => ({ok: true, avatar: {version: "v-new", custom: true}});
    const deps: BotSettingsDeps = {
        items,
        listState,
        reload: () => {
            calls.reloads += 1;
        },
        ensureMain: async (botId) => {
            calls.ensured.push(botId);
            return ensureAnswer(botId);
        },
        rename: async (botId, name) => {
            calls.renames.push([botId, name]);
            return renameAnswer();
        },
        uploadAvatar: async (botId) => {
            calls.uploads.push(botId);
            return writeAnswer();
        },
        resetAvatar: async (botId) => {
            calls.resets.push(botId);
            return writeAnswer();
        },
        profileNames: options.names ?? (async () => new Map([["nbook.bots.companion", "常驻助手"]])),
        approvalControl: options.control ?? (async () => CONTROL),
        report: (code) => {
            calls.reports.push(code);
        },
    };
    const model = createBotSettingsModel(deps);
    return {
        model,
        items,
        listState,
        calls,
        answerRename: (answer: typeof renameAnswer) => {
            renameAnswer = answer;
        },
        answerEnsure: (answer: typeof ensureAnswer) => {
            ensureAnswer = answer;
        },
        answerWrite: (answer: typeof writeAnswer) => {
            writeAnswer = answer;
        },
        /** 存储里改名之后的 `botsChanged`：换掉列表里的这一项。 */
        renamed: (botId: string, name: string) => {
            items.value = items.value.map((item) => (item.id === botId ? {...item, name} : item));
        },
        /** 主对话持有状态变化的 `botsChanged`。 */
        mainChanged: (botId: string, main: BotItem["main"]) => {
            items.value = items.value.map((item) => (item.id === botId ? {...item, main} : item));
        },
        /** 头像写入之后的 `botsChanged`。 */
        avatarChanged: (botId: string, avatar: BotItem["avatar"]) => {
            items.value = items.value.map((item) => (item.id === botId ? {...item, avatar} : item));
        },
    };
}

describe("“Bot”页：列表与选中（输出 14）", () => {
    test("读取中、读失败（带码）、没有 bot、有 bot 四种状态；重试重新读", () => {
        const loading = setup({list: {kind: "loading"}, items: []});
        expect(loading.model.state.value).toBe("loading");
        const failed = setup({list: {kind: "failed", code: "unavailable"}, items: []});
        expect([failed.model.state.value, failed.model.failedCode.value]).toEqual(["failed", "unavailable"]);
        failed.model.retry();
        expect(failed.calls.reloads).toBe(1);
        expect(setup({items: []}).model.state.value).toBe("empty");
        expect(setup().model.state.value).toBe("ready");
    });

    test("第一次选中第一个；选中的不在了回到第一个", () => {
        const {model, items} = setup();
        expect(model.current.value?.id).toBe("lyra");
        model.select("nova");
        expect(model.current.value?.id).toBe("nova");
        items.value = items.value.filter((item) => item.id !== "nova");
        expect(model.current.value?.id).toBe("lyra");
        // 回来了也不跳回去：选中已经落在第一个上。
        items.value = [...items.value, bot("nova", "诺娃")];
        expect(model.current.value?.id).toBe("lyra");
    });

    test("列表从读取中到有 bot：选中第一个、字段写它的名字", () => {
        const {model, items, listState} = setup({list: {kind: "loading"}, items: []});
        items.value = [bot("lyra", "星璃")];
        listState.value = {kind: "ready"};
        expect([model.current.value?.id, model.name.value]).toEqual(["lyra", "星璃"]);
    });
});

describe("“Bot”页：名字（输出 15）", () => {
    test("去掉首尾空白后是空的：不发请求，框里回到存着的名字", () => {
        const {model, calls} = setup();
        model.nameFocus();
        model.nameInput("   ");
        model.nameBlur();
        expect(calls.renames).toEqual([]);
        expect(model.name.value).toBe("星璃");
    });

    test("与存着的名字相同（去掉空白后）：不发请求", () => {
        const {model, calls} = setup();
        model.nameFocus();
        model.nameInput(" 星璃 ");
        model.nameEnter();
        expect(calls.renames).toEqual([]);
        expect(model.name.value).toBe("星璃");
    });

    test("其余调 rename（去掉空白）；等结果时框里是提交的名字，成功后是存下的名字，不报失败", async () => {
        const {model, calls, answerRename, renamed} = setup();
        const answer = later<RenameOutcome>();
        answerRename(() => answer.promise);
        model.nameFocus();
        model.nameInput("  小璃 ");
        model.nameBlur();
        expect(calls.renames).toEqual([["lyra", "小璃"]]);
        expect(model.name.value).toBe("小璃");
        // 失焦与回车先后到：同一个名字在路上时不再发。
        model.nameEnter();
        expect(calls.renames).toHaveLength(1);
        renamed("lyra", "小璃");
        answer.resolve({ok: true, name: "小璃"});
        await flush();
        expect(model.name.value).toBe("小璃");
        expect(model.failure.value).toBeNull();
    });

    test("回执先于 botsChanged 到：框里是回执里的名字，推送到了不变；失焦不再把旧名提交回去", async () => {
        const {model, calls, answerRename, renamed} = setup();
        answerRename(() => ({ok: true, name: "晨星"}));
        model.nameFocus();
        model.nameInput("晨星");
        model.nameEnter();
        await flush();
        expect(model.name.value).toBe("晨星");
        expect(model.current.value?.name).toBe("晨星");
        renamed("lyra", "晨星");
        expect(model.name.value).toBe("晨星");
        model.nameBlur();
        await flush();
        expect(calls.renames).toEqual([["lyra", "晨星"]]);
        // 回执之后别处又改了名字：以推送为准，回执里的名字不再盖着。
        renamed("lyra", "星璃");
        expect([model.current.value?.name, model.name.value]).toEqual(["星璃", "星璃"]);
    });

    test("回执到之前推送已经换了名字（别处在这期间也改了）：以列表为准，不用回执盖", async () => {
        const {model, answerRename, renamed} = setup();
        const answer = later<RenameOutcome>();
        answerRename(() => answer.promise);
        model.nameInput("晨星");
        model.nameBlur();
        renamed("lyra", "阿璃");
        answer.resolve({ok: true, name: "晨星"});
        await flush();
        expect([model.current.value?.name, model.name.value]).toEqual(["阿璃", "阿璃"]);
    });

    test("失败：框里回到存着的名字，失败行写改名失败与原因；回车提交的（焦点还在框里）同样回到原名", async () => {
        const {model, answerRename} = setup();
        answerRename(() => ({ok: false, failure: {code: "storage-failed"}}));
        model.nameFocus();
        model.nameInput("小璃");
        model.nameEnter();
        await flush();
        expect(model.name.value).toBe("星璃");
        expect(model.failure.value).toEqual({action: "name", reason: {code: "storage-failed"}});
    });

    test("超过 40 个字符或含控制字符：不发请求，失败行写原因（problem），框里回到原名", () => {
        const {model, calls} = setup();
        model.nameFocus();
        model.nameInput("长".repeat(41));
        model.nameEnter();
        expect(calls.renames).toEqual([]);
        expect(model.failure.value).toEqual({action: "name", reason: {code: "invalid-name", problem: "too-long"}});
        expect(model.name.value).toBe("星璃");
        model.nameInput("小\u0007璃");
        model.nameEnter();
        expect(model.failure.value).toEqual({action: "name", reason: {code: "invalid-name", problem: "control"}});
        // 40 个码点（含 UTF-16 代理对）不算超。
        model.nameInput("😀".repeat(40));
        model.nameEnter();
        expect(calls.renames).toEqual([["lyra", "😀".repeat(40)]]);
    });

    test("Esc 放弃这次编辑、回到存着的名字，不发请求", () => {
        const {model, calls} = setup();
        model.nameFocus();
        model.nameInput("小璃");
        model.nameCancel();
        expect(model.name.value).toBe("星璃");
        model.nameBlur();
        expect(calls.renames).toEqual([]);
    });

    test("页面卸载时还没提交的改动按失去焦点处理", () => {
        const {model, calls} = setup();
        model.nameFocus();
        model.nameInput("小璃");
        model.dispose();
        expect(calls.renames).toEqual([["lyra", "小璃"]]);
    });

    test("卸载时没有改动：不发请求", () => {
        const {model, calls} = setup();
        model.dispose();
        expect(calls.renames).toEqual([]);
    });

    test("别处改了名字：没有焦点时换成新名字；有焦点时不动框里的字，提交时与最新存着的名字比较", () => {
        const {model, calls, renamed} = setup();
        renamed("lyra", "阿璃");
        expect(model.name.value).toBe("阿璃");
        model.nameFocus();
        model.nameInput("小璃");
        renamed("lyra", "小璃");
        expect(model.name.value).toBe("小璃");
        renamed("lyra", "星星");
        expect(model.name.value).toBe("小璃");
        model.nameInput("星星");
        model.nameBlur();
        expect(calls.renames).toEqual([]);
    });

    test("换选中的 bot：框里换成那个 bot 的名字", () => {
        const {model} = setup();
        model.nameInput("半截");
        model.select("nova");
        expect(model.name.value).toBe("诺娃");
    });
});

describe("“Bot”页：失败行与头像写入（输出 15、16）", () => {
    test("下一次改名、换头像或恢复开始时清掉；换选中的 bot 时清掉", async () => {
        const {model, answerRename, answerWrite} = setup({items: [bot("lyra", "星璃", {avatar: {version: "v2", custom: true}}), bot("nova", "诺娃")]});
        answerRename(() => ({ok: false, failure: {code: "storage-failed"}}));
        model.nameInput("小璃");
        model.nameEnter();
        await flush();
        expect(model.failure.value?.action).toBe("name");
        const write = later<AvatarWriteResult>();
        answerWrite(() => write.promise);
        const resetting = model.resetAvatar();
        expect(model.failure.value).toBeNull();
        write.resolve({ok: false, failure: {code: "write-failed"}});
        await resetting;
        expect(model.failure.value).toEqual({action: "reset", reason: {code: "write-failed"}});
        model.nameInput("小璃");
        model.nameEnter();
        expect(model.failure.value).toBeNull();
        await flush();
        expect(model.failure.value?.action).toBe("name");
        model.select("nova");
        expect(model.failure.value).toBeNull();
        model.select("lyra");
        expect(model.failure.value).toBeNull();
    });

    test("换了选中的 bot 之后才到的失败不写在别的 bot 下", async () => {
        const {model, answerWrite} = setup({items: [bot("lyra", "星璃", {avatar: {version: "v2", custom: true}}), bot("nova", "诺娃")]});
        const write = later<AvatarWriteResult>();
        answerWrite(() => write.promise);
        const resetting = model.resetAvatar();
        model.select("nova");
        write.resolve({ok: false, failure: {code: "write-failed"}});
        await resetting;
        expect(model.failure.value).toBeNull();
    });

    test("头像状态：预设、换过；写入中是 uploading，这期间不再开始别的写入；成功后不报失败", async () => {
        const {model, items, calls, answerWrite} = setup();
        expect(model.avatarState.value).toBe("preset");
        const write = later<AvatarWriteResult>();
        answerWrite(() => write.promise);
        const uploading = model.uploadAvatar("lyra", new Blob(["x"]));
        expect(model.avatarState.value).toBe("uploading");
        await model.resetAvatar();
        expect(calls.resets).toEqual([]);
        items.value = items.value.map((item) => (item.id === "lyra" ? {...item, avatar: {version: "v9", custom: true}} : item));
        write.resolve({ok: true, avatar: {version: "v9", custom: true}});
        await uploading;
        expect(model.avatarState.value).toBe("custom");
        expect(model.failure.value).toBeNull();
        expect(calls.uploads).toEqual(["lyra"]);
    });

    test("回执先于 botsChanged 到：直接用回执里的头像，不闪回预设与旧图；推送到了以推送为准", async () => {
        const {model, answerWrite, avatarChanged} = setup();
        answerWrite(() => ({ok: true, avatar: {version: "v9", custom: true}}));
        await model.uploadAvatar("lyra", new Blob(["x"]));
        expect(model.avatarState.value).toBe("custom");
        expect(model.current.value?.avatar).toEqual({version: "v9", custom: true});
        expect(model.bots.value[0]?.avatar).toEqual({version: "v9", custom: true});
        avatarChanged("lyra", {version: "v9", custom: true});
        expect(model.current.value?.avatar).toEqual({version: "v9", custom: true});
        // 之后别处恢复了预设：跟着推送走，回执不再盖着（即使列表又回到了写入前的样子）。
        avatarChanged("lyra", {version: "v1", custom: false});
        expect([model.avatarState.value, model.current.value?.avatar.version]).toEqual(["preset", "v1"]);
    });

    test("写入期间列表已经换了头像（推送先到，或别处也在换）：以列表为准", async () => {
        const {model, answerWrite, avatarChanged} = setup();
        const write = later<AvatarWriteResult>();
        answerWrite(() => write.promise);
        const uploading = model.uploadAvatar("lyra", new Blob(["x"]));
        avatarChanged("lyra", {version: "v-other", custom: true});
        write.resolve({ok: true, avatar: {version: "v9", custom: true}});
        await uploading;
        expect(model.current.value?.avatar.version).toBe("v-other");
    });

    test("上传绑定选文件时的 bot：之后换了选中，仍传给原来那个，写入中与失败只算在它身上；它不在了就不传", async () => {
        const {model, calls, answerWrite, items} = setup();
        model.select("nova");
        const write = later<AvatarWriteResult>();
        answerWrite(() => write.promise);
        const uploading = model.uploadAvatar("lyra", new Blob(["x"]));
        expect(calls.uploads).toEqual(["lyra"]);
        expect(model.avatarState.value).toBe("preset");
        model.select("lyra");
        expect(model.avatarState.value).toBe("uploading");
        write.resolve({ok: false, failure: {code: "write-failed"}});
        await uploading;
        expect(model.failure.value).toEqual({action: "upload", reason: {code: "write-failed"}});
        model.avatarRejected("nova", {code: "encode-failed"});
        expect(model.failure.value).toEqual({action: "upload", reason: {code: "write-failed"}});
        items.value = items.value.filter((item) => item.id !== "nova");
        await model.uploadAvatar("nova", new Blob(["x"]));
        expect(calls.uploads).toEqual(["lyra"]);
    });

    test("上传失败：失败行写换头像失败与原因码", async () => {
        const {model, answerWrite} = setup();
        answerWrite(() => ({ok: false, failure: {code: "too-large"}}));
        await model.uploadAvatar("lyra", new Blob(["x"]));
        expect(model.failure.value).toEqual({action: "upload", reason: {code: "too-large"}});
        expect(model.avatarState.value).toBe("preset");
    });

    test("没有用户头像时恢复预设头像不发请求", async () => {
        const {model, calls} = setup();
        await model.resetAvatar();
        expect(calls.resets).toEqual([]);
    });
});

describe("“Bot”页：主对话（输出 17）", () => {
    test("显示一个 bot 时先 ensureMain；取的过程中是 loading，取到后交出会话 id 与控件", async () => {
        const {model, calls, answerEnsure} = setup();
        await flush();
        expect(calls.ensured).toEqual(["lyra"]);
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
        expect(model.approvalControl.value).toBe(CONTROL);
        const pending = later<EnsureResult>();
        answerEnsure(() => pending.promise);
        model.select("nova");
        expect(model.main.value).toEqual({state: "loading"});
        pending.resolve({ok: true, sessionId: "bot-nova"});
        await flush();
        expect(model.main.value).toMatchObject({state: "ready", sessionId: "bot-nova"});
    });

    test("ensureMain 失败时写码；重试重新调 ensureMain", async () => {
        const {model, calls, answerEnsure} = setup({ensure: () => ({ok: false, code: "session-busy"})});
        await flush();
        expect(model.main.value).toEqual({state: "failed", code: "session-busy"});
        answerEnsure((botId) => ({ok: true, sessionId: `bot-${botId}`}));
        model.retryMain();
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra"]);
        expect(model.main.value).toMatchObject({state: "ready", sessionId: "bot-lyra"});
    });

    test("换了 bot 之后才到的旧结果不盖新的", async () => {
        const first = later<EnsureResult>();
        const {model, answerEnsure} = setup({ensure: () => first.promise});
        await flush();
        answerEnsure((botId) => ({ok: true, sessionId: `bot-${botId}`}));
        model.select("nova");
        await flush();
        first.resolve({ok: false, code: "session-busy"});
        await flush();
        expect(model.main.value).toMatchObject({state: "ready", sessionId: "bot-nova"});
    });

    test("审批模式控件取不到：失败，码是 control-unavailable", async () => {
        const {model} = setup({control: async () => null});
        await flush();
        expect(model.main.value).toEqual({state: "failed", code: "control-unavailable"});
    });

    test("审批模式控件加载失败（reject）：失败，码是 control-unavailable，写一条诊断；重试再取", async () => {
        let fail = true;
        const {model, calls} = setup({control: async () => {
            if (fail) throw new Error("Failed to fetch dynamically imported module");
            return CONTROL;
        }});
        await flush();
        expect(model.main.value).toEqual({state: "failed", code: "control-unavailable"});
        expect(calls.reports).toEqual(["approval-control-failed"]);
        fail = false;
        model.retryMain();
        await flush();
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
    });

    test("ensureMain 抛错（reject）：失败，码是 unavailable，写一条诊断", async () => {
        const {model, calls} = setup({ensure: () => Promise.reject(new Error("socket closed"))});
        await flush();
        expect(model.main.value).toEqual({state: "failed", code: "unavailable"});
        expect(calls.reports).toEqual(["ensure-main-failed"]);
    });

    test("取 Profile 列表失败（reject）：岗位写 key，写一条诊断", async () => {
        const {model, calls} = setup({names: () => Promise.reject(new Error("boom"))});
        await flush();
        expect(model.profileLabel.value).toBe("nbook.bots.companion");
        expect(calls.reports).toEqual(["profile-names-failed"]);
    });

    test("岗位：写岗位 Profile 的名字；解析不到（或取不到 Profile 列表）时写 key", async () => {
        const {model, items} = setup();
        await flush();
        expect(model.profileLabel.value).toBe("常驻助手");
        items.value = items.value.map((item) => ({...item, profile: "user.gone"}));
        expect(model.profileLabel.value).toBe("user.gone");
        const failed = setup({names: async () => new Map()});
        await flush();
        expect(failed.model.profileLabel.value).toBe("nbook.bots.companion");
    });
});

describe("“Bot”页：主对话不能用（输出 17，bots/view.md 输出 7）", () => {
    const GONE: BotUnavailable = {code: "unknown-profile", profile: "user.writer"};

    test("ensureMain 得 bot-unavailable：这一行是不能用与原因，不是普通失败；重试再调", async () => {
        const {model, calls, answerEnsure} = setup({ensure: () => ({ok: false, code: "bot-unavailable", unavailable: GONE})});
        await flush();
        expect(model.main.value).toEqual({state: "unavailable", reason: GONE});
        answerEnsure((botId) => ({ok: true, sessionId: `bot-${botId}`}));
        model.retryMain();
        expect(model.main.value).toEqual({state: "loading"});
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra"]);
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
    });

    test("页面开着时推来 unavailable：放下控件、写原因，原因变了跟着换；推来 opening 不重取，推来 held 自己重取一次", async () => {
        const {model, calls, mainChanged} = setup();
        await flush();
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
        mainChanged("lyra", {state: "unavailable", ...GONE});
        expect(model.main.value).toEqual({state: "unavailable", reason: GONE});
        const invalid: BotUnavailable = {code: "profile-invalid", profile: "user.writer"};
        mainChanged("lyra", {state: "unavailable", ...invalid});
        expect(model.main.value).toEqual({state: "unavailable", reason: invalid});
        expect(calls.ensured).toEqual(["lyra"]);

        mainChanged("lyra", {state: "opening"});
        await flush();
        expect(calls.ensured).toEqual(["lyra"]);
        expect(model.main.value).toEqual({state: "unavailable", reason: invalid});
        mainChanged("lyra", {state: "held"});
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra"]);
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
        // 已经取到之后再推 held：不重取。
        mainChanged("lyra", {state: "held"});
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra"]);
    });

    test("推来 none（主对话还没建）同样自己重取；别的 bot 的推送不动这一行", async () => {
        const {model, calls, mainChanged, answerEnsure} = setup({ensure: () => ({ok: false, code: "bot-unavailable", unavailable: GONE})});
        await flush();
        mainChanged("lyra", {state: "unavailable", ...GONE});
        mainChanged("nova", {state: "unavailable", ...GONE});
        mainChanged("nova", {state: "held"});
        await flush();
        expect(calls.ensured).toEqual(["lyra"]);
        answerEnsure((botId) => ({ok: true, sessionId: `bot-${botId}`}));
        mainChanged("lyra", {state: "none"});
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra"]);
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
    });

    test("较早的回执不盖更新的推送：取到时列表里已经是 unavailable 就不放控件；取的途中推来恢复、回执是 bot-unavailable 就再取一次", async () => {
        const first = later<EnsureResult>();
        const {model, calls, mainChanged, answerEnsure} = setup({ensure: () => first.promise});
        await flush();
        mainChanged("lyra", {state: "unavailable", ...GONE});
        expect(model.main.value).toEqual({state: "loading"});
        first.resolve({ok: true, sessionId: "bot-lyra"});
        await flush();
        expect(model.main.value).toEqual({state: "unavailable", reason: GONE});

        const second = later<EnsureResult>();
        answerEnsure(() => second.promise);
        model.retryMain();
        mainChanged("lyra", {state: "held"});
        answerEnsure((botId) => ({ok: true, sessionId: `bot-${botId}`}));
        second.resolve({ok: false, code: "bot-unavailable", unavailable: GONE});
        await flush();
        await flush();
        expect(calls.ensured).toEqual(["lyra", "lyra", "lyra"]);
        expect(model.main.value).toEqual({state: "ready", sessionId: "bot-lyra"});
    });
});
