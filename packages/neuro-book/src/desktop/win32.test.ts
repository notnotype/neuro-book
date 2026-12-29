/**
 * Windows 窗口外框与最小尺寸共享子类化挂载逻辑（`desktop/src/bun/win32.ts` 与 `min-size.c` 的契约核验）：
 * - `MIN_SIZE_IMPORTS` 与 `min-size.c` 里 `user32` 结构体字段顺序 100% 一致；
 * - `adoptCustomFrame` 即便样式已含 `WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX` 也必须装上共享过程、写 `nbook.frame` 并发 `SWP_FRAMECHANGED`；
 * - `adoptCustomFrame` 与 `setMinimumSize` 共用同一子类化，不重复 `SetWindowLongPtrW`；退回系统标题栏的窗口只写 `nbook.minsize`、不写 `nbook.frame`。
 */

import {describe, expect, it} from "bun:test";
import {toArrayBuffer} from "bun:ffi";
import type {Pointer} from "bun:ffi";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

import {createWindowHookController, MIN_SIZE_IMPORTS} from "../../desktop/src/bun/win32";
import type {WindowHookUser32} from "../../desktop/src/bun/win32";

const GWL_STYLE = -16;
const GWLP_WNDPROC = -4;
const WS_CAPTION = 0x00c0_0000n;
const WS_THICKFRAME = 0x0004_0000n;
const WS_SYSMENU = 0x0008_0000n;
const WS_MINIMIZEBOX = 0x0002_0000n;
const WS_MAXIMIZEBOX = 0x0001_0000n;
const SWP_FRAMECHANGED = 0x0020;
const SWP_ASYNCWINDOWPOS = 0x4000;

const HWND = 0x1000 as unknown as Pointer;
const ORIGINAL_PROC = 0x4000n;
const HOOK_PROC = 0x9000n;

function readWide(pointer: Pointer): string {
    const units = new Uint16Array(toArrayBuffer(pointer, 0, 64));
    const end = units.indexOf(0);
    return String.fromCharCode(...(end === -1 ? units : units.slice(0, end)));
}

function createFakeUser32(initialStyle: bigint) {
    const props = new Map<string, bigint>();
    const setPosCalls: number[] = [];
    const setWndProcCalls: bigint[] = [];
    let style = initialStyle;
    let wndProc = ORIGINAL_PROC;
    let alive = true;
    let raceProc: bigint | null = null;

    const lib: WindowHookUser32 = {
        GetWindowLongPtrW(_hwnd, index) {
            if (index === GWL_STYLE) return style;
            if (index === GWLP_WNDPROC) return wndProc;
            return 0n;
        },
        SetWindowLongPtrW(_hwnd, index, value) {
            if (index === GWL_STYLE) {
                const previous = style;
                style = value;
                return previous;
            }
            if (index === GWLP_WNDPROC) {
                setWndProcCalls.push(value);
                if (raceProc !== null) {
                    const raced = raceProc;
                    raceProc = null;
                    wndProc = value;
                    return raced;
                }
                const previous = wndProc;
                wndProc = value;
                return previous;
            }
            return 0n;
        },
        SetWindowPos(_hwnd, _after, _x, _y, _cx, _cy, flags) {
            setPosCalls.push(flags);
            return true;
        },
        IsWindow: () => alive,
        SetPropW(_hwnd, name, value) {
            props.set(readWide(name), value);
            return true;
        },
        RemovePropW(_hwnd, name) {
            const key = readWide(name);
            const value = props.get(key) ?? 0n;
            props.delete(key);
            return value === 0n ? null : (Number(value) as unknown as Pointer);
        },
        GetPropW(_hwnd, name) {
            const value = props.get(readWide(name)) ?? 0n;
            return value === 0n ? null : (Number(value) as unknown as Pointer);
        },
    };

    return {
        lib,
        props,
        setPosCalls,
        setWndProcCalls,
        getStyle: () => style,
        getWndProc: () => wndProc,
        setWndProc: (next: bigint) => { wndProc = next; },
        setAlive: (next: boolean) => { alive = next; },
        simulateRaceOnce: (otherProc: bigint) => { raceProc = otherProc; },
    };
}

