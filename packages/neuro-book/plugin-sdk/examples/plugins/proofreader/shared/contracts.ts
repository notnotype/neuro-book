/**
 * 插件的身份与名字（读法见 `../../clock/shared/contracts.ts`）。proofreader 只在服务端有入口：它交给 NeuroBook 的是一个 bot 预设
 * 加岗位 Profile、两个专用工具和一条斜杠命令，没有界面。
 *
 * 名字集中放在这里，因为插件描述（预设的声明）与服务端入口（Profile、工具、扩展）各自要写，而它们互相不引用。
 */

import {definePlugin} from "@notnotype/nb-plugin-sdk";

export const plugin = definePlugin({id: "example.proofreader", version: "0.1.0", locations: ["server"]});

/** 预设 id：贡献 id 照例以插件 id 加 `.` 开头；用户在“Bot”页新建 bot 时选的就是它。 */
export const PRESET_ID = `${plugin.id}.xiaohe`;
/** 岗位 Profile 的 key：预设用它指定“这个 bot 的主对话按哪个 Profile 跑”。 */
export const PROFILE_KEY = `${plugin.id}.proofreader`;
/**
 * 两个工具的 id。工具线名（模型看到的名字）把 `.` 换成 `__`（`example__proofreader__check-punct`），断言模型请求或写假端点的脚本时用线名。
 */
export const CHECK_TOOL = `${plugin.id}.check-punct`;
export const NOTE_TOOL = `${plugin.id}.note-correction`;
/** 带斜杠命令的扩展 id：Profile 在 `referencedExtensions` 里按这个 id 引用它。 */
export const EXTENSION_ID = `${plugin.id}.proof-commands`;
