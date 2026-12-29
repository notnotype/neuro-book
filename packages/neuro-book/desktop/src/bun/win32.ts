/**
 * 桌面窗口在 Windows 上要补的三件事（docs/specs/runtime/desktop-shell.md 输出 10），Electrobun 2.0.8 没有窗口图标与最小尺寸的接口、
 * 无标题栏窗口的 `WM_NCCALCSIZE` 跨屏最大化有上游缺陷（blackboardsh/electrobun#726），经 `bun:ffi` 直接调 user32。`win.ptr` 就是窗口的 HWND。
 *
 * - **无标题栏外框**（只对没有系统标题栏的窗口）：补齐 `WS_SYSMENU`、`WS_MINIMIZEBOX`、`WS_MAXIMIZEBOX`（2.0.8 已自带，作幂等保险），
 *   并挂载共享窗口过程 `min-size.c`、置 `nbook.frame` 属性接管 `WM_NCCALCSIZE`（最大化分支按建议矩形 `MonitorFromRect(&original)` 取目标屏工作区，
 *   避免跨屏最大化到 `rcWork.top != 0` 的 4K 副屏时露出原生白标题栏加纯黑非客户区空带），随后发 `SWP_FRAMECHANGED` 立即重算非客户区。
 * - **窗口图标**（所有窗口）：Electrobun 不给窗口设图标（`WM_GETICON` 与窗口类图标都是 0），Alt+Tab 会显示通用图标。从包里的 ICO 按窗口
 *   所在显示器的 DPI 取大小两个尺寸；ICO 里 16–256 各档都从同一份 SVG 渲染，系统取最接近的一档。
 * - **最小尺寸**（产品窗口）：复用同一份 `min-size.c` 共享窗口过程，仅写 `nbook.minsize` 属性（退回系统标题栏的旧 WebView2 窗口只装最小尺寸、
 *   不置 `nbook.frame`）。
 *
 * 线程：窗口归 Electrobun 的原生 UI 线程，这里跑在 Bun 的主线程。跨线程的 `SetWindowPos`、`SendMessage` 会同步等那个线程处理，
 * 那个线程又可能在等 Bun 主线程（Electrobun 的同步调度），所以能不等待的都用不等待的写法：`SWP_ASYNCWINDOWPOS` 与 `PostMessageW`。
 * 例外是改样式：`SetWindowLongPtrW(GWL_STYLE)` 会同步给窗口发 `WM_STYLECHANGING`、`WM_STYLECHANGED`；现在只在窗口刚创建时调，
 * 那时 UI 线程不会在等我们，接受。换窗口过程（`GWLP_WNDPROC`）与读写窗口属性不发消息。
 *
 * 失败只交回原因，由调用方写壳日志：窗口照样能用，只是最大化可能异常、图标是通用的、窗口能缩到很小。
 */

import {cc, dlopen, FFIType, ptr, read, toArrayBuffer} from "bun:ffi";
import type {Pointer} from "bun:ffi";
import {relative} from "node:path";

import {DWM_BACKDROP_TYPE} from "../../../src/desktop/backdrop";

const GWL_STYLE = -16;
const WS_SYSMENU = 0x0008_0000n;
const WS_MINIMIZEBOX = 0x0002_0000n;
const WS_MAXIMIZEBOX = 0x0001_0000n;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SWP_FRAMECHANGED = 0x0020;
const SWP_ASYNCWINDOWPOS = 0x4000;
const WM_SETICON = 0x0080;
const ICON_SMALL = 0;
const ICON_BIG = 1;
const IMAGE_ICON = 1;
const LR_LOADFROMFILE = 0x0010;
const SM_CXICON = 11;
const SM_CXSMICON = 49;
const DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
const DWMWA_SYSTEMBACKDROP_TYPE = 38;

type User32 = ReturnType<typeof openUser32>;