describe("win32.ts 与 min-size.c 函数表对齐", () => {
    it("MIN_SIZE_IMPORTS 与 min-size.c 的 user32 函数指针顺序完全一致", () => {
        const source = readFileSync(fileURLToPath(new URL("../../desktop/src/bun/min-size.c", import.meta.url)), "utf8");
        const match = /static\s+struct\s*\{([\s\S]*?)\}\s*user32;/u.exec(source);
        expect(match).not.toBeNull();
        const names = [...match![1]!.matchAll(/\(\*(\w+)\)\s*\(/gu)].map((item) => item[1]);
        expect(names).toEqual([...MIN_SIZE_IMPORTS]);
    });
});

describe("createWindowHookController 共享子类化行为", () => {
    it("样式已含 WS_SYSMENU|WS_MINIMIZEBOX|WS_MAXIMIZEBOX（Electrobun 2.0.8）时仍安装窗口过程、写 nbook.frame 并发 SWP_FRAMECHANGED", () => {
        const fake = createFakeUser32(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        let compiles = 0;
        const controller = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => {
                compiles += 1;
                return {lib: {close() {}}, proc: HOOK_PROC};
            },
        });

        expect(controller.adoptCustomFrame(HWND, "min-size.c")).toEqual([]);
        expect(compiles).toBe(1);
        expect(fake.getWndProc()).toBe(HOOK_PROC);
        expect(fake.setWndProcCalls).toEqual([HOOK_PROC]);
        expect(fake.props.get("nbook.wndproc")).toBe(ORIGINAL_PROC);
        expect(fake.props.get("nbook.frame")).toBe(1n);
        expect(fake.props.has("nbook.minsize")).toBe(false);
        expect(fake.setPosCalls).toHaveLength(1);
        expect((fake.setPosCalls[0]! & (SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS))).toBe(SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS);
    });

    it("样式缺位时补齐样式并安装窗口过程，合并发一次 SWP_FRAMECHANGED", () => {
        const fake = createFakeUser32(WS_CAPTION | WS_THICKFRAME);
        const controller = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => ({lib: {close() {}}, proc: HOOK_PROC}),
        });

        expect(controller.adoptCustomFrame(HWND, "min-size.c")).toEqual([]);
        expect(fake.getStyle()).toBe(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        expect(fake.props.get("nbook.frame")).toBe(1n);
        expect(fake.setPosCalls).toHaveLength(1);
    });

    it("同一窗口先 adoptCustomFrame 再 setMinimumSize（及再次更新）：复用同一子类化，不重复 SetWindowLongPtrW", () => {
        const fake = createFakeUser32(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        const controller = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => ({lib: {close() {}}, proc: HOOK_PROC}),
        });

        expect(controller.adoptCustomFrame(HWND, "min-size.c")).toEqual([]);
        expect(controller.setMinimumSize(HWND, {width: 800, height: 560}, "min-size.c")).toEqual([]);
        // 即使外部在我们之上再次子类化，只要 nbook.wndproc 属性仍在，也不应重新挂钩造成无限递归。
        fake.setWndProc(0xbeefn);
        expect(controller.setMinimumSize(HWND, {width: 900, height: 600}, "min-size.c")).toEqual([]);

        expect(fake.setWndProcCalls).toEqual([HOOK_PROC]);
        expect(fake.props.get("nbook.frame")).toBe(1n);
        expect(fake.props.get("nbook.minsize")).toBe((900n << 16n) | 600n);
        expect(fake.props.get("nbook.wndproc")).toBe(ORIGINAL_PROC);
    });

    it("退回系统标题栏窗口只调用 setMinimumSize：安装最小尺寸，不置 nbook.frame", () => {
        const fake = createFakeUser32(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        const controller = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => ({lib: {close() {}}, proc: HOOK_PROC}),
        });

        expect(controller.setMinimumSize(HWND, {width: 800, height: 560}, "min-size.c")).toEqual([]);
        expect(fake.setWndProcCalls).toEqual([HOOK_PROC]);
        expect(fake.props.get("nbook.minsize")).toBe((800n << 16n) | 560n);
        expect(fake.props.has("nbook.frame")).toBe(false);
    });

    it("编译失败缓存按 frame 与 minsize 分别报一次诊断；SetWindowLongPtrW 竞态被改写时恢复原过程并清理属性", () => {
        const fake = createFakeUser32(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        let compiles = 0;
        const failing = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => {
                compiles += 1;
                return "tcc failed";
            },
        });
        // 启动窗 adoptCustomFrame 先消费 frame 通道后，产品窗 setMinimumSize 仍必须报一次 minsize 通道诊断（desktop-shell.md 输出 10）。
        expect(failing.adoptCustomFrame(HWND, "min-size.c")).toEqual(["tcc failed"]);
        expect(failing.adoptCustomFrame(HWND, "min-size.c")).toEqual([]);
        expect(failing.setMinimumSize(HWND, {width: 800, height: 560}, "min-size.c")).toEqual(["tcc failed"]);
        expect(failing.setMinimumSize(HWND, {width: 800, height: 560}, "min-size.c")).toEqual([]);
        expect(compiles).toBe(1);
        expect(fake.setPosCalls).toEqual([]);

        const racing = createWindowHookController({
            platform: "win32",
            library: () => fake.lib,
            compile: () => ({lib: {close() {}}, proc: HOOK_PROC}),
        });
        fake.simulateRaceOnce(0x7777n);
        expect(racing.adoptCustomFrame(HWND, "min-size.c")).toEqual(["window procedure changed while installing the window hook"]);
        expect(fake.getWndProc()).toBe(0x7777n);
        expect(fake.props.size).toBe(0);
    });
});
