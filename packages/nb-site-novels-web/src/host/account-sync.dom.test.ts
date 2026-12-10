/** 会话与同步引擎的衔接：谁登录就拉、换账号不串、退出清本机。引擎本身的规则在 reading-sync*.dom.test.ts。 */
import {afterEach, describe, expect, it, vi} from "vitest";

import type {NovelsApiClient} from "../http/api";
import {createAccountSync, SYNC_OWNER_KEY} from "./account-sync";
import {listReadingPositions, writeReadingPosition} from "./storage";

afterEach(() => {
    localStorage.clear();
});

const ok = <T>(value: T) => ({ok: true as const, value});

function fakeApi() {
    const getReadingSync = vi.fn(async () => ok({serverTime: 9, positions: [], removals: [], prefs: null}));
    const pushReadingPositions = vi.fn(async (body: {items: {workId: string}[]}) => ok({results: body.items.map((item) => ({workId: item.workId, outcome: "applied" as const}))}));
    const pushReaderPrefs = vi.fn(async () => ok({outcome: "applied" as const}));
    const api = {getReadingSync, pushReadingPositions, pushReaderPrefs} as unknown as NovelsApiClient;
    return {api, getReadingSync, pushReadingPositions};
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("createAccountSync", () => {
    it("游客不请求任何同步接口；同一个人重复确认登录只拉一次", async () => {
        const {api, getReadingSync} = fakeApi();
        const sync = createAccountSync({api, storage: localStorage});
        sync.onSession(null);
        sync.notePositionWritten("w1");
        await sync.beforeLogout();
        expect(getReadingSync).not.toHaveBeenCalled();
        sync.onSession(7);
        sync.onSession(7);
        await settle();
        expect(getReadingSync).toHaveBeenCalledTimes(1);
    });

    it("游客期间读过的书并进第一个登录的账号；换成另一个账号时先清空本机存档，不把上一个人的推进去", async () => {
        const {api, pushReadingPositions} = fakeApi();
        writeReadingPosition(localStorage, "w_guest", {chapterId: "c1", updatedAt: 10});
        createAccountSync({api, storage: localStorage}).onSession(7);
        await settle();
        expect(pushReadingPositions).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(SYNC_OWNER_KEY)).toBe("7");

        pushReadingPositions.mockClear();
        createAccountSync({api, storage: localStorage}).onSession(8);
        await settle();
        expect(pushReadingPositions).not.toHaveBeenCalled();
        expect(listReadingPositions(localStorage)).toEqual([]);
        expect(localStorage.getItem(SYNC_OWNER_KEY)).toBe("8");
    });

    it("退出：先把待推的推掉，退出成功后才清本机存档与属主；退出失败时本机不动", async () => {
        const {api, pushReadingPositions} = fakeApi();
        const sync = createAccountSync({api, storage: localStorage});
        sync.onSession(7);
        await settle();
        writeReadingPosition(localStorage, "w1", {chapterId: "c1", updatedAt: 50});
        sync.notePositionWritten("w1");
        await sync.beforeLogout();
        expect(pushReadingPositions).toHaveBeenCalledTimes(1);
        expect(listReadingPositions(localStorage)).toHaveLength(1);

        sync.afterLogout();
        expect(listReadingPositions(localStorage)).toEqual([]);
        expect(localStorage.getItem(SYNC_OWNER_KEY)).toBeNull();
    });
});
