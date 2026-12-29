/*
 * 产品窗口与自定义外框窗口的共享窗口过程（docs/specs/runtime/desktop-shell.md 输出 10）。
 * 壳（win32.ts）在运行时用 bun:ffi 的 cc（Bun 内嵌的 TinyCC）编译这份源码，用 SetWindowLongPtrW(GWLP_WNDPROC) 装到窗口上，承担两件事：
 * - 无系统标题栏的窗口（置 nbook.frame 属性）：接管 WM_NCCALCSIZE，绕过 Electrobun 2.0.8 在最大化分支误调 MonitorFromWindow(hwnd) 导致的
 *   跨多屏最大化顶部白标题栏加纯黑非客户区空带（或自绘标题栏顶出屏外，上游 blackboardsh/electrobun#726）；
 * - 产品窗口（置 nbook.minsize 属性）：WM_GETMINMAXINFO 抬高 ptMinTrackSize 到最小客户区（Electrobun 2.0.8 没有 minWidth/minHeight，
 *   它的窗口过程只给 WS_POPUP 处理 WM_GETMINMAXINFO）。
 * 为什么是子类化而不是消息钩子、为什么这样编译，见 w00046 t18 的 evidences/min-size-probe-r1.txt。
 *
 * 写法上的约束（改之前先看）：
 * - 不 #include、不链接任何库：用户机器上没有头文件，TinyCC 怎么找到 user32 也没有保证。用到的 user32 函数由 win32.ts 经
 *   GetProcAddress 取地址，换窗口过程之前经 nb_init 一次交进来，之后只读。
 * - 只支持 Windows x64（Electrobun 的 Windows 目标只有 x64）：结构体按 x64 布局手写，下面有大小断言。
 * - 原过程、外框标记与最小值存成窗口属性（名字与 win32.ts 的 PROP_* 一致），不用跨线程共享的表：属性由系统串行化、随窗口销毁。
 * - 窗口过程跑在 Electrobun 的 UI 线程，每条消息都经过它：出错就是整个应用崩，所以只处理 WM_NCCALCSIZE、WM_GETMINMAXINFO 与 WM_NCDESTROY，
 *   其余原样交下去。
 * - 定义了 NB_MIN_SIZE_PURE 时只编纯函数 nb_min_track（Linux 上的单元测试，src/desktop/min-size.test.ts）。
 */

typedef long long nb_i64;
typedef unsigned long long nb_u64;

/*
 * 拖动改大小时的最小外框（物理像素），宽在高 32 位、高在低 32 位。
 * logical_*：最小客户区（逻辑像素）；dpi：窗口所在显示器的 DPI，0 按 96；frame_*：此刻外框比客户区多出的部分，负值按 0；
 * work_*：所在显示器的工作区，0 为不知道（不夹）；current_*：系统已经给的最小跟踪尺寸，结果不小于它。
 * 先按 DPI 向上取整、加外框，再夹到工作区（工作区比最小值小的屏幕上，拖一下不至于让窗口跳出屏幕），最后与系统值取较大。
 */
nb_i64 nb_min_track(int logical_w, int logical_h, unsigned dpi, int frame_w, int frame_h, int work_w, int work_h, int current_w, int current_h) {
    unsigned scale = dpi == 0 ? 96 : dpi;
    int w = (int)(((nb_u64)logical_w * scale + 95) / 96);
    int h = (int)(((nb_u64)logical_h * scale + 95) / 96);
    w += frame_w > 0 ? frame_w : 0;
    h += frame_h > 0 ? frame_h : 0;
    if (work_w > 0 && w > work_w) w = work_w;
    if (work_h > 0 && h > work_h) h = work_h;
    if (w < current_w) w = current_w;
    if (h < current_h) h = current_h;
    return ((nb_i64)w << 32) | (nb_i64)(unsigned)h;
}

#ifndef NB_MIN_SIZE_PURE

