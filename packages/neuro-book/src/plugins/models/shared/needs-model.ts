/**
 * “还没有模型”的模型一侧（docs/specs/models/connect.md“术语”）：快照里没有任何角色绑着模型。Profile 有没有指名模型由对话的
 * 宿主另判，这里只看模型服务自己的快照。绑着但用不了的不算，走对话的提示卡。
 */

import type {ModelsSnapshot} from "@notnotype/nb-models/contract";

export const needsModel = (snapshot: Pick<ModelsSnapshot, "roles">): boolean => snapshot.roles.every((role) => role.model === null);
