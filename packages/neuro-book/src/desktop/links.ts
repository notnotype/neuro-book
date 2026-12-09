/**
 * 外部链接进壳的入口（docs/specs/runtime/desktop-shell.md，t06）：系统把 `nbook://…` 交给壳的方式只有两种，Windows 经进程命令行、
 * macOS 经 `open-url` 事件。两条路上来的都是不可信输入，壳只做粗检（`isAppLinkCandidate`：前缀、长度、控制字符），认哪些路径与
 * 参数由页面一侧的插件管理严格解析。
 */

import {isAppLinkCandidate} from "../shared/desktop-bridge";

/**
 * 启动参数里的链接：取第一个过了粗检的参数，不假设它在第几位。Windows 上传进来的是注册表命令 `"<launcher>" -- "%1"` 展开后的
 * 整行命令行（运行时、`main.js`、`--`、链接）。链接里带 `"` 时会闭合命令里的引号、被拆成几个参数（w00038 t06 的 Windows 验收
 * 第 14 项）：取到的是第一段，后面的参数忽略；它们排在脚本路径之后，Bun 也不把它们当选项。过不了粗检的参数（超长、含控制字符）
 * 跳过，不终止查找。
 */
export function linkFromArgv(argv: readonly string[]): string | null {
    for (const arg of argv) if (isAppLinkCandidate(arg)) return arg;
    return null;
}
