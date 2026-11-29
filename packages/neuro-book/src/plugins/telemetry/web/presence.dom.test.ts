/**
 * 窗口的在场信号（`web/presence.ts`；docs/specs/telemetry/client.md 输出 11）：指针按下、按键之后调服务端的 `presence()`，至多每分钟
 * 一次。
 *
 * 窗口停下时摘掉监听这一条没有黑盒用例：停下之后入口的远程调用到不了链路、也不记诊断，摘没摘掉从外面看不出来（删掉摘除的变异
 * 照样通过），只靠 `presence.ts` 的 `onStop`。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端遥测与存储，`bun:sqlite` 在这里换成 `node:sqlite`；不起写入口，地址为空）：
 * 窗口装遥测的窗口入口，事件发在 happy-dom 的文档上。调了几次在窗口的链路上数请求帧（`files/testing/tap.ts`）；时间走场地的手动时钟。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";

import {descriptor} from "../plugin";
import {telemetryContract} from "../shared/contracts";
import {telemetryWorld} from "../testing/world";
import type {TelemetryWorld} from "../testing/world";
import {telemetryWindowPlugin} from "./plugin";
import {PRESENCE_INTERVAL_MS} from "./presence";

let root = "";
let counter = 0;
let world: TelemetryWorld | null = null;

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "presence");
});
afterEach(async () => {
    await world?.close();
    world = null;
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

interface Opened {
    readonly clock: ManualClock;
    readonly tap: LinkTap;
}

/** 能往回拨的手动时钟：`now()` 比推进的总量少 `back`。 */
class RewindableClock extends ManualClock {
    back = 0;
    override now(): number {
        return super.now() - this.back;
    }
}

async function open(clock: ManualClock = new ManualClock()): Promise<Opened> {
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    counter += 1;
    world = await telemetryWorld(join(root, `app-${String(counter)}`), clock);
    const tap = createLinkTap();
    await world.settings.window("w1", [definitionAt("browser", descriptor, telemetryWindowPlugin)], {bound: false, wrapLink: tap.wrap});
    return {clock, tap};
}

function presenceCalls(tap: LinkTap): number {
    return tap.requests.filter((request) => request.contract === telemetryContract.id && request.method === "presence").length;
}

function pointerDown(): void {
    document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
}

function keyDown(): void {
    document.body.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
}

describe("窗口的在场信号（client.md 输出 11）", () => {
    it("指针按下、按键都报；一分钟之内的操作只报第一次", async () => {
        const {clock, tap} = await open();
        expect(presenceCalls(tap)).toBe(0);

        pointerDown();
        await waitUntil("the first presence() is sent", () => presenceCalls(tap) === 1);
        clock.advance(PRESENCE_INTERVAL_MS - 1);
        keyDown();
        pointerDown();
        // 再往后满一分钟的那次按键报出去时，前面两次要是也报了，计数会是 4。
        clock.advance(1);
        keyDown();
        await waitUntil("the presence() after a minute is sent", () => presenceCalls(tap) >= 2);
        expect(presenceCalls(tap)).toBe(2);
    });

    it("墙钟往回拨过之后的操作照样报，不等时钟追上上一次的时刻", async () => {
        const rewindable = new RewindableClock();
        const {clock, tap} = await open(rewindable);
        pointerDown();
        await waitUntil("the first presence() is sent", () => presenceCalls(tap) === 1);
        rewindable.back = 24 * 60 * 60_000;
        clock.advance(PRESENCE_INTERVAL_MS);
        keyDown();
        await waitUntil("the presence() after the clock went back is sent", () => presenceCalls(tap) === 2);
        // 拨回之后照样一分钟至多一次。
        keyDown();
        clock.advance(PRESENCE_INTERVAL_MS);
        pointerDown();
        await waitUntil("the next presence() is sent", () => presenceCalls(tap) >= 3);
        expect(presenceCalls(tap)).toBe(3);
    });

    it("页面里拦下事件的处理不挡住在场信号", async () => {
        const {tap} = await open();
        const swallow = (event: Event): void => event.stopPropagation();
        document.body.addEventListener("keydown", swallow);
        try {
            keyDown();
            await waitUntil("presence() is sent", () => presenceCalls(tap) === 1);
        } finally {
            document.body.removeEventListener("keydown", swallow);
        }
    });
});