function openUser32() {
    return dlopen("user32.dll", {
        GetWindowLongPtrW: {args: [FFIType.ptr, FFIType.i32], returns: FFIType.i64},
        SetWindowLongPtrW: {args: [FFIType.ptr, FFIType.i32, FFIType.i64], returns: FFIType.i64},
        SetWindowPos: {args: [FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.u32], returns: FFIType.bool},
        PostMessageW: {args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64], returns: FFIType.bool},
        LoadImageW: {args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.u32], returns: FFIType.ptr},
        GetDpiForWindow: {args: [FFIType.ptr], returns: FFIType.u32},
        GetSystemMetricsForDpi: {args: [FFIType.i32, FFIType.u32], returns: FFIType.i32},
        IsWindow: {args: [FFIType.ptr], returns: FFIType.bool},
        SetPropW: {args: [FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.bool},
        RemovePropW: {args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr},
        GetPropW: {args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr},
    }).symbols;
}

let user32: User32 | null = null;
/** 同一尺寸的图标所有窗口共用，进程结束前不释放（窗口关掉时系统不替我们销毁 `WM_SETICON` 给的图标，共用就不会泄漏）。 */
const icons = new Map<number, Pointer>();

function loadIcon(lib: User32, file: string, size: number): Pointer | null {
    const cached = icons.get(size);
    if (cached !== undefined) return cached;
    const wide = Buffer.from(`${file}\0`, "utf16le");
    const icon = lib.LoadImageW(null, ptr(wide), IMAGE_ICON, size, size, LR_LOADFROMFILE);
    if (icon === null) return null;
    icons.set(size, icon);
    return icon;
}

