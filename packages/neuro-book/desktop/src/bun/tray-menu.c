/*
 * 托盘图标的点击与菜单（docs/specs/runtime/desktop-shell.md 输出 30）。Electrobun 2.0.8 在 Windows 上的托盘菜单点了没有反应
 * （上游 blackboardsh/electrobun#649，到 v2.0.9-beta.52 仍在）：它给每个菜单设了 MNS_NOTIFYBYPOS，这时
 * TrackPopupMenu(TPM_RETURNCMD) 交回的是第几项（0、1、2……），它却拿这个数当命令号（从 2024 起）去查，永远查不到，点击被丢掉。
 * 它的 SDK 也拿不到菜单句柄、分不出左右键。所以壳（tray-menu.ts）不给它设菜单，运行时用 bun:ffi 的 cc 编译这份源码，把下面的窗口过程
 * 装到它的托盘窗口上：图标的回调消息由这里处理（左键直接报给壳，右键弹自己的菜单），别的消息原样交给它原来的过程。
 *
 * 菜单在这里弹而不在 Bun 线程弹：TrackPopupMenu 要在窗口所属的线程（Electrobun 的 UI 线程）上调，而且到菜单收起才返回；它的模态循环
 * 照常派发消息，Bun 线程不受阻。结果经 `signal` 交出去，它是 threadsafe 的 JSCallback，只排队、不等 JS。
 *
 * 写法上的约束与 min-size.c 相同：不 #include、不链接库、只支持 x64、函数地址由 nb_init 一次交进来。
 */

typedef long long nb_i64;
typedef unsigned long long nb_u64;
typedef unsigned short nb_wchar;
typedef struct { int x, y; } NB_POINT;
typedef nb_i64 (*NB_WNDPROC)(void*, unsigned, nb_u64, nb_i64);

/* 顺序与 tray-menu.ts 的 TRAY_MENU_IMPORTS 一致。 */
static struct {
    nb_i64 (*CallWindowProcW)(NB_WNDPROC, void*, unsigned, nb_u64, nb_i64);
    nb_i64 (*DefWindowProcW)(void*, unsigned, nb_u64, nb_i64);
    void* (*GetPropW)(void*, const nb_wchar*);
    void* (*CreatePopupMenu)(void);
    int (*AppendMenuW)(void*, unsigned, nb_u64, const nb_wchar*);
    int (*DestroyMenu)(void*);
    int (*GetCursorPos)(NB_POINT*);
    int (*SetForegroundWindow)(void*);
    int (*TrackPopupMenu)(void*, unsigned, int, int, int, void*, const void*);
    int (*PostMessageW)(void*, unsigned, nb_u64, nb_i64);
} user32;

/* Electrobun 的托盘回调消息（nativeWrapper.cpp 的 g_trayMessageId）。图标没有切到新版通知协议，lParam 的低 16 位就是鼠标消息。 */
#define TRAY_MESSAGE (0x0400 + 100)
#define WM_NULL 0
#define WM_LBUTTONUP 0x0202
#define WM_RBUTTONUP 0x0205
#define MF_STRING 0x0000
#define MF_SEPARATOR 0x0800
/* TPM_LEFTALIGN | TPM_RIGHTBUTTON | TPM_BOTTOMALIGN | TPM_NONOTIFY | TPM_RETURNCMD */
#define MENU_FLAGS (0x0000 | 0x0002 | 0x0020 | 0x0080 | 0x0100)

/* 交给壳的数，与 src/desktop/tray.ts 的 traySignal 一致。菜单两项的命令号就是它们自己的信号。 */
#define SIGNAL_MENU_FAILED (-1)
#define SIGNAL_MENU_DISMISSED 0
#define SIGNAL_ICON 1
#define SIGNAL_MENU_OPEN 2
#define SIGNAL_MENU_QUIT 3

#define LABEL_MAX 64
static nb_wchar open_label[LABEL_MAX];
static nb_wchar quit_label[LABEL_MAX];
static void (*signal)(int);

static const nb_wchar PROP_WNDPROC[] = {'n', 'b', 'o', 'o', 'k', '.', 't', 'r', 'a', 'y', '.', 'w', 'n', 'd', 'p', 'r', 'o', 'c', 0};

/* count 与这里的函数表对不上时不抄、返回 0，壳就不装窗口过程。 */
int nb_init(void** table, unsigned count) {
    if (count != sizeof(user32) / sizeof(void*)) return 0;
    void** slot = (void**)&user32;
    for (unsigned i = 0; i < count; i++) slot[i] = table[i];
    return 1;
}

static void copy_label(nb_wchar* to, const nb_wchar* from) {
    int i = 0;
    for (; i < LABEL_MAX - 1 && from[i] != 0; i++) to[i] = from[i];
    to[i] = 0;
}

/* 文字抄进静态数组（调用方的缓冲区之后会被回收）；`callback` 要活到进程结束。 */
void nb_tray_configure(const nb_wchar* open, const nb_wchar* quit, void (*callback)(int)) {
    copy_label(open_label, open);
    copy_label(quit_label, quit);
    signal = callback;
}

/* 每次现建现删：菜单不带 MNS_NOTIFYBYPOS，TPM_RETURNCMD 交回的就是命令号；没选（点了别处、按 Esc）是 0。 */
static int show_menu(void* hwnd) {
    void* menu = user32.CreatePopupMenu();
    if (menu == 0) return SIGNAL_MENU_FAILED;
    int chosen = SIGNAL_MENU_FAILED;
    NB_POINT at = {0, 0};
    if (user32.AppendMenuW(menu, MF_STRING, SIGNAL_MENU_OPEN, open_label) && user32.AppendMenuW(menu, MF_SEPARATOR, 0, 0) && user32.AppendMenuW(menu, MF_STRING, SIGNAL_MENU_QUIT, quit_label)) {
        user32.GetCursorPos(&at);
        /* 前台窗口不是菜单的主人时，点菜单外面菜单不收；之后的 WM_NULL 让下一次点击图标正常（TrackPopupMenu 的文档）。 */
        user32.SetForegroundWindow(hwnd);
        chosen = user32.TrackPopupMenu(menu, MENU_FLAGS, at.x, at.y, 0, hwnd, 0);
        user32.PostMessageW(hwnd, WM_NULL, 0, 0);
    }
    user32.DestroyMenu(menu);
    return chosen;
}

nb_i64 nb_window_proc(void* hwnd, unsigned msg, nb_u64 wparam, nb_i64 lparam) {
    if (msg == TRAY_MESSAGE && signal != 0) {
        unsigned mouse = (unsigned)(lparam & 0xffff);
        if (mouse == WM_LBUTTONUP) signal(SIGNAL_ICON);
        else if (mouse == WM_RBUTTONUP) signal(show_menu(hwnd));
        return 0;
    }
    NB_WNDPROC prev = (NB_WNDPROC)user32.GetPropW(hwnd, PROP_WNDPROC);
    if (prev == 0) return user32.DefWindowProcW(hwnd, msg, wparam, lparam);
    return user32.CallWindowProcW(prev, hwnd, msg, wparam, lparam);
}

void* nb_window_proc_address(void) {
    return (void*)nb_window_proc;
}
