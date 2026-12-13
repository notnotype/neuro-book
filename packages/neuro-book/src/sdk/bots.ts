/**
 * SDK 的 `nbook.bots` 子路径（docs/specs/bots/bots.md“输入与前置条件”）：第三方插件声明 bot 预设用的助手、贡献点常量与声明的
 * 类型。只给服务端：预设不经入口激活，声明写在清单里，`nbooke build` 核对并带上它的文件。
 * 转出的是叶子 `bots/shared/preset`，不是 `bots/shared/contracts`：远程合同（`botsContract`）不是作者的公开面，也不该随构建产物
 * 一起分发。规则同 `index.ts`：只再导出已有实现，每一项都是兼容范围内的承诺；声明的字段以后加要走宿主特性（`bots.presets/<字段>`）。
 */

export {botPreset, PRESETS_POINT as BOT_PRESETS_POINT} from "nbook/plugins/bots/shared/preset";
export type {BotPresetDeclaration} from "nbook/plugins/bots/shared/preset";