/** 打开 user32；不是 Windows 或打不开时交回原因。 */
function library(): User32 | string {
    if (process.platform !== "win32") return "not windows";
    try {
        user32 ??= openUser32();
        return user32;
    } catch (error) {
        return `user32 unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/**
 * 给一个没有系统标题栏的窗口补样式并挂载共享窗口过程（置 `nbook.frame` 接管 `WM_NCCALCSIZE`）。不是 Windows 时什么都不做，交回 `[]`；
 * 交回的是没做成的项与原因。即便样式已含 `WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX`（Electrobun 2.0.8 自带），
 * 也必须挂载窗口过程并发 `SWP_FRAMECHANGED`，确保跨屏最大化立即按新过程重算非客户区（blackboardsh/electrobun#726）。
 */
export function adoptCustomFrame(hwnd: Pointer | null, source: string): string[] {
    return defaultWindowHook.adoptCustomFrame(hwnd, source);
}

/**
 * 给窗口设应用图标（产品窗口、启动页、对话框，有没有系统标题栏都要设）。`iconFile` 是包里的 ICO（`Resources/app/neurobook.ico`），
 * 读不到时窗口只是用通用图标。交回没做成的项与原因。
 */
export function setWindowIcon(hwnd: Pointer | null, iconFile: string): string[] {
    if (process.platform !== "win32") return [];
    if (hwnd === null) return ["window handle is null"];
    const lib = library();
    if (typeof lib === "string") return [lib];
    const problems: string[] = [];
    const dpi = lib.GetDpiForWindow(hwnd) || 96;
    for (const [kind, metric] of [[ICON_BIG, SM_CXICON], [ICON_SMALL, SM_CXSMICON]] as const) {
        const size = lib.GetSystemMetricsForDpi(metric, dpi);
        const icon = size > 0 ? loadIcon(lib, iconFile, size) : null;
        if (icon === null) problems.push(`icon ${String(size)}px not loaded from ${iconFile}`);
        // lParam 是 LPARAM（x64 下的有符号 64 位整数）：句柄按位模式转成整数传。
        else if (!lib.PostMessageW(hwnd, WM_SETICON, BigInt(kind), BigInt(icon))) problems.push(`WM_SETICON ${String(kind)} not posted`);
    }
    return problems;
}

const GWLP_WNDPROC = -4;
/** 窗口属性的名字，与 `min-size.c` 的 PROP_WNDPROC、PROP_MINSIZE、PROP_FRAME 一致。 */
const PROP_WNDPROC = "nbook.wndproc";
const PROP_MINSIZE = "nbook.minsize";
const PROP_FRAME = "nbook.frame";
/** `min-size.c` 里 user32 函数表的顺序。 */
export const MIN_SIZE_IMPORTS = [
    "CallWindowProcW",
    "DefWindowProcW",
    "GetPropW",
    "RemovePropW",
    "GetDpiForWindow",
    "GetWindowRect",
    "GetClientRect",
    "IsZoomed",
    "IsIconic",
    "MonitorFromWindow",
    "MonitorFromRect",
    "GetMonitorInfoW",
] as const;

/** 以 NUL 结尾的 UTF-16 文字（Win32 的 LPCWSTR）。 */
export const wide = (text: string): Buffer => Buffer.from(`${text}\0`, "utf16le");

/** 窗口过程的 C 源码都导出的两个函数：`nb_init` 收 user32 的函数表，`nb_window_proc_address` 交回过程的地址。 */
export const WINDOW_PROC_SYMBOLS = {
    nb_init: {args: [FFIType.ptr, FFIType.u32], returns: FFIType.i32},
    nb_window_proc_address: {args: [], returns: FFIType.ptr},
} as const;

interface WindowProcLibrary {
    readonly symbols: {nb_init(table: Pointer, count: number): number; nb_window_proc_address(): Pointer | null};
}

/** `adoptCustomFrame` 与 `setMinimumSize` 依赖的最小 user32 子集（测试可替换为替身）。 */
export interface WindowHookUser32 {
    GetWindowLongPtrW(hwnd: Pointer, index: number): bigint | number;
    SetWindowLongPtrW(hwnd: Pointer, index: number, value: bigint): bigint | number;
    SetWindowPos(hwnd: Pointer, after: Pointer | null, x: number, y: number, cx: number, cy: number, flags: number): boolean;
    IsWindow(hwnd: Pointer): boolean;
    SetPropW(hwnd: Pointer, name: Pointer, value: bigint): boolean;
    RemovePropW(hwnd: Pointer, name: Pointer): Pointer | null;
    GetPropW(hwnd: Pointer, name: Pointer): Pointer | null;
}

export interface WindowHookDeps {
    readonly platform: string;
    readonly library: () => WindowHookUser32 | string;
    readonly compile: (source: string) => {readonly lib: {close(): void}; readonly proc: bigint} | string;
}

/**
 * 编译一份窗口过程的 C 源码（`min-size.c`、`tray-menu.c`）并交进 user32 的函数表。`compile` 用 `cc` 编译交给它的路径，声明至少含
 * `WINDOW_PROC_SYMBOLS`；`what` 用在失败原因里。交回的 `lib` 管着编译出的代码，过程装上窗口之后不能 `close()`、也不能丢掉引用。
 */
export function compileWindowProc<Lib extends WindowProcLibrary>(what: string, source: string, imports: readonly string[], compile: (path: string) => Lib): {readonly lib: Lib; readonly proc: bigint} | string {
    if (process.arch !== "x64") return `${what} needs Windows x64 (this is ${process.arch})`;
    // TinyCC 打不开含非 ASCII 字符的路径（中文用户名下的安装目录就是这样）；相对当前目录（安装里的 app\bin）的路径只剩 ASCII，
    // 由系统按宽字符的当前目录解析（w00046 t18 的 min-size-probe-r1 第 5、6 条）。
    const path = relative(process.cwd(), source);
    if (!/^[\x20-\x7e]+$/u.test(path)) return `${what} source path is not ASCII relative to the working directory: ${path}`;
    try {
        const kernel32 = dlopen("kernel32.dll", {
            LoadLibraryW: {args: [FFIType.ptr], returns: FFIType.ptr},
            GetProcAddress: {args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr},
        }).symbols;
        const user32Module = kernel32.LoadLibraryW(ptr(wide("user32.dll")));
        if (user32Module === null) return "LoadLibraryW(user32.dll) failed";
        const table = new BigUint64Array(imports.length);
        for (const [index, name] of imports.entries()) {
            const address = kernel32.GetProcAddress(user32Module, ptr(Buffer.from(`${name}\0`, "latin1")));
            if (address === null) return `GetProcAddress(${name}) failed`;
            table[index] = BigInt(address);
        }
        const lib = compile(path);
        // C 在 nb_init 里把地址抄进自己的函数表，之后 `table` 可以回收；项数对不上时它不抄，我们也不装。
        if (lib.symbols.nb_init(ptr(table), imports.length) !== 1) return `${what} function table does not match its source`;
        const proc = lib.symbols.nb_window_proc_address();
        if (proc === null) return `${what} window procedure address is null`;
        return {lib, proc: BigInt(proc)};
    } catch (error) {
        return `${what} compile failed: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/**
 * 共享窗口过程（`min-size.c`）的挂载控制器：`adoptCustomFrame`（写 `nbook.frame`）与 `setMinimumSize`（写 `nbook.minsize`）
 * 共用同一个编译缓存与同一个 `GWLP_WNDPROC` 子类化，保证同一窗口只子类化一次，不会嵌套递归。
 *
 * `hook.lib` 是 cc 交回的对象，管着编译出的代码：**永不调用 `lib.close()`、也不丢掉这个引用**，窗口过程的地址装在窗口上，
 * 代码一释放，下一条窗口消息就在 UI 线程里崩。编译失败也缓存成原因，后面的窗口不再重编；外框（`frame`）与最小尺寸（`minsize`）
 * 各自首次失败时交回一次原因（分别写入 `desktop.frame.adopt-failed` 与 `desktop.window.min-size-unavailable`），同通道之后的窗口交回空列表。
 */
export function createWindowHookController(deps: WindowHookDeps) {
    let windowProcHook: {readonly lib: {close(): void}; readonly proc: bigint} | {readonly failed: string; frameReported: boolean; minsizeReported: boolean} | null = null;

    const ensureHook = (source: string, channel: "frame" | "minsize"): {readonly ok: true; readonly proc: bigint} | {readonly ok: false; readonly problems: string[]} => {
        if (windowProcHook === null) {
            const compiled = deps.compile(source);
            windowProcHook = typeof compiled === "string" ? {failed: compiled, frameReported: false, minsizeReported: false} : compiled;
        }
        if ("failed" in windowProcHook) {
            const alreadyReported = channel === "frame" ? windowProcHook.frameReported : windowProcHook.minsizeReported;
            if (alreadyReported) return {ok: false, problems: []};
            if (channel === "frame") windowProcHook.frameReported = true;
            else windowProcHook.minsizeReported = true;
            return {ok: false, problems: [windowProcHook.failed]};
        }
        return {ok: true, proc: windowProcHook.proc};
    };

    /**
     * 确保窗口已挂载共享窗口过程并写入指定属性（`nbook.frame` 或 `nbook.minsize`）。
     * 安装顺序：先存原过程与目标属性，再换过程；换的时候发现过程已被别人换过（或失败）就换回、删本次写入的属性。
     * “已经装好”看窗口此刻的过程是不是我们的、或 `nbook.wndproc` 是否仍在（装好之后别人又在我们之上子类化时，链顶不是我们；
     * 这时再装一次会把它的过程当成原过程存进属性，我们的过程调它、它又调回我们，无限递归）。失败的安装会删掉属性，不会被误认为装过。
     */
    const attachProp = (lib: WindowHookUser32, hwnd: Pointer, source: string, channel: "frame" | "minsize", propName: string, propValue: bigint): {readonly installed: boolean; readonly problems: string[]} => {
        const hook = ensureHook(source, channel);
        if (!hook.ok) return {installed: false, problems: hook.problems};
        if (!lib.IsWindow(hwnd)) return {installed: false, problems: []};
        const current = BigInt.asUintN(64, BigInt(lib.GetWindowLongPtrW(hwnd, GWLP_WNDPROC)));
        if (current === hook.proc || lib.GetPropW(hwnd, ptr(wide(PROP_WNDPROC))) !== null) {
            return lib.SetPropW(hwnd, ptr(wide(propName)), propValue)
                ? {installed: true, problems: []}
                : {installed: false, problems: [`SetPropW(${propName}) failed`]};
        }
        const removeProps = (): void => {
            lib.RemovePropW(hwnd, ptr(wide(propName)));
            lib.RemovePropW(hwnd, ptr(wide(PROP_WNDPROC)));
        };
        if (current === 0n) return {installed: false, problems: ["GetWindowLongPtrW(GWLP_WNDPROC) returned 0"]};
        if (!lib.SetPropW(hwnd, ptr(wide(PROP_WNDPROC)), current)) return {installed: false, problems: ["SetPropW(wndproc) failed"]};
        if (!lib.SetPropW(hwnd, ptr(wide(propName)), propValue)) {
            removeProps();
            return {installed: false, problems: [`SetPropW(${propName}) failed`]};
        }
        // 窗口过程的地址按位模式当有符号 64 位整数传（LONG_PTR）。
        const old = BigInt.asUintN(64, BigInt(lib.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, BigInt.asIntN(64, hook.proc))));
        if (old === current) return {installed: true, problems: []};
        if (old === 0n) {
            if (BigInt.asUintN(64, BigInt(lib.GetWindowLongPtrW(hwnd, GWLP_WNDPROC))) === hook.proc) return {installed: true, problems: []};
            removeProps();
            return {installed: false, problems: ["SetWindowLongPtrW(GWLP_WNDPROC) failed"]};
        }
        // 读与换之间过程被别人换过：把它的换回去，不叠在一个我们没存的过程上。
        lib.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, BigInt.asIntN(64, old));
        removeProps();
        return {installed: false, problems: ["window procedure changed while installing the window hook"]};
    };

    const adoptCustomFrameImpl = (hwnd: Pointer | null, source: string): string[] => {
        if (deps.platform !== "win32") return [];
        if (hwnd === null) return ["window handle is null"];
        const lib = deps.library();
        if (typeof lib === "string") return [lib];
        const problems: string[] = [];
        let needsFrameChanged = false;
        const style = BigInt(lib.GetWindowLongPtrW(hwnd, GWL_STYLE));
        const wanted = style | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
        if (wanted !== style) {
            lib.SetWindowLongPtrW(hwnd, GWL_STYLE, wanted);
            // 写完再读一次样式核对：`SetWindowLongPtrW` 的返回值是旧样式，0 既可能是失败也可能是旧值本来为 0。
            if (BigInt(lib.GetWindowLongPtrW(hwnd, GWL_STYLE)) !== wanted) {
                problems.push(`window style not changed (still 0x${style.toString(16)})`);
            } else {
                needsFrameChanged = true;
            }
        }
        const attached = attachProp(lib, hwnd, source, "frame", PROP_FRAME, 1n);
        problems.push(...attached.problems);
        if (attached.installed) needsFrameChanged = true;
        // 样式变了或外框钩子刚挂上，发 SWP_FRAMECHANGED 让系统立即按新 WM_NCCALCSIZE 重算非客户区。
        if (needsFrameChanged && !lib.SetWindowPos(hwnd, null, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS)) {
            problems.push("SetWindowPos(SWP_FRAMECHANGED) failed");
        }
        return problems;
    };

    const setMinimumSizeImpl = (hwnd: Pointer | null, size: {readonly width: number; readonly height: number}, source: string): string[] => {
        if (deps.platform !== "win32") return [];
        if (hwnd === null) return ["window handle is null"];
        const lib = deps.library();
        if (typeof lib === "string") return [lib];
        if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width <= 0 || size.height <= 0 || size.width > 0xffff || size.height > 0xffff) {
            return [`invalid minimum size ${String(size.width)}x${String(size.height)}`];
        }
        const packed = BigInt(size.width) << 16n | BigInt(size.height);
        return attachProp(lib, hwnd, source, "minsize", PROP_MINSIZE, packed).problems;
    };

    return {adoptCustomFrame: adoptCustomFrameImpl, setMinimumSize: setMinimumSizeImpl};
}

