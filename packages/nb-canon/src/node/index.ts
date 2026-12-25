/**
 * `@notnotype/nb-canon/node`：只在 Bun 里用的世界日志存储、归纳缓存文件，以及编排它们的世界服务（docs/specs/canon/project.md）。
 * 世界服务在项目进程里跑；产品的浏览器经远程服务调用它，不导入本子路径。世界服务本身另经 `./service` 出口，
 * 不带本目录的磁盘实现（文档站在页面里用内存文件重放样书时引它）。
 */

export {createNodeFiles, nodeFiles, syncDir, type FileHost, type LogFiles} from "./files";
export {appendRevision, LINE_LIMIT, openLog, readNew, SEGMENT_LIMIT, segmentName, type AppendFailure, type LogDiagnostic, type LogLock, type Opened, type OutdatedLog, type Tail} from "./log";
export {appendReduction, loadReductions, type ReductionCache} from "./cache";
export * from "../service/index";
