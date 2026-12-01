/**
 * 取问卷清单（docs/specs/feedback/surveys.md 输出 1 到 4；protocol 的问卷格式与边界与兼容）。
 *
 * 清单的解析是纯函数，按表测。取清单的 `ListFetcher` 用真的：状态记录经真实的 `nbook.storage`，请求经真实的 `fetch`（直连）发到真实的
 * 反馈模块（`testing/ingest.ts`），限流与过大的回应用脚本化的回应造。时钟是手动的。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {localDate} from "nbook/shared/local-date";

import {AUTO_DELAY_MIN_MS, LIST_READ_LIMIT, ListFetcher, MANUAL_MIN_INTERVAL_MS, parseSurveyList} from "./backend/fetcher";
import {FeedbackStore, initialState} from "./backend/state";
import type {FeedbackState} from "./shared/contracts";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {at, DAY, openStateRecord, storedSurvey, surveyContent} from "./testing/samples";

/** 本机时区的 2026-12-01 12:00：推几个小时不跨本机日。 */
const NOW = new Date(2026, 11, 1, 12, 0, 0).getTime();
const MINUTE = 60_000;

describe("清单的解析（输出 3、4）", () => {
    const list = (surveys: unknown[], extra: Record<string, unknown> = {}): string => JSON.stringify({serverTime: at(NOW), surveys, ...extra});

    it("合格的存下、只留认识的字段；不合格的、题型或邀请条件不认识的只跳过那一份", () => {
        const good = storedSurvey("good", NOW + DAY);
        const withExtra = {...storedSurvey("extra", NOW + DAY), banner: "new", questions: good.questions.map((question) => ({...question, hint: "new"}))};
        const unknownKind = {...storedSurvey("kind", NOW + DAY), questions: [{id: "rank", kind: "ranking", prompt: "排个序", required: true, options: []}]};
        const unknownAudience = {...storedSurvey("audience", NOW + DAY), audience: {form: ["desktop"]}};
        const broken = {...storedSurvey("broken", NOW + DAY), questions: []};
        const parsed = parseSurveyList(list([good, unknownKind, withExtra, unknownAudience, broken]));
        expect(parsed?.surveys.map((survey) => survey.id)).toEqual(["good", "extra"]);
        expect(parsed?.surveys[1]).toEqual(storedSurvey("extra", NOW + DAY));
        expect(parsed?.skipped).toBe(3);
        expect(parsed?.serverTime).toBe(Date.parse(at(NOW)));
    });

    it("多于 5 份时只留前 5 份", () => {
        const parsed = parseSurveyList(list(Array.from({length: 7}, (_, index) => storedSurvey(`s${String(index)}`, NOW + DAY))));
        expect(parsed?.surveys.map((survey) => survey.id)).toEqual(["s0", "s1", "s2", "s3", "s4"]);
    });

    it("外壳里多出不认识的字段照样取到；外壳不合协议时整份算失败", () => {
        expect(parseSurveyList(list([storedSurvey("s", NOW + DAY)], {nextFetchHint: 3600}))?.surveys).toHaveLength(1);
        for (const text of ["[]", "null", "not json", JSON.stringify({surveys: []}), JSON.stringify({serverTime: at(NOW), surveys: {}}), JSON.stringify({serverTime: "yesterday", surveys: []}), JSON.stringify({serverTime: "2026-02-30T00:00:00Z", surveys: []})]) {
            expect(parseSurveyList(text)).toBeNull();
        }
    });
});