const defaultWindowHook = createWindowHookController({
    platform: process.platform,
    library,
    compile: (source) => compileWindowProc("min-size", source, MIN_SIZE_IMPORTS, (path) => cc({source: path, symbols: WINDOW_PROC_SYMBOLS})),
});

/**
 * 给产品窗口设客户区的最小尺寸（逻辑像素）。`source` 是包里的 `min-size.c`。同一个窗口再调只更新数值；若 `adoptCustomFrame`
 * 已装过共享窗口过程则直接复用，退回系统标题栏的旧 WebView2 窗口只写 `nbook.minsize`、不置 `nbook.frame`。交回没做成的项与原因；
 * 窗口已经关了不算问题。
 */
export function setMinimumSize(hwnd: Pointer | null, size: {readonly width: number; readonly height: number}, source: string): string[] {
    return defaultWindowHook.setMinimumSize(hwnd, size, source);
}

/**
 * 给已经以 `transparent: true` 建出的窗口加系统背景（desktop-shell 输出 32）。`DwmExtendFrameIntoClientArea(-1)` 把客户区并入
 * DWM 的玻璃，`DWMWA_SYSTEMBACKDROP_TYPE`（38）取 2 是 Mica、3 是 Acrylic，`DWMWA_USE_IMMERSIVE_DARK_MODE`（20）定磨砂是深色还是
 * 浅色（`dark` 为 null 时不动，沿用 Electrobun 建窗口时按系统设的）。交回没做成的项与原因（HRESULT 非 0）；窗口照常可用，只是不磨砂。
 */
