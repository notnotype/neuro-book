/**
 * 插件描述：一条顶层贡献 `bots.presets`，声明一个 bot 预设（docs/specs/bots/bots.md“输入与前置条件”、输出 1、27）。
 *
 * - 预设只有声明、没有实现，也不用激活事件：预设装好就在“Bot”页的预设列表里，不用等本插件的入口激活。
 * - `botPreset(id, 声明)` 来自 SDK 的 `/bots`，字段写错编译就报。四个必填字段：`name`（新建 bot 时的缺省名字）、`avatar`
 *   （头像：png、jpg 或 webp，至多 1 MiB）、`persona`（人设文件，一段 Markdown，至多 256 KiB）、`profile`（岗位 Profile 的 key，
 *   由 `backend/plugin.ts` 贡献）；`memorySeed` 可选，是一个目录，新建 bot 时整个复制进 bot 的 `memory/`。
 * - 路径都相对插件包的根，用 `/` 分段。`nbooke build` 与 `nbooke dev` 会核对这些文件在不在、合不合上限，并把它们带进产物
 *   （缺文件或超限构建就失败，错误里写明是哪个字段）：作者不用在 build 脚本里自己 `cp`。装上之后宿主用同一套规则再核对一次。
 * - 同一个插件可以声明多个预设，各自一个 `botPreset(...)`。
 *
 * 读完这个文件读 `shared/contracts.ts`（名字）与 `backend/plugin.ts`（岗位、工具、命令），最后读 `scenarios/11-bot-preset.test.ts`（在 NeuroBook 仓库的 `plugin-sdk/examples/scenarios/` 里，SDK 包不带）。
 * `botPreset` 只在服务端用，所以 `tsconfig.web.json` 把本插件排除在浏览器那份类型检查之外（同 `skill-pack`）。
 */

import {botPreset} from "@notnotype/nb-plugin-sdk/bots";

import {PRESET_ID, plugin, PROFILE_KEY} from "./shared/contracts";

export const descriptor = plugin.descriptor([
    botPreset(PRESET_ID, {
        name: "小禾",
        avatar: "preset/avatar.png",
        persona: "preset/persona.md",
        profile: PROFILE_KEY,
        // 目录里 frontmatter 写了 `alwaysLoad: true` 的文件（`style-guide.md`）常驻在每次对话的提示词里；其余（`numbers.md`）只在 bot 自己去读时才看到。
        memorySeed: "preset/memory",
    }),
]);
