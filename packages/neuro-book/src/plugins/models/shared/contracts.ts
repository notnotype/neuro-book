/**
 * `nbook.models` 对其它插件公开的合同（docs/specs/models/service.md 输出 10、12）：进程内服务 `modelsKey`（给 Agent 插件的
 * 模型端口）与远程合同 `nbook.models/settings`（给设置页）。形状、方法与事件表在 `@notnotype/nb-models/contract`，这里只给
 * 带本插件 id 的服务键与合同 id，并转出别的插件在用的形状与函数（跨插件只引 contracts，ADR 0025）。
 */

import {modelsSettingsSpec} from "@notnotype/nb-models/contract";
import type {ModelsService} from "@notnotype/nb-models/contract";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export {roleOfReference, roleReference, splitReference} from "@notnotype/nb-models/config";
export type {ModelConfig} from "@notnotype/nb-models/config";
export {NBOOK_BUILTIN_ROLES, NBOOK_DEFAULT_ROLES, NBOOK_MODEL_ROLES} from "./roles";
/** 一次请求用的档位（纯函数，浏览器也用）：角色页据此告诉用户“当前模型没有这一档，实际用哪一档”。 */
export {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
export {hasCredentials} from "@notnotype/nb-models/contract";
export type {ModelRow, ModelsService, ModelsSnapshot, SnapshotProvider, SnapshotRole, Template} from "@notnotype/nb-models/contract";
export {builtinRoleDescriptionKey, builtinRoleNameKey, modelsText} from "./text";
/** 选用数据：选择器、角色页与 Profile 页按服务商分页读模型，浏览器入口各建一份（`selection.ts`）。 */
export {createSelectionData} from "./selection";
/** 上传的服务商图标的读取地址。 */
export {providerIconUrl} from "./icons";
export type {Cell, SelectionData, SelectionOptions, SelectionRemote, SelectionRow} from "./selection";
/** 设置里“用哪个模型”的下拉：选项、说明与问题。 */
export {FOLLOW_MODEL, modelChoiceField, modelChoiceReferences} from "./model-choice";
export type {ModelChoiceField, ModelChoiceOption, ModelChoiceRows} from "./model-choice";
/** 接上模型（docs/specs/models/connect.md）：流程、失败码、“还没有模型”的判断、拿密钥的资料与人民币估价，接上模型面板与新手引导共用。 */
export {isBlankTemplate} from "@notnotype/nb-models/config";
export {createModelConnector, reusableFor} from "./connector";
export type {ConnectProgress, ConnectRequest, ConnectResult, ModelConnector, ModelConnectorOptions} from "./connector";
export {CONNECT_FAILURE_CODES, connectFailureOf, listingFailureOf} from "./connect-failure";
export type {ConnectFailureCode} from "./connect-failure";
export {needsModel} from "./needs-model";
export {guideOf, PROVIDER_GUIDES} from "./provider-guides";
export type {ProviderGuide} from "./provider-guides";
export {isSiliconFlowEndpoint, isSiliconFlowProModel, orderSiliconFlowModels} from "./siliconflow";
export {cnyOf, modelCost, USD_TO_CNY} from "./cny";
export type {CnyEstimate} from "./cny";
/** 两页的分区 id：对话的提示卡按它们打开设置并定位（docs/specs/agent/conversation.md 输出 42）。 */
export {PROVIDERS_SECTION, ROLES_SECTION} from "./settings";

/** 接上模型面板“别的接法”里外部 Agent 的一行。 */
export interface ExternalAgentRow {
    readonly id: string;
    readonly name: string;
    /** 图标用哪个服务商模板的。 */
    readonly template: string;
    /** `unknown` 是没有检测过；`problem` 的原因在 `note` 里。 */
    readonly state: "unknown" | "checking" | "missing" | "signed-out" | "signing-in" | "problem" | "ready";
    /** 就绪时是套餐名，出问题时是原因；没有可写的为 null。 */
    readonly note: string | null;
}

/**
 * 本机外部 Agent 的检测与登录（connect.md 输出 18）。它们不是服务商，状态与动作都由 `nbook.agent` 给：把这个对象作为 `external` 属性
 * 交给面板组件；不给时“别的接法”里没有这一组。
 */
export interface ExternalAgentConnect {
    /** 响应式。 */
    rows(): readonly ExternalAgentRow[];
    detect(id: string): void;
    install(id: string): void;
    signIn(id: string): void;
    /** 回到对话，用它开始聊。 */
    start(id: string): void;
}

/**
 * 接上模型面板（docs/specs/models/connect.md）：`nbook.models` 的浏览器入口每个窗口提供一份。`load()` 交回面板组件（Vue 组件；这里写成
 * `object` 是因为共享层也在服务端的类型检查里，不引 Vue 的类型），属性只有可省的 `external`（`ExternalAgentConnect`），事件只有 `leave`（从选一家返回）。`reset()` 把
 * 面板回到选一家、清掉填到一半的内容（宿主在接好之后调）。
 */
export interface ConnectPanelService {
    load(): Promise<object>;
    reset(): void;
}
export const connectPanelKey: ServiceKey<ConnectPanelService> = defineServiceKey<ConnectPanelService>("nbook.models/connectPanel");

/** 别的服务端插件依赖它取模型端口；只在服务端提供。 */
export const modelsKey: ServiceKey<ModelsService> = defineServiceKey<ModelsService>("nbook.models/models");

export const modelsSettingsContract = defineRemoteService({id: "nbook.models/settings", ...modelsSettingsSpec});
