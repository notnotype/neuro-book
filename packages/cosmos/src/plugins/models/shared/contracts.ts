/**
 * `cosmos.models` 公开合同：复用的 `ModelsService` 服务键与 `modelsSettingsSpec` 远程合同。
 */

import {modelsSettingsSpec} from "@notnotype/nb-models/contract";
import type {ModelsService} from "@notnotype/nb-models/contract";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export type {ModelsService, ModelsSnapshot} from "@notnotype/nb-models/contract";

export const cosmosModelsKey: ServiceKey<ModelsService> = defineServiceKey<ModelsService>("cosmos.models/models");

export const cosmosModelsContract = defineRemoteService({
    id: "cosmos.models/settings",
    ...modelsSettingsSpec,
});
