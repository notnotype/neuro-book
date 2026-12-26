import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

export const descriptor: PluginDescriptor = {
    id: "nbook.export",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
