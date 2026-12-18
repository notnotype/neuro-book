/**
 * 拍、一场戏、视角与标签的纯读取推导、诊断检查与写入组合入口（docs/specs/plot/beats.md）。
 *
 * 整个目录只依赖 `@notnotype/nb-canon/schema` 与同包纯函数模块，浏览器（t59 因果网图、t60 章节编排与编辑窗口）
 * 与后端均可直接导入使用（由 `src/architecture.test.ts` 守卫）。
 */

export * from "./types";
export * from "./checks";
export * from "./read";
export * from "./beats";
export * from "./scenes";
export * from "./tellings";
export * from "./catalog";
