/**
 * 剧情变更第二版的上界（docs/specs/canon/model.md 输出 41 到 48、revisions.md 输出 26 到 33）。集中在一处：写入校验、
 * schema 与测试都从这里取，改一个数只改这里。
 */

/** 一拍的一句话 `text`，UTF-16 码元。 */
export const MAX_CHANGE_TEXT = 200;
/** 一拍的 `description`，UTF-16 码元。 */
export const MAX_CHANGE_DESCRIPTION = 20_000;
/** 一条前因的 `note`，UTF-16 码元。 */
export const MAX_CAUSE_NOTE = 1000;
/** 一拍的前因个数。 */
export const MAX_CAUSES = 100;
/** 先后键的字符数上限；生成结果长于它时 `order-exhausted`。 */
export const MAX_KEY_LENGTH = 256;
/** 讲述的章里第几 `order` 上限。 */
export const MAX_TELLING_ORDER = 1_000_000;
/** 插件记录载荷按规范的 JSON 的字节数上限。 */
export const MAX_RECORD_BYTES = 64 * 1024;
/** 一条决策的候选组数、一组里的拍数。 */
export const MAX_DECISION_GROUPS = 20;
export const MAX_GROUP_CHANGES = 100;
/** 决策候选组的 `id` 与 `label` 的码元上限。 */
export const MAX_GROUP_ID = 64;
export const MAX_GROUP_LABEL = 200;
/** 一次写入请求里的对象个数（输出 33）。 */
export const MAX_REQUEST_OBJECTS = 2000;

/**
 * 局部重键的阈值（docs/specs/canon/revisions.md 输出 26）。同一空隙里一再插入会让键线性变长：新键长于 `REKEY_TRIGGER`
 * 时，把空隙两侧的一段变更重新生成键，直到整段都不长于 `REKEY_TARGET`；每侧最多取 `REKEY_SIDE_MAX` 条，取满仍长就照用
 * （只要不长于 `MAX_KEY_LENGTH`）。
 */
export const REKEY_TRIGGER = 24;
export const REKEY_TARGET = 12;
export const REKEY_SIDE_MAX = 500;
