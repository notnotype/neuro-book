/**
 * 新建会话时先选 Profile 的候选（docs/specs/agent/conversation.md 输出 1）：写作助手排第一，其余按目录顺序；后台的与不可用的不列。
 */

import {describe, expect, test} from "bun:test";

import {MAIN_PROFILE} from "../shared/contracts";
import type {ProfileEntry} from "../shared/contracts";
import {pickableProfiles} from "./profile-options";

const profile = (key: string, extra: Partial<ProfileEntry> = {}): ProfileEntry => ({key, name: key, description: "", source: "test", status: "ok", ...extra});

describe("新建会话的 Profile 候选", () => {
    test("写作助手排第一，其余保持目录里的先后；目录把它放在中间或最后也一样", () => {
        const second = "test.second";
        const user = "user.mine";
        expect(pickableProfiles([profile(second), profile(MAIN_PROFILE), profile(user)]).map((entry) => entry.key)).toEqual([MAIN_PROFILE, second, user]);
        expect(pickableProfiles([profile(user), profile(second), profile(MAIN_PROFILE)]).map((entry) => entry.key)).toEqual([MAIN_PROFILE, user, second]);
    });

    test("后台的（hidden）与不可用的不列；写作助手本身不可用时第一项是目录里的下一个", () => {
        const entries = [profile("nbook.agent.adhoc", {hidden: true}), profile("test.broken", {status: "unavailable"}), profile("test.ok"), profile(MAIN_PROFILE, {status: "error"})];
        expect(pickableProfiles(entries).map((entry) => entry.key)).toEqual(["test.ok"]);
    });
});
