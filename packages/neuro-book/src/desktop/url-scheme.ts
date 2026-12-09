/**
 * Windows 上 `nbook:` 协议的登记（docs/specs/runtime/desktop-shell.md，t06）：`HKCU\Software\Classes\nbook` 下四个值，让系统把
 * `nbook://…` 交给 launcher。Electrobun 只在 macOS 登记 scheme，所以由壳自己写。
 *
 * 每次启动直接 `reg add … /f` 覆盖，不读回比较：默认值的名字在中文系统上显示成“(默认)”，读回按名字比会错；覆盖是幂等的，
 * 也顺带修复被改坏的项。这里只算参数列表，执行（异步 spawn）在适配层。
 */

import {OFFICIAL_DESKTOP_IDENTIFIER} from "./install-facts";

const SCHEME_KEY = "HKCU\\Software\\Classes\\nbook";

/**
 * 要执行的 `reg` 参数列表，按顺序。launcher 的路径含空格，要加引号；命令里 `--` 在链接之前，让链接永远出现在选项之后，
 * `"%1"` 加引号让系统把整个链接当一个参数（链接里的空格与引号仍可能拆出多余参数，所以壳只取第一个过了粗检的，见 `linkFromArgv`）。
 */
export function urlSchemeCommands(launcher: string): string[][] {
    const quoted = `"${launcher}"`;
    return [
        ["add", SCHEME_KEY, "/ve", "/t", "REG_SZ", "/d", "URL:NeuroBook", "/f"],
        ["add", SCHEME_KEY, "/v", "URL Protocol", "/t", "REG_SZ", "/d", "", "/f"],
        ["add", `${SCHEME_KEY}\\DefaultIcon`, "/ve", "/t", "REG_SZ", "/d", `${quoted},0`, "/f"],
        ["add", `${SCHEME_KEY}\\shell\\open\\command`, "/ve", "/t", "REG_SZ", "/d", `${quoted} -- "%1"`, "/f"],
    ];
}

export interface UrlSchemeRun {
    readonly platform: string;
    /** 这次运行是安装版（`isInstalledRun`）。 */
    readonly installed: boolean;
    /** 更新器的版本信息里的应用标识；取不到是空串。 */
    readonly identifier: string;
}

/**
 * 该不该登记：Windows 上、安装版、正式标识。测试标识的包不登记，免得抢走正式安装的 `nbook:`；便携版与开发构建的 launcher 位置
 * 会变，登记了也会指到失效的路径。与开机自启不同，不要求缺省状态根：协议登记是机器级的，设了 `NBOOK_STATE_ROOT` 的安装版照样登记。
 */
export function registersUrlScheme(run: UrlSchemeRun): boolean {
    return run.platform === "win32" && run.installed && run.identifier === OFFICIAL_DESKTOP_IDENTIFIER;
}
