/**
 * 产品的状态迁移清单（docs/specs/runtime/state-migrations.md 的“术语与参与者”）：按执行次序排列。
 *
 * 只在末尾追加；发布过的 `id` 与先后次序不改。两个并行的变更各加一条时，合并在这里冲突，冲突要显出来，不要自动合并。
 */

import {botsOutOfUser} from "./0001-bots-out-of-user";
import {pluginRegistryV2} from "./0002-plugin-registry-origin";
import type {StateMigration} from "./runner";

export const STATE_MIGRATIONS: ReadonlyArray<StateMigration> = [botsOutOfUser, pluginRegistryV2];
