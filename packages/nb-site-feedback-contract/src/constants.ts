/**
 * 反馈合同里不带 TypeBox 运行时的部分：路径、上限与取值表、失败码、格式规则的判断函数，以及全部类型（只作类型转出）。
 * 两个前端（官方站的管理面板、应用的作答对话框与设置页）只从这里导入：包入口转出的 schema 是模块顶层的 `Type.Object(...)`
 * 调用，只用到一个常量也会把 TypeBox 的运行时打进入口块（同账号合同包 `constants.ts` 的文件头）。`constants.test.ts` 顺着运行时导入检查。
 */

export * from "./failure-codes";
export * from "./limits";
export * from "./message-rules";
export * from "./path-constants";
export * from "./rules";

export type * from "./admin";
export type * from "./response";
export type * from "./survey";
