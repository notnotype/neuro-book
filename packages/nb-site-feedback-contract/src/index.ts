/**
 * 反馈模块对外的合同（docs/specs/feedback/protocol.md、docs/specs/site/feedback.md）：`./constants` 的全部，加上问卷、答卷、
 * 应用用的两个地址与管理接口的 schema。反馈模块、应用的服务端插件与合同测试从这里导入；浏览器代码只用 `./constants`。
 */

export * from "./constants";
export * from "./admin";
export * from "./response";
export * from "./survey";
