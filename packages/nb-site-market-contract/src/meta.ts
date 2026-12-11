import {Type, type Static} from "typebox";

import {StrictObject} from "./schema";

/** `GET /meta`，不需要登录。 */
export const MarketMetaResponse = StrictObject({
    siteUrl: Type.String(),
    accountUrl: Type.String(),
    termsUrl: Type.String(),
    privacyUrl: Type.String(),
    marketUrl: Type.String(),
});
export type MarketMetaResponse = Static<typeof MarketMetaResponse>;
