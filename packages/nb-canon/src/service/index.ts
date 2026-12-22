/**
 * `@notnotype/nb-canon/service`：世界服务 `WorldService` 本身，不带磁盘实现。文件、锁、时钟、摘要、归纳都由宿主经
 * `ServicePorts` 注入，所以浏览器也能跑（官方文档站用内存文件在页面里重放样书）。产品的项目进程用 `./node`，
 * 它在这些之外再给出 Bun 的文件端口 `nodeFiles`。
 *
 * 本入口的导入闭包不到 `node:*` 与 `bun:*`，由 tests/architecture.test.ts 守住。
 */

export {LEASE_MS, OUTDATED_STATE_METHODS, WorldFormatOutdatedError, WorldService, type MarkHint, type RecordDiagnostic, type ViewedReads, type ServiceDiagnostic, type ServiceEvent, type ServiceFailure, type ServicePorts, type ServiceState, type WorldFormatOutdated, type WorldSnapshot} from "./service";
export type {LogFiles} from "../node/files";
export type {LogLock} from "../node/log";
export type {DiagnosticCompute, Finding, FindingAt} from "./diagnostics";
export type {CanonHint, GroupItem, PendingPage} from "./pending-groups";
export type {ViewDenial, ViewGrant} from "./views";
export {createReadView, createWorldReadView, pageOf, readStampOf, type CanonReadView, type ReadStamp, type ChangeFilter, type ChangeItem, type CauseKind, type DecisionFilter, type PresenceFilter, type TellingFilter, type TellingHint, type TellingItem} from "./reads";
