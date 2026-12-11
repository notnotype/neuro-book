/**
 * 管理员操作（`site.market` 输出 3、7、18、19、21）。写请求都要同源的 `Origin`。
 */

import {Type, type Static, type TSchema} from "typebox";

import {AUDIT_ACTIONS, MARKET_LIMITS, NAME_ALERT_RULES} from "./constants";
import {PluginSource, PluginVersion, Reason, SourcePending} from "./plugins";
import {IsoDateTime, LiteralUnion, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

const Account = StrictObject({userId: PositiveInt, username: Type.String()});

/** 队列项共同的部分。`ownerMismatch`：发布者名与仓库所有者不一样（忽略大小写），首发时要看一眼。 */
const queued = {
    pluginId: Type.String(),
    publisher: Type.String(),
    repository: Type.String(),
    repositoryOwner: Type.String(),
    ownerMismatch: Type.Boolean(),
    author: Account,
};

export const QueuedVersion = StrictObject({...queued, version: PluginVersion});
export type QueuedVersion = Static<typeof QueuedVersion>;

export const QueuedSource = StrictObject({...queued, current: PluginSource, proposed: SourcePending});
export type QueuedSource = Static<typeof QueuedSource>;

/** `GET /admin/queue` */
export const AdminQueueResponse = StrictObject({versions: Type.Array(QueuedVersion), sources: Type.Array(QueuedSource)});
export type AdminQueueResponse = Static<typeof AdminQueueResponse>;

/** `POST /admin/plugins/:id/approve`：这次一并收录的版本，清单外的仍待批准。 */
export const ApproveVersionsRequest = StrictObject({
    versions: Type.Array(Type.String({minLength: 1, maxLength: MARKET_LIMITS.versionMax}), {minItems: 1, maxItems: MARKET_LIMITS.approveVersionsMax, uniqueItems: true}),
});
export type ApproveVersionsRequest = Static<typeof ApproveVersionsRequest>;

/** `POST /admin/plugins/:id/source/approve`：管理员看到的新来源，与库里不一致回 `review_stale`。 */
export const ApproveSourceRequest = PluginSource;
export type ApproveSourceRequest = Static<typeof ApproveSourceRequest>;

/**
 * 拒绝版本与来源、撤下、下架、撤销封禁、冻结、解冻都要写理由。恢复、释放未验证的登记、清除副本问题没有请求体。
 */
export const AdminReasonRequest = StrictObject({reason: Reason});
export type AdminReasonRequest = Static<typeof AdminReasonRequest>;

/** `POST /admin/publishers/:name/transfer` */
export const TransferPublisherRequest = StrictObject({username: Type.String({minLength: 1, maxLength: 64})});
export type TransferPublisherRequest = Static<typeof TransferPublisherRequest>;

/** `POST /admin/bans`。`versions` 是 semver 范围，整个插件写 `*`；`reason` 公开，`note` 只给管理员。 */
export const CreateBanRequest = StrictObject({
    id: Type.String({minLength: 1, maxLength: MARKET_LIMITS.pluginIdMax}),
    versions: Type.String({minLength: 1, maxLength: MARKET_LIMITS.banRangeMax}),
    reason: Reason,
    note: Type.Optional(Type.String({maxLength: MARKET_LIMITS.reasonMax})),
});
export type CreateBanRequest = Static<typeof CreateBanRequest>;

/** 操作者：网页上的管理员、容器里的应急命令行，或市场自己。`userId` 只在 `admin` 时有值。 */
const Actor = StrictObject({kind: LiteralUnion(["admin", "cli", "system"] as const), userId: Nullable(PositiveInt)});

export const Ban = StrictObject({
    id: PositiveInt,
    pluginId: Type.String(),
    versions: Type.String(),
    reason: Type.String(),
    note: Nullable(Type.String()),
    at: IsoDateTime,
    createdBy: Actor,
    revokedAt: Nullable(IsoDateTime),
    revokedBy: Nullable(Actor),
});
export type Ban = Static<typeof Ban>;

/** `GET /admin/bans`：含撤销过的，新的在前。 */
export const BanListResponse = StrictObject({items: Type.Array(Ban)});
export type BanListResponse = Static<typeof BanListResponse>;

/** `GET /admin/name-alerts`：新的在前。 */
export const NameAlertListResponse = StrictObject({
    items: Type.Array(StrictObject({publisher: Type.String(), similarTo: Type.String(), rule: LiteralUnion(NAME_ALERT_RULES), createdAt: IsoDateTime})),
});
export type NameAlertListResponse = Static<typeof NameAlertListResponse>;

/**
 * `GET /admin/audit` 的查询串，翻页同账号站的管理列表（`site.admin` 输出 9、10）：`anchor` 取自上一页的响应，原样带回。
 */
export const AuditListQuery = StrictObject({
    page: Type.Optional(Type.String({pattern: "^[1-9][0-9]{0,8}$"})),
    pageSize: Type.Optional(Type.String({pattern: "^(?:[1-9][0-9]?|100)$"})),
    anchor: Type.Optional(Type.String({pattern: "^[a-z]{1,2}(?:0|[1-9][0-9]{0,14})$"})),
});
export type AuditListQuery = Static<typeof AuditListQuery>;

export const AuditItem = StrictObject({
    id: PositiveInt,
    actor: Actor,
    action: LiteralUnion(AUDIT_ACTIONS),
    /** 插件 id、`插件 id@版本`、`插件 id 版本范围`（封禁与撤销封禁）或发布者名。 */
    object: Type.String(),
    reason: Nullable(Type.String()),
    at: IsoDateTime,
});
export type AuditItem = Static<typeof AuditItem>;

function pageResponse<Item extends TSchema>(item: Item) {
    return StrictObject({items: Type.Array(item), total: NonNegativeInt, page: PositiveInt, pageSize: PositiveInt, anchor: Type.String()});
}

export const AuditListResponse = pageResponse(AuditItem);
export type AuditListResponse = Static<typeof AuditListResponse>;
