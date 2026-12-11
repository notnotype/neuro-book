import {Type, type Static} from "typebox";

import {MARKET_ERROR_STATUS, type MarketErrorCode} from "./constants";
import {LiteralUnion, StrictObject} from "./schema";

/** 失败响应体。`rate_limited` 另带 `Retry-After` 头。 */
export const MarketErrorBody = StrictObject({
    error: LiteralUnion(Object.keys(MARKET_ERROR_STATUS) as MarketErrorCode[]),
    message: Type.String(),
    details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type MarketErrorBody = Static<typeof MarketErrorBody>;
