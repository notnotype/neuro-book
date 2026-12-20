/**
 * 标签上的名字的来源（docs/specs/workbench/editor.md 输出 78）：编辑器不认识作品的章节，由别的插件经服务 `editorFileTitlesKey`
 * 登记。来源在编辑器区建好之后才登记也行：`of` 在响应式求值里读登记表，登记与撤掉时标签重新取名。
 */

import {shallowRef} from "@vue/reactivity";

import type {EditorFileTitle, EditorFileTitles, EditorFileTitleSource} from "../shared/contracts";

export function createFileTitles(): EditorFileTitles & {readonly of: EditorFileTitleSource} {
    const sources = shallowRef<ReadonlyArray<EditorFileTitleSource>>([]);
    return {
        register: (source) => {
            sources.value = [...sources.value, source];
            return () => {
                sources.value = sources.value.filter((other) => other !== source);
            };
        },
        of: (address): EditorFileTitle | null => {
            for (const source of sources.value) {
                const given = source(address);
                if (given !== null) return given;
            }
            return null;
        },
    };
}
