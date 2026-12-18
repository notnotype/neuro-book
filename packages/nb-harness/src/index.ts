/**
 * 根入口：宿主侧的模型与目录（docs/specs/harness/models.md 的“宿主侧的模型与目录”一节）。
 * 会话运行时在 `./kernel`，不在根入口。
 */

export type {CatalogModel, CatalogProvider, CatalogSuggestion, DiscoveredModel, DiscoverModelsOptions, DiscoveryResult, ModelPrice, ProviderAccess, ThinkingEffort} from "./models/catalog.js";
export {catalogModel, clampEffort, discoverModels, listCatalog, providerKeyReady, suggestFromCatalog, supportedEfforts, THINKING_EFFORTS} from "./models/catalog.js";
export type {DefineModelOptions, ResolvedModel} from "./model.js";
export {defineModel, listProviders, MissingModelKeyError, resolveModel} from "./model.js";
export {REDACTED_KEY} from "./kernel/model/redact.js";
export {onProcessInterrupt, onProcessTermination, type TerminationSignal} from "./kernel/model/process.js";