describe("ListFetcher（真实存储、真实反馈模块）", () => {
    let root = "";
    let clock: ManualClock;
    let ingest: TestFeedbackIngest;
    const closers: Array<() => Promise<void>> = [];

    beforeEach(async () => {
        root = await createTestTmpRoot("neuro-book-feedback", "fetcher");
        clock = new ManualClock();
        clock.advance(NOW);
        await mkdir(join(root, "ingest"));
        ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
    });

    afterEach(async () => {
        for (const close of closers.splice(0).reverse()) await close();
        await ingest.shutdown();
        await rm(root, {recursive: true, force: true});
    });

    const direct = ((input: string | URL | Request, init?: RequestInit) => fetch(input, {...init, proxy: false} as RequestInit)) as typeof fetch;

    /** 开一个取清单的；同一个 `dir` 再开一次就是重启。`random` 为 0 时自动取排在 1 分钟。 */
    async function open(options: {readonly dir?: string; readonly auto?: boolean} = {}): Promise<{fetcher: ListFetcher; store: FeedbackStore; warnings: string[]}> {
        const record = await openStateRecord(join(root, options.dir ?? "state"));
        await record.handle.update((current) => current ?? initialState("2026-11-01"));
        const store = new FeedbackStore(record.handle, () => clock.now());
        const stop = new AbortController();
        const warnings: string[] = [];
        const fetcher = new ListFetcher({
            store,
            clock,
            random: () => 0,
            origin: ingest.origin,
            request: {fetch: direct, clock, signal: stop.signal},
            networkOk: () => true,
            autoOk: () => options.auto ?? true,
            changed: () => undefined,
            warn: (event) => void warnings.push(event),
        });
        closers.push(async () => {
            fetcher.stop();
            stop.abort();
            await fetcher.settled();
            await record.close();
        });
        return {fetcher, store, warnings};
    }

    const stateOf = async (store: FeedbackStore): Promise<FeedbackState> => {
        const read = await store.read();
        if (!read.ok) throw new Error(`state unreadable: ${read.detail}`);
        return read.state;
    };

    it("手动取：取到后存下清单与服务端时间差；距上一次成功 1 小时以内不再发请求，超过才取", async () => {
        const survey = await ingest.publish(surveyContent(NOW + DAY));
        const {fetcher, store} = await open({auto: false});
        expect(await fetcher.fetch("manual")).toBe("fetched");
        const state = await stateOf(store);
        expect(state.list?.surveys.map((item) => item.id)).toEqual([survey]);
        expect(state.lastSuccessAt).toBe(NOW);
        expect(ingest.requests).toHaveLength(1);

        clock.advance(MANUAL_MIN_INTERVAL_MS);
        expect(await fetcher.fetch("manual")).toBe("skipped");
        expect(ingest.requests).toHaveLength(1);
        clock.advance(1);
        expect(await fetcher.fetch("manual")).toBe("fetched");
        expect(ingest.requests).toHaveLength(2);
    });

    it("被限流：Retry-After 的时刻存下，之前手动取不发请求，之后照常取", async () => {
        const {fetcher, store} = await open({auto: false});
        ingest.script({status: 429, headers: {"retry-after": "600"}, body: JSON.stringify({code: "rate_limited"})});
        expect(await fetcher.fetch("manual")).toBe("failed");
        expect((await stateOf(store)).fetchNotBefore).toBe(NOW + 600_000);
        expect(fetcher.stale).toBe(true);

        clock.advance(600_000 - 1);
        expect(await fetcher.fetch("manual")).toBe("skipped");
        expect(ingest.requests).toHaveLength(1);
        clock.advance(1);
        expect(await fetcher.fetch("manual")).toBe("fetched");
        expect([fetcher.stale, (await stateOf(store)).fetchNotBefore]).toEqual([false, null]);
    });

    it("回应体超过 400 KiB：算失败，本机清单保留", async () => {
        const survey = await ingest.publish(surveyContent(NOW + DAY));
        const {fetcher, store, warnings} = await open({auto: false});
        expect(await fetcher.fetch("manual")).toBe("fetched");
        clock.advance(MANUAL_MIN_INTERVAL_MS + 1);
        ingest.script({status: 200, body: JSON.stringify({serverTime: at(NOW), surveys: [], pad: "x".repeat(LIST_READ_LIMIT)})});
        expect(await fetcher.fetch("manual")).toBe("failed");
        expect((await stateOf(store)).list?.surveys.map((item) => item.id)).toEqual([survey]);
        expect([fetcher.stale, warnings.includes("feedback.fetch-failed")]).toEqual([true, true]);
    });

    it("自动取：排在启动后至少 1 分钟；取过之后同一个本机日重开不再自动取", async () => {
        await ingest.publish(surveyContent(NOW + DAY));
        const first = await open();
        await first.fetcher.armAuto();
        clock.advance(AUTO_DELAY_MIN_MS - 1);
        // 到点的回调在 `advance` 里同步把请求记成在途；这里等它（若有）结束，没到点时立刻返回。
        await first.fetcher.settled();
        expect(ingest.requests).toHaveLength(0);
        clock.advance(1);
        await waitUntil("the automatic fetch is stored", async () => (await stateOf(first.store)).list !== null);
        expect((await stateOf(first.store)).lastAutoFetchDay).toBe(localDate(clock.now()));
        for (const close of closers.splice(0).reverse()) await close();

        clock.advance(10 * MINUTE);
        const second = await open();
        expect(await second.fetcher.fetch("auto")).toBe("skipped");
        expect(ingest.requests).toHaveLength(1);
    });
});
