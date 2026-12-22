import type {PluginDescriptor} from "nbook/manifest";
import {OWNER_ROOTS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentOwnerRootDeclaration} from "nbook/plugins/agent/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {DEFAULT_PRESET, GENERAL_PRESET, GENERAL_PROFILE, presetsPoint} from "./shared/contracts";

/**
 * 主对话里的单数地址 `bot://` → 方案 `bots`，整个 bot 目录是自有根、人设除外（docs/specs/bots/memory.md 输出 3、4）：写记忆不问，改人设照审批
 * 模式问。一个 bot 的几场聊天共用这个目录（`shared`，输出 13）。登记要两端都看得到（浏览器按它打开对话里的 `bot://` 链接），所以写在描述顶层。
 */
const BOT_ROOT: AgentOwnerRootDeclaration = {name: "bot", scheme: "bots", own: {except: ["persona.md"]}, shared: true};

/**
 * bot（docs/specs/bots/bots.md、main-conversation.md、view.md）：按插件交出的预设建 bot、在服务端持有每个 bot 的主对话；浏览器入口是
 * 左侧栏的 bot 视图，经远程服务 `nbook.bots/bots` 调服务端。主对话里的人设与常驻记忆由服务端入口的两个自动扩展交给官方槽位
 * `persona`、`memory`（memory.md 输出 5、8）。
 *
 * 内置预设（星璃与助手）是顶层声明：路径相对内置资源的根（`backend/builtin-root.ts`）。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.bots",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributionPoints: [presetsPoint],
    contributions: [
        {capability: presetsPoint.id, id: DEFAULT_PRESET, declaration: {name: "星璃", avatar: "lyra/avatar.webp", profile: "nbook.bots.companion", persona: "lyra/persona.md"}},
        // 通用预设“助手”（bots.md 输出 2、32）：岗位不带写作设定，人设是只有标题与三条的“相处方式”空模板。
        {capability: presetsPoint.id, id: GENERAL_PRESET, declaration: {name: "助手", avatar: "general/avatar.webp", profile: GENERAL_PROFILE, persona: "general/persona.md"}},
        {capability: OWNER_ROOTS_POINT, id: "nbook.bots.bot", declaration: BOT_ROOT},
    ],
};