typedef unsigned short nb_wchar;
typedef struct { int x, y; } NB_POINT;
typedef struct { NB_POINT reserved, max_size, max_position, min_track_size, max_track_size; } NB_MINMAXINFO;
typedef struct { int left, top, right, bottom; } NB_RECT;
typedef struct { unsigned size; NB_RECT monitor, work; unsigned flags; } NB_MONITORINFO;
typedef struct { NB_RECT rgrc[3]; void* lppos; } NB_NCCALCSIZE_PARAMS;
_Static_assert(sizeof(NB_MINMAXINFO) == 40, "MINMAXINFO is 40 bytes on Windows x64");
_Static_assert(sizeof(NB_MONITORINFO) == 40, "MONITORINFO is 40 bytes on Windows x64");
_Static_assert(sizeof(NB_NCCALCSIZE_PARAMS) == 56, "NCCALCSIZE_PARAMS is 56 bytes on Windows x64");

typedef nb_i64 (*NB_WNDPROC)(void*, unsigned, nb_u64, nb_i64);

/* 顺序与 win32.ts 的 MIN_SIZE_IMPORTS 一致。 */
static struct {
    nb_i64 (*CallWindowProcW)(NB_WNDPROC, void*, unsigned, nb_u64, nb_i64);
    nb_i64 (*DefWindowProcW)(void*, unsigned, nb_u64, nb_i64);
    void* (*GetPropW)(void*, const nb_wchar*);
    void* (*RemovePropW)(void*, const nb_wchar*);
    unsigned (*GetDpiForWindow)(void*);
    int (*GetWindowRect)(void*, NB_RECT*);
    int (*GetClientRect)(void*, NB_RECT*);
    int (*IsZoomed)(void*);
    int (*IsIconic)(void*);
    void* (*MonitorFromWindow)(void*, unsigned);
    void* (*MonitorFromRect)(const NB_RECT*, unsigned);
    int (*GetMonitorInfoW)(void*, NB_MONITORINFO*);
} user32;

#define WM_GETMINMAXINFO 0x0024
#define WM_NCDESTROY 0x0082
#define WM_NCCALCSIZE 0x0083
#define MONITOR_DEFAULTTONEAREST 2

static const nb_wchar PROP_WNDPROC[] = {'n', 'b', 'o', 'o', 'k', '.', 'w', 'n', 'd', 'p', 'r', 'o', 'c', 0};
static const nb_wchar PROP_MINSIZE[] = {'n', 'b', 'o', 'o', 'k', '.', 'm', 'i', 'n', 's', 'i', 'z', 'e', 0};
static const nb_wchar PROP_FRAME[] = {'n', 'b', 'o', 'o', 'k', '.', 'f', 'r', 'a', 'm', 'e', 0};

/* count 是 win32.ts 交来的项数：与这里的函数表对不上时不抄、返回 0，壳就不装窗口过程（否则 UI 线程会调到错位的地址）。 */
int nb_init(void** table, unsigned count) {
    if (count != sizeof(user32) / sizeof(void*)) return 0;
    void** slot = (void**)&user32;
    for (unsigned i = 0; i < count; i++) slot[i] = table[i];
    return 1;
}

/*
 * 绕过 Electrobun 2.0.8 在 WM_NCCALCSIZE 最大化分支误调 MonitorFromWindow(hwnd) 的缺陷（blackboardsh/electrobun#726）：
 * 跨屏移屏或最大化时 hwnd 自身尚未更新到新位置，按建议矩形 original 所在显示器的工作区纠正。
 */
