/**
 * 托盘图标的点击与菜单（docs/specs/runtime/desktop-shell.md 输出 30）的 `desktop/src/bun/tray-menu.c`：用 bun:ffi 的 cc（与壳运行时编译它的是
 * 同一个 TinyCC）编译整份源码，user32 的函数表换成 JSCallback 做的替身。替身的 `TrackPopupMenu` 照 Win32 的约定交回选中项的命令号，
 * 没选交回 0。报来的数经产品的 `traySignal`、`trayCommand` 解释，所以断言的是“用户点了什么、壳要做什么”。
 * 在真实托盘图标上的行为由 Windows 验收。
 */

import {beforeEach, describe, expect, it} from "bun:test";
import {cc, JSCallback, ptr, toArrayBuffer} from "bun:ffi";
import {fileURLToPath} from "node:url";

import {TRAY_LABELS, trayCommand, traySignal} from "./tray";
import type {TraySignal} from "./tray";

const TRAY_MESSAGE = 0x400 + 100;
const WM_MOUSEMOVE = 0x200;
const WM_LBUTTONDOWN = 0x201;
const WM_LBUTTONUP = 0x202;
const WM_RBUTTONUP = 0x205;
const HWND = 0x1000;
const MENU = 0x2000;
const PREVIOUS = 0x3000;

const source = fileURLToPath(new URL("../../desktop/src/bun/tray-menu.c", import.meta.url));
const {symbols} = cc({
    source,
    symbols: {
        nb_init: {args: ["ptr", "u32"], returns: "i32"},
        nb_tray_configure: {args: ["ptr", "ptr", "ptr"], returns: "void"},
        nb_window_proc: {args: ["ptr", "u32", "u64", "i64"], returns: "i64"},
    },
});
const wide = (text: string): Buffer => Buffer.from(`${text}\0`, "utf16le");
const readWide = (pointer: number): string => {
    const chars = new Uint16Array(toArrayBuffer(pointer as never, 0, 128));
    return String.fromCharCode(...chars.slice(0, chars.indexOf(0)));
};

interface Item {
    readonly id: number;
    readonly label: string | null;
}
const world = {
    /** 用户在弹出的菜单里点哪一项；null 是没选就收起。 */
    choose: null as string | null,
    menuFails: false,
    original: PREVIOUS,
    items: [] as Item[],
    shown: [] as Array<readonly (string | null)[]>,
    openMenus: 0,
    foreground: 0,
    passedOn: [] as string[],
    signals: [] as TraySignal[],
};
beforeEach(() => {
    Object.assign(world, {choose: null, menuFails: false, original: PREVIOUS, items: [], shown: [], openMenus: 0, foreground: 0, passedOn: [], signals: []});
});

const callbacks = [
    new JSCallback((_prev: number, _hwnd: number, msg: number) => { world.passedOn.push(`previous ${String(msg)}`); return 7; }, {args: ["ptr", "ptr", "u32", "u64", "i64"], returns: "i64"}),
    new JSCallback((_hwnd: number, msg: number) => { world.passedOn.push(`default ${String(msg)}`); return 9; }, {args: ["ptr", "u32", "u64", "i64"], returns: "i64"}),
    new JSCallback((_hwnd: number, key: number) => (readWide(key) === "nbook.tray.wndproc" ? world.original : 0), {args: ["ptr", "ptr"], returns: "u64"}),
    new JSCallback(() => {
        if (world.menuFails) return 0;
        world.openMenus += 1;
        world.items = [];
        return MENU;
    }, {args: [], returns: "u64"}),
    new JSCallback((_menu: number, _flags: number, id: bigint | number, label: number | null) => { world.items.push({id: Number(id), label: label === null || label === 0 ? null : readWide(label)}); return 1; }, {args: ["ptr", "u32", "u64", "ptr"], returns: "i32"}),
    new JSCallback(() => { world.openMenus -= 1; return 1; }, {args: ["ptr"], returns: "i32"}),
    new JSCallback((point: number) => { new Int32Array(toArrayBuffer(point as never, 0, 8)).set([1900, 1040]); return 1; }, {args: ["ptr"], returns: "i32"}),
    new JSCallback((hwnd: number) => { world.foreground = hwnd; return 1; }, {args: ["ptr"], returns: "i32"}),
    new JSCallback((_menu: number, _flags: number, x: number, y: number) => {
        // 前台没先给菜单的主人，点菜单外面菜单收不起来；位置取点击时的指针。
        if (world.foreground !== HWND || x !== 1900 || y !== 1040) return 0;
        world.shown.push(world.items.map((item) => item.label));
        return world.items.find((item) => item.label !== null && item.label === world.choose)?.id ?? 0;
    }, {args: ["ptr", "u32", "i32", "i32", "i32", "ptr", "ptr"], returns: "i32"}),
    new JSCallback(() => 1, {args: ["ptr", "u32", "u64", "i64"], returns: "i32"}),
];
const table = new BigUint64Array(callbacks.map((callback) => BigInt(callback.ptr!)));
const signal = new JSCallback((code: number) => void world.signals.push(traySignal(code)), {args: ["i32"], returns: "void"});

const send = (msg: number, lparam = 0): bigint => BigInt(symbols.nb_window_proc(HWND as never, msg, 1n, BigInt(lparam)));

describe("托盘窗口过程（整份源码，user32 换成替身）", () => {
    it("函数表的项数对不上时不抄、交回 0；对上了交回 1", () => {
        expect(symbols.nb_init(ptr(table), callbacks.length - 1)).toBe(0);
        expect(symbols.nb_init(ptr(table), callbacks.length)).toBe(1);
    });

    describe("装好之后", () => {
        beforeEach(() => {
            symbols.nb_init(ptr(table), callbacks.length);
            symbols.nb_tray_configure(ptr(wide(TRAY_LABELS.open)), ptr(wide(TRAY_LABELS.quit)), signal.ptr!);
        });

        it("左键点图标直接打开，不弹菜单；只认松开那一下，移动、按下不算", () => {
            send(TRAY_MESSAGE, WM_MOUSEMOVE);
            send(TRAY_MESSAGE, WM_LBUTTONDOWN);
            expect(world.signals).toEqual([]);
            send(TRAY_MESSAGE, WM_LBUTTONUP);
            expect(world.signals.map(trayCommand)).toEqual(["open"]);
            expect(world.shown).toEqual([]);
        });

        it("右键弹出菜单：选“打开”“退出”各自到达壳，没选就收起什么也不做；菜单用完就删", () => {
            for (const choice of [TRAY_LABELS.open, TRAY_LABELS.quit, null]) {
                world.choose = choice;
                send(TRAY_MESSAGE, WM_RBUTTONUP);
            }
            expect(world.signals.map(trayCommand)).toEqual(["open", "quit", null]);
            expect(world.shown).toEqual(Array.from({length: 3}, () => ["打开 NeuroBook", null, "退出 NeuroBook"]));
            expect(world.openMenus).toBe(0);
        });

        it("菜单建不出来时报给壳记日志，不当作选了什么", () => {
            world.menuFails = true;
            send(TRAY_MESSAGE, WM_RBUTTONUP);
            expect(world.signals).toEqual(["menu-failed"]);
            expect(trayCommand("menu-failed")).toBeNull();
        });

        it("别的消息原样交给原来的过程；取不到原过程时交给系统的缺省过程", () => {
            expect(send(0x10)).toBe(7n);
            world.original = 0;
            expect(send(0x10)).toBe(9n);
            expect(world.passedOn).toEqual(["previous 16", "default 16"]);
            expect(world.signals).toEqual([]);
        });
    });
});