export function applyBackdrop(hwnd: Pointer | null, kind: "mica" | "acrylic", dark: boolean | null): string[] {
    if (process.platform !== "win32") return [];
    if (hwnd === null) return ["window handle is null"];
    const lib = dwm();
    if (typeof lib === "string") return [lib];
    const problems: string[] = [];
    const margins = new Int32Array([-1, -1, -1, -1]);
    const extend = lib.DwmExtendFrameIntoClientArea(hwnd, ptr(margins));
    if (extend !== 0) problems.push(`DwmExtendFrameIntoClientArea 0x${(extend >>> 0).toString(16)}`);
    if (dark !== null) problems.push(...setBackdropDark(hwnd, dark));
    const type = lib.DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ptr(new Int32Array([DWM_BACKDROP_TYPE[kind]])), 4);
    if (type !== 0) problems.push(`DWMWA_SYSTEMBACKDROP_TYPE 0x${(type >>> 0).toString(16)}`);
    // 背景没设成就不拿系统菜单换：它是为遮住磨砂窗口里透出来的系统按钮才去的，没有磨砂就没有这个理由。
    if (extend === 0 && type === 0) problems.push(...dropSystemMenu(hwnd));
    return problems;
}

/**
 * 去掉 `WS_SYSMENU`（最小化、最大化框与标题栏样式留着，`adoptCustomFrame` 补的那几位不动）。磨砂窗口的页面是透明的，DWM 在非客户区
 * 画的系统标题按钮（最小化、最大化、关闭）会从透明处透出来，叠在页面自己画的那组按钮后面成了重影；没有 `WS_SYSMENU` 它就不画。
 * 代价：没有系统菜单（Alt+空格、标题栏图标的菜单）。圆角、阴影、贴边与双击最大化靠的是标题栏与最大化框，实测不受影响。
 */
