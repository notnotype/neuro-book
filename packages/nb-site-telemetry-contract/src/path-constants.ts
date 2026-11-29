/**
 * 统计模块在站点地址上的路径前缀与三个写入口的路径。单独一个不导入 TypeBox 的文件：`./constants` 入口从这里转出，浏览器只取它们时
 * 不带 schema（见 `constants.ts` 的文件头）。
 */

/** 统计模块在站点地址上的接口挂在这个前缀下；改它等于改对外合同。写入口在单独的主机上，不用这个前缀。 */
export const TELEMETRY_API_PREFIX = "/api/telemetry/v1";

/** 三个写入口的路径。不兼容的改动换新路径，旧路径留到旧版本的应用不再上报（协议的“边界与兼容”）。 */
export const INGEST_PATHS = {daily: "/v1/daily", heartbeat: "/v1/heartbeat", event: "/v1/event"} as const;
