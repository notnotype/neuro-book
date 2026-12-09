/** Windows 协议登记（desktop-shell.md 输出 37）：命令列表与该不该登记；执行 `reg` 在适配层，靠 Windows 上的实测把关。 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";

import {OFFICIAL_DESKTOP_IDENTIFIER} from "./install-facts";
import {registersUrlScheme, urlSchemeCommands} from "./url-scheme";

const LAUNCHER = "C:\\Users\\Some One\\AppData\\Local\\io.github.notnotype.neurobook\\stable\\app\\bin\\launcher.exe";
const KEY = "HKCU\\Software\\Classes\\nbook";

/** 一条命令里某个选项后面跟的值。 */
const after = (command: string[], option: string): string | undefined => command[command.indexOf(option) + 1];

describe("协议登记的命令", () => {
    const commands = urlSchemeCommands(LAUNCHER);

    it("四个值，都是覆盖写（/f）：默认值、URL Protocol、图标、打开命令", () => {
        expect(commands.map((command) => command[1])).toEqual([KEY, KEY, `${KEY}\\DefaultIcon`, `${KEY}\\shell\\open\\command`]);
        for (const command of commands) {
            expect(command[0]).toBe("add");
            expect(command.at(-1)).toBe("/f");
        }
        expect(commands[0]).toContain("/ve");
        expect(after(commands[0]!, "/d")).toBe("URL:NeuroBook");
        expect(after(commands[1]!, "/v")).toBe("URL Protocol");
        expect(after(commands[1]!, "/d")).toBe("");
    });

    it("路径带空格：图标与打开命令里的 launcher 路径各自整个加引号，作为一个参数交给 reg", () => {
        expect(after(commands[2]!, "/d")).toBe(`"${LAUNCHER}",0`);
        expect(after(commands[3]!, "/d")).toBe(`"${LAUNCHER}" -- "%1"`);
        // 路径没有被拆成几个参数：含路径的参数每条命令至多一个，就是 /d 的值。
        for (const command of commands) expect(command.filter((arg) => arg.includes("Some One")).length).toBeLessThanOrEqual(1);
    });

    it("打开命令里链接在 -- 之后、%1 加引号，让整个链接是一个参数", () => {
        const open = after(commands[3]!, "/d") ?? "";
        expect(open.indexOf("--")).toBeGreaterThan(open.indexOf("launcher.exe"));
        expect(open.endsWith(`-- "%1"`)).toBe(true);
    });
});

describe("该不该登记", () => {
    const run = {platform: "win32", installed: true, identifier: OFFICIAL_DESKTOP_IDENTIFIER};

    it("Windows、安装版、正式标识才登记", () => {
        expect(registersUrlScheme(run)).toBe(true);
    });

    it("便携版与开发构建、测试标识、取不到标识、别的平台都不登记", () => {
        expect(registersUrlScheme({...run, installed: false})).toBe(false);
        expect(registersUrlScheme({...run, identifier: `${OFFICIAL_DESKTOP_IDENTIFIER}.t11test`})).toBe(false);
        expect(registersUrlScheme({...run, identifier: ""})).toBe(false);
        expect(registersUrlScheme({...run, platform: "darwin"})).toBe(false);
        expect(registersUrlScheme({...run, platform: "linux"})).toBe(false);
    });

    it("正式标识的两处写法一致：Electrobun 配置的缺省值（它会被单独复制进变体工程，导入不到核心）", () => {
        const config = readFileSync(join(import.meta.dir, "..", "..", "desktop", "electrobun.config.ts"), "utf8");
        expect(config).toContain(`|| "${OFFICIAL_DESKTOP_IDENTIFIER}"`);
    });
});
