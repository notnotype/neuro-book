/**
 * Windows 托盘图标的点击与菜单（docs/specs/runtime/desktop-shell.md 输出 30）：把 `tray-menu.c` 的窗口过程装到 Electrobun 的托盘窗口上。
 * 为什么不用 Electrobun 的 `Tray.setMenu`、为什么在它的 UI 线程上弹菜单，见那份源码的开头。上游 blackboardsh/electrobun#649 修好、
 * 并能分出左右键之后，可以整个删掉、换回 `setMenu`。
 *
 * 用法（次序不能换）：`prepareTrayMenu` 编译（只做一次）→ `trayWindows()` 记下已有的托盘窗口 → 新建 `Tray` → `adoptTrayWindow`。
 * Electrobun 不交出托盘窗口的句柄，删图标时也不销毁它，所以靠建图标前后的差认出新的那一个。
 */

import {cc, dlopen, FFIType, JSCallback, ptr} from "bun:ffi";

import {compileWindowProc, wide, WINDOW_PROC_SYMBOLS} from "./win32";

/** 与 `tray-menu.c` 的函数表同序。 */
const TRAY_MENU_IMPORTS = ["CallWindowProcW", "DefWindowProcW", "GetPropW", "CreatePopupMenu", "AppendMenuW", "DestroyMenu", "GetCursorPos", "SetForegroundWindow", "TrackPopupMenu", "PostMessageW"] as const;
const PROP_WNDPROC = "nbook.tray.wndproc";
const TRAY_CLASS = "TrayWindowClass";
const GWLP_WNDPROC = -4;
/** 只收消息的窗口的父窗口（`HWND_MESSAGE`）：托盘窗口都挂在它下面，`EnumWindows` 看不到。 */
const HWND_MESSAGE = -3n;

type User32 = ReturnType<typeof openUser32>;
function openUser32() {
    return dlopen("user32.dll", {
        // 句柄按 64 位整数传：HWND_MESSAGE 是 -3，不是能当指针传的值。
        FindWindowExW: {args: [FFIType.i64, FFIType.i64, FFIType.ptr, FFIType.ptr], returns: FFIType.i64},
        GetWindowThreadProcessId: {args: [FFIType.i64, FFIType.ptr], returns: FFIType.u32},
        GetWindowLongPtrW: {args: [FFIType.i64, FFIType.i32], returns: FFIType.i64},
        SetWindowLongPtrW: {args: [FFIType.i64, FFIType.i32, FFIType.i64], returns: FFIType.i64},
        SetPropW: {args: [FFIType.i64, FFIType.ptr, FFIType.i64], returns: FFIType.bool},
    }).symbols;
}

/** 编译好的窗口过程与回调：地址装在窗口上，两者都留到进程结束，不关、不丢引用。 */
let prepared: {readonly user32: User32; readonly proc: bigint; readonly lib: unknown; readonly callback: JSCallback} | string | null = null;

/**
 * 编译窗口过程并交进菜单文字与回调；重复调用只看第一次的结果。`onSignal` 收 `tray-menu.c` 的信号数（`traySignal` 解释），在 Bun 线程上调，
 * 不能抛错。交回失败原因，成功是 null。
 */
export function prepareTrayMenu(source: string, labels: {readonly open: string; readonly quit: string}, onSignal: (code: number) => void): string | null {
    prepared ??= compile(source, labels, onSignal);
    return typeof prepared === "string" ? prepared : null;
}

function compile(source: string, labels: {readonly open: string; readonly quit: string}, onSignal: (code: number) => void): Exclude<typeof prepared, null> {
    const compiled = compileWindowProc("tray-menu", source, TRAY_MENU_IMPORTS, (path) => cc({source: path, symbols: {...WINDOW_PROC_SYMBOLS, nb_tray_configure: {args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.void}}}));
    if (typeof compiled === "string") return compiled;
    try {
        const user32 = openUser32();
        const callback = new JSCallback(onSignal, {args: [FFIType.i32], returns: FFIType.void, threadsafe: true});
        if (callback.ptr === null) return "tray-menu callback has no address";
        compiled.lib.symbols.nb_tray_configure(ptr(wide(labels.open)), ptr(wide(labels.quit)), callback.ptr);
        return {user32, proc: compiled.proc, lib: compiled.lib, callback};
    } catch (error) {
        return `tray-menu setup failed: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/** 本进程此刻的托盘窗口（含删掉图标之后留下的）。没编译好时为空。 */
export function trayWindows(): ReadonlySet<bigint> {
    const found = new Set<bigint>();
    if (prepared === null || typeof prepared === "string") return found;
    const {user32} = prepared;
    const className = wide(TRAY_CLASS);
    const pid = new Uint32Array(1);
    // 枚举期间窗口次序会变，见过的又出现就停，不会转圈。
    const seen = new Set<bigint>();
    let current = 0n;
    for (;;) {
        current = BigInt(user32.FindWindowExW(HWND_MESSAGE, current, ptr(className), null));
        if (current === 0n || seen.has(current)) return found;
        seen.add(current);
        // 同名窗口类可能来自别的 Electrobun 应用，只要本进程的。
        user32.GetWindowThreadProcessId(current, ptr(pid));
        if (pid[0] === process.pid) found.add(current);
    }
}

/** 给建图标之后新出现的那个托盘窗口装上窗口过程；`before` 是建图标之前的 `trayWindows()`。交回失败原因，成功是 null。 */
export function adoptTrayWindow(before: ReadonlySet<bigint>): string | null {
    if (prepared === null) return "tray-menu is not prepared";
    if (typeof prepared === "string") return prepared;
    const {user32, proc} = prepared;
    const added = [...trayWindows()].filter((hwnd) => !before.has(hwnd));
    const hwnd = added[0];
    if (hwnd === undefined || added.length > 1) return `expected one new tray window, found ${String(added.length)}`;
    const original = BigInt(user32.GetWindowLongPtrW(hwnd, GWLP_WNDPROC));
    if (original === 0n) return "GetWindowLongPtrW(GWLP_WNDPROC) returned 0";
    // 先存原过程再换：换上的那一刻起消息就经过我们的过程，它要从属性里取原过程。
    if (!user32.SetPropW(hwnd, ptr(wide(PROP_WNDPROC)), original)) return "SetPropW(wndproc) failed";
    const signed = BigInt.asIntN(64, proc);
    user32.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, signed);
    return BigInt(user32.GetWindowLongPtrW(hwnd, GWLP_WNDPROC)) === signed ? null : "SetWindowLongPtrW(GWLP_WNDPROC) failed";
}
