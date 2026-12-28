/**
 * Lab 的草稿区（docs/specs/ui/component-lab.md 的“草稿区”）：界面评审的 Vue 自由设计原型，支持
 * `drafts/<Work>-<Task>/` 以及多版本/三代理盲评子目录 `drafts/<Work>-<Task>/<arm-or-round>/`，
 * 目录里的 `fixtures.ts` 导出 `fixtures` 数组（推荐用 `defineDraftFixture` 轻量登记，无需手写 `.md` 与 `*Fixture.vue`）。
 * 新目录放进来就会出现在 Lab 的 `drafts` 组下，不用改总登记表。草稿只在源码开发环境里有，可以引别的插件的界面组件。
 */
import type {LabDraftIndexEntry} from "../component-index-model";
import {collectLabFixtureEntries, draftGroupPathFromModule, type LabFixture} from "../fixtures/define";

export {draftGroupPathFromModule};

const collectedDrafts = collectLabFixtureEntries(import.meta.glob("./**/fixtures.ts", {eager: true}));

export const draftFixtures: LabFixture[] = collectedDrafts.map(({path, fixture}) => {
    const groupPath = draftGroupPathFromModule(path);
    return {
        ...fixture,
        draft: {
            ...fixture.draft,
            groupPath,
        },
    };
});

/** 供组件索引（`component-index.ts`）为无同名 `.md` 的草稿组件自动合成可挂载条目。 */
export const draftIndexEntries: LabDraftIndexEntry[] = draftFixtures.map((fixture) => ({
    name: fixture.component,
    groupPath: [...(fixture.draft?.groupPath ?? ["drafts"])],
    ...(fixture.draft?.title !== undefined ? {title: fixture.draft.title} : {}),
    ...(fixture.draft?.displayMode !== undefined ? {displayMode: fixture.draft.displayMode} : {}),
}));
