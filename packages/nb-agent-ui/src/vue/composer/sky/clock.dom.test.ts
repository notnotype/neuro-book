/** 思考星空的时钟：什么时候跑、什么时候停、什么时候发光波。帧由测试一格一格推进，场景是只记账的真对象。 */

import {describe, expect, it} from "vitest";

import {withAura} from "./aura";
import {createSkyClock, type SkyInput, type SkyScene} from "./clock";

const SIX = ["off", "low", "medium", "high", "xhigh", "max"];

/** 一块手动推进的屏幕：60 赫兹。位置每帧走完剩下的一半，像真的场景那样要几帧才到位。 */
function stage(level: string, levels: readonly string[] = SIX) {
    let now = 0;
    let next = 0;
    let position = levels.indexOf(level);
    let draws = 0;
    const queue = new Map<number, (now: number) => void>();
    const page = {visible: true, reduced: false};
    const landed: [number, boolean][] = [];
    const go = (input: SkyInput): boolean => {
        position += (input.target - position) / 2;
        if (Math.abs(input.target - position) < 0.01) position = input.target;
        return position !== input.target;
    };
    const scene: SkyScene = {
        rest: (input) => { position = Math.round(input.target); },
        advance: (_seconds, input) => go(input),
        position: () => position,
        land: (index, wave) => { landed.push([index, wave]); },
        draw: () => { draws += 1; },
    };
    const clock = createSkyClock({
        scene,
        levels,
        index: levels.indexOf(level),
        own: false,
        request: (callback) => {
            queue.set(++next, callback);
            return next;
        },
        cancel: (handle) => { queue.delete(handle); },
        now: () => now,
        visible: () => page.visible,
        reduced: () => page.reduced,
    });
    return {
        clock,
        page,
        landed,
        position: () => position,
        /** 推进这么多毫秒，交回画了几次、循环跑了几帧。 */
        run(ms: number) {
            const before = draws;
            let frames = 0;
            for (const end = now + ms; now < end;) {
                now += 1000 / 60;
                const callbacks = [...queue.values()];
                queue.clear();
                if (callbacks.length > 0) frames += 1;
                for (const callback of callbacks) callback(now);
            }
            return {frames, draws: draws - before};
        },
    };
}

describe("光波", () => {
    it("用户拨到中间任何一档都不发，拨到最高档发一次；停着不再发", () => {
        const view = stage("off");
        for (const level of ["low", "medium", "high", "xhigh"]) {
            view.clock.settle(SIX.indexOf(level), true, true);
            view.run(1000);
        }
        expect(view.landed).toEqual([[1, false], [2, false], [3, false], [4, false]]);
        expect(view.clock.waves()).toBe(0);
        view.clock.settle(5, true, true);
        view.run(10_000);
        expect(view.landed.at(-1)).toEqual([5, true]);
        expect(view.clock.waves()).toBe(1);
    });

    it("模型最高只到“高”时，“高”就是最高档：落位发光波", () => {
        const view = stage("low", ["low", "medium", "high"]);
        view.clock.settle(2, true, true);
        view.run(1000);
        expect(view.clock.waves()).toBe(1);
    });

    it("宿主改到最高档、保存失败退回最高档都不发", () => {
        const view = stage("low");
        view.clock.settle(5, true, false);
        view.run(1000);
        expect(view.position()).toBe(5);
        expect(view.clock.waves()).toBe(0);
    });

    it("拖动经过最高档不发，松手停在最高档才发", () => {
        const view = stage("low");
        view.clock.drag(5);
        view.clock.settle(5, true, true);
        view.run(500);
        expect(view.clock.waves()).toBe(0);
        view.clock.drag(3);
        view.clock.settle(3, true, true);
        view.clock.release(3);
        view.run(500);
        expect(view.clock.waves()).toBe(0);
        view.clock.drag(4.8);
        view.clock.settle(5, true, true);
        view.clock.release(5);
        view.run(500);
        expect(view.clock.waves()).toBe(1);
    });

    it("已经在最高档，再往外硬拉、松手弹回来：不再发", () => {
        const view = stage("low");
        view.clock.settle(5, true, true);
        view.run(1000);
        expect(view.clock.waves()).toBe(1);
        view.clock.drag(9);
        view.run(200);
        view.clock.release(5);
        view.run(1000);
        expect(view.clock.waves()).toBe(1);
        // 拨走再拨回来是新的一次。
        for (const index of [3, 5]) {
            view.clock.settle(index, true, true);
            view.run(1000);
        }
        expect(view.clock.waves()).toBe(2);
    });
});

