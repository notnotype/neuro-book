/**
 * 检查的单次执行与节流（update-service.ts，plugin-sources 输出 17 与“状态与转换”的时序）：检查器是一个记数的替身（接口只有
 * `check`），检查状态用真实的文件。真实检查器的行为在 `updates.test.ts`。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {openUpdateStore} from "nbook/plugin-platform/backend/sources/updates";
import type {UpdateChecker, UpdateTarget} from "nbook/plugin-platform/backend/sources/updates";

import {createUpdateService, MANUAL_CHECK_INTERVAL_MS} from "./update-service";

let tmp = "";
let cases = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-update-service", "检查更新的服务");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function harness(options: {readonly targets?: () => Promise<ReadonlyArray<UpdateTarget>>} = {}) {
    cases += 1;
    const file = join(tmp, `updates-${String(cases)}.json`);
    const store = await openUpdateStore(file);
    const clock = new ManualClock();
    const calls = {count: 0, signals: [] as Array<AbortSignal | undefined>};
    let gate: PromiseWithResolvers<void> | null = null;
    const checker: UpdateChecker = {
        check: async (_targets, signal) => {
            calls.count += 1;
            calls.signals.push(signal);
            if (gate !== null) await gate.promise;
            store.setCheckedAt(clock.now());
            return [];
        },
    };
    const service = createUpdateService({store, checker, targets: options.targets ?? (() => Promise.resolve([])), now: () => clock.now()});
    return {file, store, clock, calls, service, hold: () => void (gate = Promise.withResolvers<void>()), release: () => gate?.resolve()};
}

describe("检查服务", () => {
    it("进行中再请求得到的是同一次检查的结果：自动与手动不会同时进行", async () => {
        const {service, calls, hold, release} = await harness();
        hold();

        const auto = service.check("auto");
        const manual = service.check("manual");
        release();

        expect(await Promise.all([auto, manual])).toEqual([{checkedAt: 0, throttled: false}, {checkedAt: 0, throttled: false}]);
        expect(calls.count).toBe(1);
    });

    it("手动检查两次之间至少隔 1 分钟：间隔内不联网，交回上次的结果；满了再查", async () => {
        const {service, calls, clock} = await harness();
        expect(await service.check("manual")).toEqual({checkedAt: 0, throttled: false});

        clock.advance(MANUAL_CHECK_INTERVAL_MS - 1);
        expect(await service.check("manual")).toEqual({checkedAt: 0, throttled: true});
        expect(calls.count).toBe(1);

        clock.advance(1);
        expect(await service.check("manual")).toEqual({checkedAt: MANUAL_CHECK_INTERVAL_MS, throttled: false});
        expect(calls.count).toBe(2);
    });

    it("固定状态变了之后，下一次手动检查不等满间隔，只放行一次", async () => {
        const {service, calls, clock} = await harness();
        await service.check("manual");
        clock.advance(1);
        expect(await service.check("manual")).toMatchObject({throttled: true});

        service.releaseManualInterval();
        expect(await service.check("manual")).toMatchObject({throttled: false});
        expect(calls.count).toBe(2);
        expect(await service.check("manual")).toMatchObject({throttled: true});
        expect(calls.count).toBe(2);
    });

    it("自动检查不受这条间隔限制，也不占手动检查的间隔", async () => {
        const {service, calls, clock} = await harness();
        await service.check("auto");
        clock.advance(1);
        await service.check("auto");
        expect(await service.check("manual")).toMatchObject({throttled: false});
        expect(calls.count).toBe(3);
    });

    it("检查完把状态落盘；读不到登记表时这次检查失败，之后可以重试", async () => {
        let broken = true;
        const {service, file, calls} = await harness({targets: () => (broken ? Promise.reject(new Error("registry-failed")) : Promise.resolve([]))});
        await expect(service.check("auto")).rejects.toThrow("registry-failed");
        expect(calls.count).toBe(0);

        broken = false;
        await service.check("auto");
        expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({schema: "plugin-sources.updates/v1", checkedAt: 0});
    });

    it("停止：中止进行中的检查并等它结束", async () => {
        const {service, calls, hold, release} = await harness();
        hold();
        const running = service.check("auto");
        await waitUntil("检查器收到了取消信号", () => calls.signals.length === 1);
        expect(calls.signals[0]!.aborted).toBe(false);

        const stopping = service.stop();
        expect(calls.signals[0]!.aborted).toBe(true);
        release();
        await stopping;
        await running;
    });

    it("调用方给的信号中止这一次检查；停止之后的检查不再调用检查器", async () => {
        const {service, calls, hold, release} = await harness();
        hold();
        const caller = new AbortController();
        const running = service.check("auto", caller.signal);
        await waitUntil("检查器开始检查", () => calls.signals.length === 1);
        caller.abort();
        expect(calls.signals[0]!.aborted).toBe(true);
        release();
        await running;

        await service.stop();
        await service.check("manual");
        await service.check("auto");
        expect(calls.count).toBe(1);
    });
});