function dropSystemMenu(hwnd: Pointer): string[] {
    const lib = library();
    if (typeof lib === "string") return [lib];
    const style = BigInt(lib.GetWindowLongPtrW(hwnd, GWL_STYLE));
    const wanted = style & ~WS_SYSMENU;
    if (wanted === style) return [];
    lib.SetWindowLongPtrW(hwnd, GWL_STYLE, wanted);
    if (BigInt(lib.GetWindowLongPtrW(hwnd, GWL_STYLE)) !== wanted) return [`WS_SYSMENU not removed (still 0x${style.toString(16)})`];
    if (!lib.SetWindowPos(hwnd, null, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED)) return ["SetWindowPos(SWP_FRAMECHANGED) failed"];
    return [];
}

/** 磨砂窗口的明暗跟页面走（页面交来 `window-appearance`）。 */
export function setBackdropDark(hwnd: Pointer | null, dark: boolean): string[] {
    if (process.platform !== "win32" || hwnd === null) return [];
    const lib = dwm();
    if (typeof lib === "string") return [lib];
    const result = lib.DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ptr(new Int32Array([dark ? 1 : 0])), 4);
    return result === 0 ? [] : [`DWMWA_USE_IMMERSIVE_DARK_MODE 0x${(result >>> 0).toString(16)}`];
}

