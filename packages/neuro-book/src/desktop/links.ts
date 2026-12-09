/**
 * 外部链接进壳的入口（docs/specs/runtime/desktop-shell.md，t06）：系统把 `nbook://…` 交给壳的方式只有两种，Windows 经启动参数、
 * macOS 经 `open-url` 事件。两条路上来的都是不可信输入，壳只做粗检（`isAppLinkCandidate`：前缀、长度、控制字符），认哪些路径与
 * 参数由页面一侧的插件管理严格解析。
 */

import {isAppLinkCandidate} from "../shared/desktop-bridge";

/**
 * 启动参数里的链接：取第一个过了粗检的参数。不假设它在第几位，也不单独处理 `--`：注册表里的命令把链接放在 `--` 之后，launcher
 * 是否原样保留那个 `--` 要在 Windows 上实测，没有 `--`、或链接被引号拆成几个参数时，这样取都成立。过不了粗检的参数（超长、含控制字符）
 * 跳过，不终止查找：链接后面多出来的参数也不影响取到前面合格的那个。
 */
export function linkFromArgv(argv: readonly string[]): string | null {
    for (const arg of argv) if (isAppLinkCandidate(arg)) return arg;
    return null;
}
