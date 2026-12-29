/**
 * 桌面窗口外框纠偏与最小尺寸（docs/specs/runtime/desktop-shell.md 输出 10）的 `desktop/src/bun/min-size.c`，用 bun:ffi 的 cc（与壳运行时编译它的
 * 是同一个 TinyCC）在这里编译：
 * - 纯函数 `nb_min_track`（定义 NB_MIN_SIZE_PURE 只编它）：开发机的显示器多是 100%，DPI 换算与取整只有这里测得到；
 * - 整份源码（大小断言随之生效）与窗口过程：user32 的函数表换成 JSCallback 做的替身，替身照 Win32 的约定读写结构体，覆盖
 *   `WM_NCCALCSIZE`（跨多屏最大化纠偏，绕过 blackboardsh/electrobun#726）、`WM_GETMINMAXINFO` 与 `WM_NCDESTROY`。
 * 窗口过程在真实窗口上的行为由 Windows 验收（w00046 t18 的 evidences）。
 */

import {describe, expect, it} from "bun:test";
import {cc, JSCallback, ptr, toArrayBuffer} from "bun:ffi";
import {fileURLToPath} from "node:url";

import {MIN_SIZE_IMPORTS} from "../../desktop/src/bun/win32";

const source = fileURLToPath(new URL("../../desktop/src/bun/min-size.c", import.meta.url));
const {symbols} = cc({
    source,
    define: {NB_MIN_SIZE_PURE: "1"},
    symbols: {nb_min_track: {args: ["i32", "i32", "u32", "i32", "i32", "i32", "i32", "i32", "i32"], returns: "i64"}},
});

/** 拆开结果：宽在高 32 位，高在低 32 位。 */
function track(...args: [number, number, number, number, number, number, number, number, number]): {width: number; height: number} {
    const packed = BigInt(symbols.nb_min_track(...args));
    return {width: Number(packed >> 32n), height: Number(packed & 0xffffffffn)};
}

describe("nb_min_track", () => {
    it("100%：最小客户区加外框", () => {
        expect(track(800, 560, 96, 16, 8, 2560, 1392, 136, 39)).toEqual({width: 816, height: 568});
    });

    it("125%、150%、175%：按 DPI 换算并向上取整，外框是此刻的物理像素", () => {
        expect(track(800, 560, 120, 20, 10, 0, 0, 0, 0)).toEqual({width: 1020, height: 710});
        expect(track(800, 560, 144, 24, 12, 0, 0, 0, 0)).toEqual({width: 1224, height: 852});
        // 801 × 168 / 96 = 1401.75，向上取整到 1402。
        expect(track(801, 561, 168, 0, 0, 0, 0, 0, 0)).toEqual({width: 1402, height: 982});
    });

    it("DPI 为 0 按 96；外框差为负按 0", () => {
        expect(track(800, 560, 0, -5, -5, 0, 0, 0, 0)).toEqual({width: 800, height: 560});
    });

    it("工作区比最小值小：夹到工作区；工作区不知道（0）时不夹", () => {
        expect(track(800, 560, 120, 20, 10, 1366, 690, 0, 0)).toEqual({width: 1020, height: 690});
        expect(track(800, 560, 96, 16, 8, 0, 0, 0, 0)).toEqual({width: 816, height: 568});
    });

    it("系统已经给的值更大时不往小改", () => {
        expect(track(800, 560, 96, 16, 8, 0, 0, 900, 700)).toEqual({width: 900, height: 700});
    });
});