static nb_i64 fix_nccalcsize(NB_WNDPROC prev, void* hwnd, nb_u64 wparam, nb_i64 lparam) {
    NB_NCCALCSIZE_PARAMS* params = (NB_NCCALCSIZE_PARAMS*)lparam;
    NB_RECT original = params->rgrc[0];
    nb_i64 result = user32.CallWindowProcW(prev, hwnd, WM_NCCALCSIZE, wparam, lparam);
    if (user32.IsZoomed(hwnd)) {
        void* monitor = user32.MonitorFromRect(&original, MONITOR_DEFAULTTONEAREST);
        NB_MONITORINFO mi;
        mi.size = sizeof(mi);
        if (monitor != 0 && user32.GetMonitorInfoW(monitor, &mi)) {
            /* 标准最大化时 original 外扩包住整个工作区：直接对齐到目标屏工作区，顺带消除跨异构 DPI 移屏瞬间新旧边框差。 */
            if (original.left <= mi.work.left && original.top <= mi.work.top &&
                original.right >= mi.work.right && original.bottom >= mi.work.bottom) {
                params->rgrc[0] = mi.work;
            } else {
                /* 窗口未完整包住工作区（如第三方分屏把窗口置于工作区下方）时，客户区顶边不越出 original.top，也不大于底边。 */
                int top = original.top > mi.work.top ? original.top : mi.work.top;
                if (top > params->rgrc[0].bottom) top = params->rgrc[0].bottom;
                params->rgrc[0].top = top;
            }
        }
    } else {
        params->rgrc[0].top = original.top;
    }
    return result;
}

/* 最大化与最小化时窗口矩形不是正常的外框（最小化时在 -32000 处），这时不改：这两种状态下不能拖动改大小，恢复后系统会再问一次。 */
static void raise_min_track(void* hwnd, NB_MINMAXINFO* info) {
    nb_u64 packed = (nb_u64)user32.GetPropW(hwnd, PROP_MINSIZE);
    if (packed == 0 || user32.IsZoomed(hwnd) || user32.IsIconic(hwnd)) return;
    NB_RECT window, client;
    if (!user32.GetWindowRect(hwnd, &window) || !user32.GetClientRect(hwnd, &client)) return;
    int frame_w = (window.right - window.left) - (client.right - client.left);
    int frame_h = (window.bottom - window.top) - (client.bottom - client.top);
    int work_w = 0, work_h = 0;
    void* monitor = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    NB_MONITORINFO mi;
    mi.size = sizeof(mi);
    if (monitor != 0 && user32.GetMonitorInfoW(monitor, &mi)) {
        work_w = mi.work.right - mi.work.left;
        work_h = mi.work.bottom - mi.work.top;
    }
    nb_i64 track = nb_min_track((int)(packed >> 16), (int)(packed & 0xffff), user32.GetDpiForWindow(hwnd), frame_w, frame_h, work_w, work_h, info->min_track_size.x, info->min_track_size.y);
    info->min_track_size.x = (int)(track >> 32);
    info->min_track_size.y = (int)(track & 0xffffffff);
}

nb_i64 nb_window_proc(void* hwnd, unsigned msg, nb_u64 wparam, nb_i64 lparam) {
    NB_WNDPROC prev = (NB_WNDPROC)user32.GetPropW(hwnd, PROP_WNDPROC);
    /* 正常不会发生（属性先于过程装上、销毁时最后才删）；万一取不到原过程，交给系统的缺省过程，不调空指针。 */
    if (prev == 0) return user32.DefWindowProcW(hwnd, msg, wparam, lparam);
    if (msg == WM_NCCALCSIZE && wparam == 1 && lparam != 0 && user32.GetPropW(hwnd, PROP_FRAME) != 0) {
        return fix_nccalcsize(prev, hwnd, wparam, lparam);
    }
    nb_i64 result = user32.CallWindowProcW(prev, hwnd, msg, wparam, lparam);
    if (msg == WM_GETMINMAXINFO) {
        raise_min_track(hwnd, (NB_MINMAXINFO*)lparam);
    } else if (msg == WM_NCDESTROY) {
        user32.RemovePropW(hwnd, PROP_FRAME);
        user32.RemovePropW(hwnd, PROP_MINSIZE);
        user32.RemovePropW(hwnd, PROP_WNDPROC);
    }
    return result;
}

void* nb_window_proc_address(void) {
    return (void*)nb_window_proc;
}

#endif
