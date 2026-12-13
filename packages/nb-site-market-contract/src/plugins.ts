/**
 * 作者看到与能做的（`site.market` 输出 1 到 9、18）。写请求都要同源的 `Origin`。
 */

import {Type, type Static} from "typebox";

import {CHECK_FAILURE_CODES, MARKET_LIMITS, PENDING_REASONS, PUBLISHER_STATES, TRANSIENT_REASONS, VERSION_STATES} from "./constants";
import {IsoDateTime, LiteralUnion, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

const PluginId = Type.String({minLength: 1, maxLength: MARKET_LIMITS.pluginIdMax});
const PublisherName = Type.String({minLength: 1, maxLength: MARKET_LIMITS.publisherNameMax});
const Repository = Type.String({minLength: 1, maxLength: MARKET_LIMITS.repositoryMax});
const Version = Type.String({minLength: 1, maxLength: MARKET_LIMITS.versionMax});
/** 公开给作者看的理由；超长回 `bad_request`。 */
export const Reason = Type.String({minLength: 1, maxLength: MARKET_LIMITS.reasonMax});

/** `POST /publishers` */
export const CreatePublisherRequest = StrictObject({name: PublisherName});
export type CreatePublisherRequest = Static<typeof CreatePublisherRequest>;

export const Publisher = StrictObject({name: PublisherName, state: LiteralUnion(PUBLISHER_STATES), createdAt: IsoDateTime});
export type Publisher = Static<typeof Publisher>;

/** `POST /plugins`。`repository` 是 `owner/repo`。 */
export const RegisterPluginRequest = StrictObject({id: PluginId, repository: Repository});
export type RegisterPluginRequest = Static<typeof RegisterPluginRequest>;

/** `POST /plugins/:id/repository`：已验证的登记改仓库地址，进来源待批准。 */
export const ChangeRepositoryRequest = StrictObject({repository: Repository});
export type ChangeRepositoryRequest = Static<typeof ChangeRepositoryRequest>;

/** `POST /plugins/:id/delist` 与 `POST /plugins/:id/versions/:version/withdraw`。 */
export const AuthorRemovalRequest = StrictObject({reason: Type.Optional(Reason)});
export type AuthorRemovalRequest = Static<typeof AuthorRemovalRequest>;

/** 来源（`site.market` 输出 3）：数字仓库 id 与规范路径 `owner/repo`。 */
export const PluginSource = StrictObject({repoId: PositiveInt, path: Repository});
export type PluginSource = Static<typeof PluginSource>;

/** 等管理员批准的新来源。`requested` 为 true 是作者改的仓库地址，false 是市场检查时发现的。 */
export const SourcePending = StrictObject({repoId: PositiveInt, path: Repository, requested: Type.Boolean()});
export type SourcePending = Static<typeof SourcePending>;

/** `detail` 是给作者看的一句说明；`host` 只在跳到名单外主机时有值。 */
export const CheckFailure = StrictObject({code: LiteralUnion(CHECK_FAILURE_CODES), detail: Nullable(Type.String()), host: Nullable(Type.String())});
export type CheckFailure = Static<typeof CheckFailure>;

/** 密钥扫描的一处命中：只给规则名与包里的路径，不给内容。 */
export const SecretFinding = StrictObject({rule: Type.String(), path: Type.String()});
export type SecretFinding = Static<typeof SecretFinding>;

export const PluginVersion = StrictObject({
    version: Version,
    tag: Type.String(),
    state: LiteralUnion(VERSION_STATES),
    failure: Nullable(CheckFailure),
    pendingReasons: Type.Array(LiteralUnion(PENDING_REASONS)),
    findings: Type.Array(SecretFinding),
    checkedSource: Nullable(PluginSource),
    sha256: Nullable(Type.String({pattern: "^[0-9a-f]{64}$"})),
    size: Nullable(NonNegativeInt),
    /** 拒绝理由。 */
    decisionReason: Nullable(Type.String()),
    withdrawnReason: Nullable(Type.String()),
    includedAt: Nullable(IsoDateTime),
    /** `hosted` 模式补副本时发现附件换过（输出 17）。 */
    hostedProblem: Nullable(Type.String()),
});
export type PluginVersion = Static<typeof PluginVersion>;

/** 没有包说明、所以还没有版本记录的标签；`gaveUp` 之后只有“立即检查”让它重新开始试。 */
export const WaitingTag = StrictObject({tag: Type.String(), gaveUp: Type.Boolean()});
export type WaitingTag = Static<typeof WaitingTag>;

export const PluginSummary = StrictObject({
    id: PluginId,
    publisher: PublisherName,
    /** 钉住的路径；还没读到过仓库时是登记时给的 `owner/repo`。 */
    repository: Repository,
    verified: Type.Boolean(),
    delisted: Type.Boolean(),
    /** 有检查正在进行或在排队。 */
    checking: Type.Boolean(),
    lastCheckAt: Nullable(IsoDateTime),
    /** 最近一次检查遇到的暂时失败。 */
    transientReason: Nullable(LiteralUnion(TRANSIENT_REASONS)),
    /** 读仓库本身就失败（没有这个仓库、发布列表读不懂、跳到名单外主机）。 */
    checkError: Nullable(CheckFailure),
    sourcePending: Nullable(SourcePending),
    /** 各状态的版本数（输出 33）；键取 `VERSION_STATES` 的原值，0 也给。 */
    versionCounts: StrictObject({check_failed: NonNegativeInt, pending: NonNegativeInt, included: NonNegativeInt, refused: NonNegativeInt, withdrawn: NonNegativeInt}),
    /** 下次能手动检查（“立即检查”与“重新检查”共用一个冷却）的时刻；现在就能检查时为 null。 */
    nextManualCheckAt: Nullable(IsoDateTime),
});
export type PluginSummary = Static<typeof PluginSummary>;

/** `GET /plugins/:id`；`POST /plugins` 与改仓库地址也回它。 */
export const PluginDetail = StrictObject({
    ...PluginSummary.properties,
    source: Nullable(PluginSource),
    /** 作者改的、还没批准的仓库地址。 */
    requestedRepository: Nullable(Repository),
    /** 按 semver 从高到低。 */
    versions: Type.Array(PluginVersion),
    waitingTags: Type.Array(WaitingTag),
});
export type PluginDetail = Static<typeof PluginDetail>;

/** `GET /me` */
export const MarketMeResponse = StrictObject({
    user: StrictObject({id: PositiveInt, username: Type.String(), displayName: Type.String(), role: LiteralUnion(["user", "admin"] as const)}),
    publishers: Type.Array(Publisher),
    plugins: Type.Array(PluginSummary),
});
export type MarketMeResponse = Static<typeof MarketMeResponse>;
