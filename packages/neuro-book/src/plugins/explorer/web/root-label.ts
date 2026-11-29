/**
 * 根行的名字（docs/specs/workbench/files-explorer.md）：项目根是作品名，用户资产根是“用户资产”，挂载方案用中文名（与编辑器的
 * 标签提示、面包屑同一张表 `schemeTitle`），不显示方案名；方案名在悬停与“复制路径”里。
 */

import {useText} from "@notnotype/nb-ui/text-port";

import {schemeTitle} from "nbook/plugins/files/shared/contracts";

import {useExplorerText} from "./text";

/** 在组件的 `setup` 里调用；交回的函数按方案与作品名（没有绑定项目时为 null）给出根名。 */
export function useRootLabel(): (scheme: string, projectTitle: string | null | undefined) => string {
    const text = useExplorerText();
    const port = useText();
    return (scheme, projectTitle) => {
        if (scheme === "project") return projectTitle ?? text("tree.projectRoot");
        if (scheme === "user") return text("tree.userRoot");
        return port.t(schemeTitle(scheme));
    };
}
