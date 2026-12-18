/**
 * 启动场景的地址参数（docs/specs/ui/workbench-shell.md 的场景条目）：书架建好作品后整页导航到 `/?project=<短名>&scene=<名>`，
 * 工作台读到参数后立即从地址栏去掉（刷新不重复切换），等场景记录读完再选中对应的场景。
 *
 * 参数值是书架与模板能说出来的几个名字（`writing` 写作、`world` 设定、`agent` 和 AI 一起），不是场景贡献 id：第三方场景的 id 不由
 * 书架决定；不认识的名字当作没有这个参数，不报错。纯函数，不碰 DOM。
 */

import {AGENT_SCENE_ID, CANON_SCENE_ID, LAUNCH_SCENE_PARAM, WRITING_SCENE_ID} from "../shared/scenes";

const LAUNCH_SCENES: Readonly<Record<string, string>> = {writing: WRITING_SCENE_ID, world: CANON_SCENE_ID, agent: AGENT_SCENE_ID};

/** 地址里要求的场景 id；没有参数或名字不认识为 null。 */
export function launchSceneOf(href: string): string | null {
    const name = new URL(href).searchParams.get(LAUNCH_SCENE_PARAM);
    return name !== null && Object.hasOwn(LAUNCH_SCENES, name) ? LAUNCH_SCENES[name] ?? null : null;
}

/** 去掉场景参数，其余原样保留；不论名字认不认识都去掉。 */
export function withoutLaunchScene(href: string): string {
    const url = new URL(href);
    url.searchParams.delete(LAUNCH_SCENE_PARAM);
    return url.href;
}