type Dwm = ReturnType<typeof openDwm>;
function openDwm() {
    return dlopen("dwmapi.dll", {
        DwmSetWindowAttribute: {args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.u32], returns: FFIType.i32},
        DwmExtendFrameIntoClientArea: {args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32},
    }).symbols;
}
let dwmLib: Dwm | null = null;
function dwm(): Dwm | string {
    try {
        dwmLib ??= openDwm();
        return dwmLib;
    } catch (error) {
        return `dwmapi unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/**
 * 本进程的命令行，按 Windows 的规则切成参数（`CommandLineToArgvW`），失败交回原因。
 *
 * 为什么不用 `process.argv`：Electrobun 2.0.8 的 launcher 把自己收到的参数转给 Bun 主进程，但主线程只跑 Electrobun 的 `main.js`，
 * 应用代码（本文件所在的 `index.ts`）跑在它开的 Worker 里（`new Worker(entry, {})`，不传 `argv`），Worker 的 `process.argv`
 * 只有运行时与 Worker 脚本两项（w00038 t06 的 Windows 验收第 12 项，Bun 1.4.4）。命令行是整个进程一份，在 Worker 里读到的
 * 就是 launcher 转来的那一行。Electrobun 改成给 Worker 传 `argv` 以后，这里可以换回 `process.argv`。
 */
export function processCommandLine(): readonly string[] | string {
    if (process.platform !== "win32") return `not Windows (${process.platform})`;
    try {
        const kernel32 = dlopen("kernel32.dll", {
            GetCommandLineW: {args: [], returns: FFIType.ptr},
            lstrlenW: {args: [FFIType.ptr], returns: FFIType.i32},
            LocalFree: {args: [FFIType.ptr], returns: FFIType.ptr},
        });
        const shell32 = dlopen("shell32.dll", {CommandLineToArgvW: {args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr}});
        try {
            const line = kernel32.symbols.GetCommandLineW();
            if (line === null) return "GetCommandLineW returned null";
            const count = new Int32Array(1);
            const list = shell32.symbols.CommandLineToArgvW(line, ptr(count));
            if (list === null) return "CommandLineToArgvW failed";
            try {
                const args: string[] = [];
                for (let index = 0; index < count[0]; index++) {
                    const item = read.ptr(list, index * 8) as Pointer;
                    const units = kernel32.symbols.lstrlenW(item);
                    args.push(units === 0 ? "" : Buffer.from(toArrayBuffer(item, 0, units * 2)).toString("utf16le"));
                }
                return args;
            } finally {
                // CommandLineToArgvW 的结果是一整块 LocalAlloc，释放一次；GetCommandLineW 的那一行归进程，不释放。
                kernel32.symbols.LocalFree(list);
            }
        } finally {
            kernel32.close();
            shell32.close();
        }
    } catch (error) {
        return `command line unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
}