describe("气场", () => {
    it("跟着仪器的主星走；仪器停了、气场还没跟上时接着跑；只有光波那次落位才告诉它", () => {
        const seen: (string | number)[] = [];
        let busy = true;
        const scene: SkyScene = {rest: () => undefined, advance: () => false, position: () => 4, land: (index) => { seen.push(`仪器 ${String(index)}`); }, draw: () => { seen.push("画仪器"); }};
        const both = withAura(scene, {rest: (at) => { seen.push(at); }, advance: (_seconds, at) => { seen.push(at); return busy; }, land: (index) => { seen.push(`气场 ${String(index)}`); }, draw: () => { seen.push("画气场"); }});
        const input: SkyInput = {target: 4, dragging: false, own: true};
        both.rest(input);
        expect(both.advance(0.016, input)).toBe(true);
        busy = false;
        expect(both.advance(0.016, input)).toBe(false);
        both.land(4, false);
        both.land(5, true);
        both.draw(0);
        expect(seen).toEqual([4, 4, 4, "仪器 4", "仪器 5", "气场 5", "画仪器", "画气场"]);
    });
});

describe("帧", () => {
    it("停在关、极低、低：一帧都不跑；从高档退下来，停稳后也归零", () => {
        for (const level of ["off", "minimal", "low"]) expect(stage(level, ["off", "minimal", "low", "high"]).run(1000)).toEqual({frames: 0, draws: 0});
        const view = stage("max");
        expect(view.run(500).frames).toBeGreaterThan(20);
        view.clock.settle(0, true, true);
        view.run(1000);
        expect(view.clock.running()).toBe(false);
        expect(view.run(1000)).toEqual({frames: 0, draws: 0});
    });

    it("高档头 4 秒每帧都画，之后降到一半；一操作就回到满速", () => {
        for (const level of ["high", "xhigh", "max"]) {
            const view = stage(level);
            expect(view.run(3900).draws).toBeGreaterThan(230);
            view.run(200);
            const calm = view.run(1000).draws;
            expect(calm).toBeGreaterThanOrEqual(28);
            expect(calm).toBeLessThanOrEqual(32);
            view.clock.settle(level === "high" ? 4 : 3, true, true);
            expect(view.run(1000).draws).toBeGreaterThan(57);
        }
    });

    it("页面到后台、开着减弱动效：立刻归零，换档直接到位、不发光波；回来接着跑", () => {
        for (const key of ["visible", "reduced"] as const) {
            const view = stage("max");
            view.run(100);
            view.page[key] = key === "reduced";
            view.clock.refresh();
            expect(view.clock.running()).toBe(false);
            expect(view.run(1000)).toEqual({frames: 0, draws: 0});
            view.clock.settle(3, true, true);
            expect(view.position()).toBe(3);
            view.clock.settle(5, true, true);
            expect(view.clock.waves()).toBe(0);
            view.page[key] = key !== "reduced";
            view.clock.refresh();
            expect(view.run(500).frames).toBeGreaterThan(20);
        }
    });

    it("停掉之后归零，再换档也不起来", () => {
        const view = stage("max");
        view.clock.stop();
        view.clock.settle(3, true, true);
        expect(view.run(1000)).toEqual({frames: 0, draws: 0});
    });
});
