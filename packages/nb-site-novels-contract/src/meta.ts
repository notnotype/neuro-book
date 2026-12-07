import {Type, type Static} from "typebox";

import {StrictObject} from "./schema";

export const NovelsMetaResponse = StrictObject({
    siteUrl: Type.String(),
    accountUrl: Type.String(),
    termsUrl: Type.String(),
    privacyUrl: Type.String(),
    novelsUrl: Type.String(),
});
export type NovelsMetaResponse = Static<typeof NovelsMetaResponse>;
