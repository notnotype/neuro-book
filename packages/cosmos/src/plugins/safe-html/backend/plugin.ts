import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {buildSafeHtmlSrcDoc} from "cosmos/shared/safe-html/sandbox";

import {descriptor} from "../plugin";
import {cosmosSafeHtmlKey} from "../shared/contracts";
import type {CosmosSafeHtmlService} from "../shared/contracts";
import {normalizeUntrustedHtml} from "./normalizer";
import {validateSafeHtmlBrief} from "./validator";

export const safeHtmlService: CosmosSafeHtmlService = {
    validateBrief: validateSafeHtmlBrief,
    buildSrcDoc: buildSafeHtmlSrcDoc,
    normalizeUntrustedHtml,
};

export const safeHtmlBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        provides: [cosmosSafeHtmlKey],
        activate: () => ({
            services: [provideService(cosmosSafeHtmlKey, safeHtmlService)],
        }),
    })],
};