describe("窗口过程（整份源码，user32 换成替身）", () => {
    const WM_GETMINMAXINFO = 0x24;
    const WM_NCDESTROY = 0x82;
    const WM_NCCALCSIZE = 0x83;
    const HWND = 0x1000;
    const PRIMARY_MONITOR = 0x2000;
    const SECONDARY_4K_MONITOR = 0x2004;
    const full = cc({source, symbols: {nb_init: {args: ["ptr", "u32"], returns: "i32"}, nb_window_proc: {args: ["ptr", "u32", "u64", "i64"], returns: "i64"}}});
    const name = (pointer: number): string => {
        const chars = new Uint16Array(toArrayBuffer(pointer as never, 0, 64));
        return String.fromCharCode(...chars.slice(0, chars.indexOf(0)));
    };
    const ints = (pointer: number, count: number): Int32Array => new Int32Array(toArrayBuffer(pointer as never, 0, count * 4));
    const state = {
        props: new Map<string, number>(),
        zoomed: 0,
        iconic: 0,
        calls: [] as string[],
        monitorFromRectQueries: [] as number[][],
        /** 模拟原过程（Electrobun 2.0.8 的 WM_NCCALCSIZE 缺陷）对 rgrc[0] 的改写。 */
        prevNcCalc: null as ((rgrc0: Int32Array) => void) | null,
    };
    const callbacks = [
        new JSCallback((_prev: number, _hwnd: number, msg: number, wparam: bigint, lparam: bigint) => {
            state.calls.push(`prev ${String(msg)}`);
            if (msg === WM_NCCALCSIZE && wparam === 1n && lparam !== 0n && state.prevNcCalc !== null) {
                state.prevNcCalc(ints(Number(lparam), 4));
            }
            return 7;
        }, {args: ["ptr", "ptr", "u32", "u64", "i64"], returns: "i64"}),
        new JSCallback((_hwnd: number, msg: number) => { state.calls.push(`default ${String(msg)}`); return 9; }, {args: ["ptr", "u32", "u64", "i64"], returns: "i64"}),
        new JSCallback((_hwnd: number, key: number) => state.props.get(name(key)) ?? 0, {args: ["ptr", "ptr"], returns: "u64"}),
        new JSCallback((_hwnd: number, key: number) => { const value = state.props.get(name(key)) ?? 0; state.props.delete(name(key)); return value; }, {args: ["ptr", "ptr"], returns: "u64"}),
        new JSCallback(() => 120, {args: ["ptr"], returns: "u32"}),
        // 外框 1020×710、客户区 1000×700：外框差 20×10。
        new JSCallback((_hwnd: number, rect: number) => { ints(rect, 4).set([0, 0, 1020, 710]); return 1; }, {args: ["ptr", "ptr"], returns: "i32"}),
        new JSCallback((_hwnd: number, rect: number) => { ints(rect, 4).set([0, 0, 1000, 700]); return 1; }, {args: ["ptr", "ptr"], returns: "i32"}),
        new JSCallback(() => state.zoomed, {args: ["ptr"], returns: "i32"}),
        new JSCallback(() => state.iconic, {args: ["ptr"], returns: "i32"}),
        new JSCallback(() => PRIMARY_MONITOR, {args: ["ptr", "u32"], returns: "ptr"}),
        new JSCallback((rect: number) => {
            const values = [...ints(rect, 4)];
            state.monitorFromRectQueries.push(values);
            // 目标矩形在 4K 扩展副屏（top < 0）时返回副屏句柄，否则主屏。
            return values[1]! < 0 ? SECONDARY_4K_MONITOR : PRIMARY_MONITOR;
        }, {args: ["ptr", "u32"], returns: "ptr"}),
        // MONITORINFO：cbSize、rcMonitor、rcWork（偏移 20 起）、dwFlags。
        new JSCallback((monitor: number, info: number) => {
            const work = monitor === SECONDARY_4K_MONITOR ? [0, -340, 3840, 1736] : [0, 0, 1366, 690];
            ints(info, 10).set(work, 5);
            return 1;
        }, {args: ["ptr", "ptr"], returns: "i32"}),
    ];
    const table = new BigUint64Array(callbacks.map((callback) => BigInt(callback.ptr!)));
    const PREV = "nbook.wndproc";
    const MIN = "nbook.minsize";
    const FRAME = "nbook.frame";
    const minmax = (): Int32Array => new Int32Array([0, 0, 0, 0, 0, 0, 136, 39, 4000, 4000]);
    /** 56 字节 NCCALCSIZE_PARAMS（rgrc[3] 共 12 个 int32 + lppos 占 2 个 int32 槽位）。 */
    const nccalc = (rect: readonly [number, number, number, number]): Int32Array => {
        const buf = new Int32Array(14);
        buf.set(rect, 0);
        return buf;
    };
    const send = (msg: number, data: Int32Array | null = null, wparam = 0n): bigint => BigInt(full.symbols.nb_window_proc(HWND as never, msg, wparam, data === null ? 0n : BigInt(ptr(data))));

    it("函数表的项数与 win32.ts 的 MIN_SIZE_IMPORTS 对齐；对不上时不抄、交回 0；对上了交回 1", () => {
        expect(callbacks.length).toBe(MIN_SIZE_IMPORTS.length);
        expect(full.symbols.nb_init(ptr(table), callbacks.length - 1)).toBe(0);
        expect(full.symbols.nb_init(ptr(table), callbacks.length)).toBe(1);
    });

    it("取不到原过程时交给缺省过程；有原过程时先交给它，WM_GETMINMAXINFO 按 DPI 120 加外框、夹到工作区", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.clear();
        state.calls.length = 0;
        state.prevNcCalc = null;
        expect(send(5)).toBe(9n);
        expect(state.calls).toEqual(["default 5"]);
        state.props.set(PREV, 0x3000);
        state.props.set(MIN, 800 * 65536 + 560);
        const info = minmax();
        expect(send(WM_GETMINMAXINFO, info)).toBe(7n);
        // 800 × 120 / 96 + 20 = 1020；560 × 120 / 96 + 10 = 710，夹到工作区高 690。
        expect([info[6], info[7]]).toEqual([1020, 690]);
    });

    it("最大化或最小化时不改最小跟踪尺寸；没有登记最小值时不改", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.set(PREV, 0x3000);
        state.props.set(MIN, 800 * 65536 + 560);
        for (const [zoomed, iconic] of [[1, 0], [0, 1]]) {
            state.zoomed = zoomed!;
            state.iconic = iconic!;
            const info = minmax();
            send(WM_GETMINMAXINFO, info);
            expect([info[6], info[7]]).toEqual([136, 39]);
        }
        state.zoomed = 0;
        state.iconic = 0;
        state.props.delete(MIN);
        const info = minmax();
        send(WM_GETMINMAXINFO, info);
        expect([info[6], info[7]]).toEqual([136, 39]);
    });

    it("WM_NCCALCSIZE 跨屏最大化到 rcWork.top 为负的 4K 副屏：按建议矩形 original 所在显示器直接对齐到工作区", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.clear();
        state.props.set(PREV, 0x3000);
        state.props.set(FRAME, 1);
        state.zoomed = 1;
        state.iconic = 0;
        state.monitorFromRectQueries.length = 0;
        // 模拟 Electrobun 2.0.8 缺陷：DefWindowProcW 按旧 DPI 缩进 8px（少缩了 3px），又误把 top 写成旧主屏的 0。
        state.prevNcCalc = (rect) => rect.set([-3, 0, 3843, 1739]);

        const params = nccalc([-11, -351, 3851, 1747]);
        expect(send(WM_NCCALCSIZE, params, 1n)).toBe(7n);
        expect(state.monitorFromRectQueries).toEqual([[-11, -351, 3851, 1747]]);
        expect([...params.slice(0, 4)]).toEqual([0, -340, 3840, 1736]);
        state.zoomed = 0;
        state.prevNcCalc = null;
    });

    it("WM_NCCALCSIZE 最大化时建议矩形未完整包住工作区则取 max(original.top, mi.work.top) 且夹紧不大于 bottom；非最大化时还原 original.top", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.clear();
        state.props.set(PREV, 0x3000);
        state.props.set(FRAME, 1);

        // 最大化但 original 未包住整个工作区且 original.top < mi.work.top：保留原过程算好的左右底，仅把 top 纠偏为目标屏工作区 top。
        state.zoomed = 1;
        state.prevNcCalc = (rect) => rect.set([10, 0, 2000, 1736]);
        const partial = nccalc([0, -351, 2010, 1747]);
        send(WM_NCCALCSIZE, partial, 1n);
        expect([...partial.slice(0, 4)]).toEqual([10, -340, 2000, 1736]);

        // 第三方分屏工具把窗口置于工作区下方（original.top > mi.work.top）：top 保持 original.top，不越出窗口外框。
        state.prevNcCalc = (rect) => rect.set([10, 0, 2000, 600]);
        const belowWorkTop = nccalc([0, 200, 2010, 610]);
        send(WM_NCCALCSIZE, belowWorkTop, 1n);
        expect([...belowWorkTop.slice(0, 4)]).toEqual([10, 200, 2000, 600]);

        // 极端退化矩形（original.top > params->rgrc[0].bottom）：top 夹紧到 bottom，不倒置客户区。
        state.prevNcCalc = (rect) => rect.set([10, 0, 2000, 150]);
        const clamped = nccalc([0, 200, 2010, 150]);
        send(WM_NCCALCSIZE, clamped, 1n);
        expect([...clamped.slice(0, 4)]).toEqual([10, 150, 2000, 150]);

        // 非最大化：保留原过程算好的左右底边框，把 top 还原为 original.top（去掉原生标题栏）。
        state.zoomed = 0;
        state.prevNcCalc = (rect) => rect.set([108, 151, 1692, 1092]);
        const restored = nccalc([100, 100, 1700, 1100]);
        send(WM_NCCALCSIZE, restored, 1n);
        expect([...restored.slice(0, 4)]).toEqual([108, 100, 1692, 1092]);
        state.prevNcCalc = null;
    });

    it("WM_NCCALCSIZE 未置 nbook.frame（系统标题栏窗口）或 wparam=0 时原样透传不改写", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.clear();
        state.props.set(PREV, 0x3000);
        state.zoomed = 1;
        state.monitorFromRectQueries.length = 0;
        state.prevNcCalc = (rect) => rect.set([8, 40, 1592, 992]);

        const nativeFrame = nccalc([0, -351, 3851, 1747]);
        send(WM_NCCALCSIZE, nativeFrame, 1n);
        expect([...nativeFrame.slice(0, 4)]).toEqual([8, 40, 1592, 992]);
        expect(state.monitorFromRectQueries).toEqual([]);

        // 即使置了 nbook.frame，wparam == 0 也不改写。
        state.props.set(FRAME, 1);
        const zeroWparam = nccalc([0, -351, 3851, 1747]);
        send(WM_NCCALCSIZE, zeroWparam, 0n);
        expect([...zeroWparam.slice(0, 4)]).toEqual([0, -351, 3851, 1747]);
        expect(state.monitorFromRectQueries).toEqual([]);
        state.zoomed = 0;
        state.prevNcCalc = null;
    });

    it("WM_NCDESTROY：先交给原过程，再删掉 nbook.frame、nbook.minsize 与 nbook.wndproc 三个属性", () => {
        full.symbols.nb_init(ptr(table), callbacks.length);
        state.props.set(PREV, 0x3000);
        state.props.set(MIN, 800 * 65536 + 560);
        state.props.set(FRAME, 1);
        state.calls.length = 0;
        send(WM_NCDESTROY);
        expect(state.calls).toEqual([`prev ${String(WM_NCDESTROY)}`]);
        expect([...state.props.keys()]).toEqual([]);
    });
});
