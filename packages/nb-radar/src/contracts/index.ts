/**
 * `@notnotype/nb-radar/contracts` 统一公开入口。
 *
 * 只依赖 `typebox`，零 `node:*`、`bun:*`、DOM 或数据库客户端导入，前后端与公开 SDK `/radar` 共用。
 */

export * from "./primitives";
export * from "./descriptors";
export * from "./genesis-mapping";
export * from "./models";
export * from "./provider";
