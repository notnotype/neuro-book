/**
 * 作品迁移的清单（docs/specs/runtime/project-migrations.md）：按执行次序排列，只在末尾追加；发布过的 `id` 与先后次序不改。
 */

import {worldLogV3} from "./0001-world-log-v3";
import type {ProjectMigration} from "./migration";

export const PROJECT_MIGRATIONS: ReadonlyArray<ProjectMigration> = [worldLogV3];
