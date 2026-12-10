/**
 * 邀请的条件（docs/specs/feedback/surveys.md 输出 5、13）：记录里的几条（没交过、没有待发的答卷、从没邀请过、合适、距上一次邀请满 14 天）
 * 与合格的窗口（订阅着、在前台且报告在 90 秒以内、15 分钟以内有过输入）。条件与窗口是纯函数，写不下“邀请过”经真实存储的一组在最后；“这次运行只邀请一次”、交给哪个窗口、设置与前提在
 * 插件级的用例里（`plugin.test.ts`）。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {eventSource} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {LocalFacts} from "./backend/audience";
import {INVITE_INTERVAL_MS, Inviter, inviteCandidate} from "./backend/inviter";
import {INPUT_WITHIN_MS, PRESENCE_TTL_MS, WindowSlot, windowEligible} from "./backend/window-slot";
import type {WindowPresence} from "./backend/window-slot";
import {FeedbackStore, initialState, markOf, withMark} from "./backend/state";
import type {FeedbackState, Invite} from "./shared/contracts";
import {DAY, failingWrites, openStateRecord, storedSurvey} from "./testing/samples";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const LOCAL: LocalFacts = {appVersion: "0.18.0", channel: "canary", os: "linux", locale: "zh-CN", installDays: 10};

/** 截止时刻在 30 天以后：推过 14 天仍没截止。 */
const listed = (...ids: string[]): FeedbackState => ({...initialState("2026-11-01"), list: {surveys: ids.map((id) => storedSurvey(id, NOW + 30 * DAY)), skewMs: 0}});

describe("可以邀请的问卷（输出 5）", () => {
    it("几份都合适时取清单里最靠前的（发布最早的）", () => {
        expect(inviteCandidate(listed("a", "b"), LOCAL, NOW)?.id).toBe("a");
    });

    it("邀请过、交过、已结束、没能确认的都跳过", () => {
        for (const status of ["invited", "submitted", "ended", "unconfirmed"] as const) {
            expect(inviteCandidate(withMark(listed("a", "b"), "a", status), LOCAL, NOW)?.id).toBe("b");
        }
    });

    it("有待发答卷的跳过", () => {
        const state = {...listed("a", "b"), pending: [{surveyId: "a", title: "a", responseId: "r".repeat(22), body: "{}", storedAt: NOW, sentEver: false, attempt: false, retryAfter: null}]};
        expect(inviteCandidate(state, LOCAL, NOW)?.id).toBe("b");
    });

    it("不合适的（条件不符、已截止）跳过", () => {
        const state: FeedbackState = {...initialState("2026-11-01"), list: {surveys: [storedSurvey("a", NOW + DAY, {audience: {os: ["windows"]}}), storedSurvey("b", NOW - 1), storedSurvey("c", NOW + DAY)], skewMs: 0}};
        expect(inviteCandidate(state, LOCAL, NOW)?.id).toBe("c");
    });

    it("距上一次邀请（任何一份）不满 14 天不邀请；满 14 天邀请", () => {
        const state = {...listed("a"), lastInviteAt: NOW};
        expect(inviteCandidate(state, LOCAL, NOW + INVITE_INTERVAL_MS - 1)).toBe(null);
        expect(inviteCandidate(state, LOCAL, NOW + INVITE_INTERVAL_MS)?.id).toBe("a");
    });

    it("记下的邀请时刻晚于此刻（时钟往回调过）时按此刻算：不邀请", () => {
        expect(inviteCandidate({...listed("a"), lastInviteAt: NOW + 30 * DAY}, LOCAL, NOW)).toBe(null);
    });

    it("还没有本机清单时没有", () => {
        expect(inviteCandidate(initialState("2026-11-01"), LOCAL, NOW)).toBe(null);
    });
});

describe("合格的窗口（输出 5）", () => {
    const ready: WindowPresence = {listening: true, foreground: true, reportedAt: NOW, inputAt: NOW};

    it("订阅着、在前台、报告与输入都够新：合格", () => {
        expect(windowEligible(ready, NOW + PRESENCE_TTL_MS)).toBe(true);
    });

    it("没订阅邀请、不在前台、从没报告或没输入过：不合格", () => {
        expect(windowEligible({...ready, listening: false}, NOW)).toBe(false);
        expect(windowEligible({...ready, foreground: false}, NOW)).toBe(false);
        expect(windowEligible({...ready, reportedAt: null}, NOW)).toBe(false);
        expect(windowEligible({...ready, inputAt: null}, NOW)).toBe(false);
    });

    it("前台报告过了 90 秒、输入过了 15 分钟：不合格", () => {
        expect(windowEligible(ready, NOW + PRESENCE_TTL_MS + 1)).toBe(false);
        expect(windowEligible({...ready, reportedAt: NOW + INPUT_WITHIN_MS}, NOW + INPUT_WITHIN_MS)).toBe(true);
        expect(windowEligible({...ready, reportedAt: NOW + INPUT_WITHIN_MS + 1}, NOW + INPUT_WITHIN_MS + 1)).toBe(false);
    });
});

describe("写不下“邀请过”时不交出邀请（失败表）", () => {
    let root = "";
    let close: (() => Promise<void>) | null = null;

    afterEach(async () => {
        await close?.();
        close = null;
        if (root !== "") await rm(root, {recursive: true, force: true});
        root = "";
    });

    it("存储写不进：不把邀请交给窗口、这次运行不算邀请过、记录不变；写得进之后照常邀请", async () => {
        root = await createTestTmpRoot("neuro-book-feedback", "inviter");
        const record = await openStateRecord(root);
        close = record.close;
        await record.handle.update(() => listed("a"));
        const writes = {fail: true};
        const store = new FeedbackStore(failingWrites(record.handle, writes), () => NOW);
        // 一个合格的窗口：订阅着邀请，前台，刚报告过、刚有过输入；交到它手里的邀请记在 `received`。
        const slot = new WindowSlot(eventSource<Invite>());
        const received: Invite[] = [];
        await slot.invites.subscribe(undefined, {next: (invite) => void received.push(invite)}, {signal: new AbortController().signal});
        slot.report({foreground: true, input: true}, NOW);
        const warnings: string[] = [];
        const inviter = new Inviter({
            store,
            now: () => NOW,
            allowed: () => true,
            facts: () => LOCAL,
            windows: () => [slot],
            changed: () => undefined,
            warn: (event) => void warnings.push(event),
        });

        await inviter.evaluate();
        expect(received).toEqual([]);
        expect(inviter.invitedThisRun).toBe(false);
        expect(warnings).toContain("feedback.state-unwritable");
        const unchanged = await store.read();
        expect(unchanged.ok && [markOf(unchanged.state, "a"), unchanged.state.lastInviteAt]).toEqual([null, null]);

        // 对照：写得进之后同一个窗口收到邀请，记录里写下“邀请过”。
        writes.fail = false;
        await inviter.evaluate();
        expect(received.map((invite) => invite.surveyId)).toEqual(["a"]);
        const written = await store.read();
        expect(written.ok && [markOf(written.state, "a"), written.state.lastInviteAt]).toEqual(["invited", NOW]);
    });
});
