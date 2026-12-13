/**
 * 公开子路径 `./package`：包说明、插件包的路径规则与上限、版本工具。浏览器与后端都能引，不依赖 Node 的接口。
 */

export type {DistributionFormat} from "./distribution";
export * from "./catalog-fields";
export * from "./package-format";
export * from "./plugin-upload";
export * from "./versions";
