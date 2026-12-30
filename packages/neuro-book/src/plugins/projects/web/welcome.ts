/**
 * 欢迎页的宿主（docs/specs/workbench/bookshelf.md 的“欢迎页”）：把作品信息、统计、快捷入口与编辑器给的最近打开交给
 * `WelcomePage`，把它的动作换成命令与整页导航。每次挂上（标签成为活动标签）重新取一次作品信息与项目根的列出：
 * 欢迎页不常驻，取的是那一刻的样子。
 */

import {defineComponent, h, onMounted, shallowRef} from "vue";
import type {Component, PropType} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {CANON_NEW_CHAPTER_COMMAND} from "nbook/plugins/canon/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import {diagnosticText} from "nbook/shared/localized-text";
import type {TextResolver} from "nbook/shared/localized-text";

import {BACK_TO_SHELF_COMMAND} from "../shared/contracts";
import type {projectsRemoteContract, ShelfStats} from "../shared/contracts";
import {projectsText} from "../shared/text";

export const WELCOME_PAGE_ID = "nbook.projects.welcome";

/** 快捷入口：项目根下名字以这些词开头的文件与文件夹。 */
const QUICK_PREFIXES = ["大纲", "设定"];

export interface WelcomeHostOptions {
    readonly component: Component;
    /** 窗口绑定的作品；没有绑定项目时为 null。 */
    readonly project: {readonly id: string; readonly title: string} | null;
    /** 书籍信息窗口里此刻的书名与简介：在那里改完，这一页跟着变；还没取到时为 null。 */
    readonly current?: () => {readonly title: string; readonly description: string | null} | null;
    readonly remote: Pick<RemoteClient<typeof projectsRemoteContract>, "shelf">;
    /** 没有文件服务时为 null：没有快捷入口。 */
    readonly files: Pick<FilesService, "list"> | null;
    readonly commands: Pick<CommandService, "execute">;
    /** 新建章节失败的原因按它给出（当前显示语言）。 */
    readonly text: TextResolver;
    readonly now: () => number;
    /** 命令面板的快捷键（已按平台写好）；没有时为 null。 */
    readonly shortcut: () => string | null;
    readonly report: (message: string) => void;
}

/** 快捷入口：项目根下名字以“大纲”“设定”开头的文件与文件夹，按这两个词的先后、再按名字排。 */
export function quickEntries(entries: ReadonlyArray<{readonly name: string; readonly kind: string}>): Array<{readonly address: string; readonly name: string; readonly kind: "file" | "folder"}> {
    const rank = (name: string): number => QUICK_PREFIXES.findIndex((prefix) => name.startsWith(prefix));
    return entries
        .filter((entry) => (entry.kind === "file" || entry.kind === "directory") && rank(entry.name) >= 0)
        .sort((a, b) => rank(a.name) - rank(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((entry) => ({address: `project://${entry.name}`, name: entry.name, kind: entry.kind === "directory" ? "folder" as const : "file" as const}));
}

export function createWelcomeHost(options: WelcomeHostOptions): Component {
    return defineComponent({
        name: "WelcomeHost",
        props: {context: {type: Object as PropType<EditorPageContext>, required: true}},
        setup: (props) => {
            const description = shallowRef<string | null>(null);
            const stats = shallowRef<ShelfStats | null>(null);
            const quick = shallowRef<ReadonlyArray<{readonly address: string; readonly name: string; readonly kind: "file" | "folder"}>>([]);
            const creating = shallowRef(false);
            const problem = shallowRef<string | null>(null);
            const now = shallowRef(new Date(options.now()).toISOString());
            /** 作品信息与项目根的列出还在取：根上标 aria-busy，免得把“还没有简介”这类缺省当成结果（截图工具也据此等）。 */
            const loading = shallowRef(options.project !== null);

            const execute = (command: string, args: Record<string, unknown>): void => {
                void options.commands.execute(command, args, {source: "user"}).then((result) => {
                    if (!result.ok) options.report(`${command} failed: ${diagnosticText(result.reason)}`);
                });
            };

            onMounted(async () => {
                const project = options.project;
                if (project === null) return;
                const files = options.files;
                const [shelf, listing] = await Promise.all([options.remote.shelf({}), files === null ? null : files.list("project://")]);
                loading.value = false;
                now.value = new Date(options.now()).toISOString();
                if (shelf.ok) {
                    const item = shelf.value.find((candidate) => candidate.id === project.id);
                    description.value = item?.description ?? null;
                    stats.value = item?.stats ?? null;
                } else {
                    options.report(`The welcome page could not read the project info: ${shelf.code}`);
                }
                if (listing === null) return;
                if (listing.ok) {
                    quick.value = quickEntries(listing.value.entries);
                } else {
                    options.report(`The welcome page could not list the project root: ${listing.code}`);
                }
            });

            /** 新建章节与章节目录走同一条写入（正文目录里的一章，不是项目根的散文件）；进行中按钮忙，失败原因写在按钮下。 */
            const newChapter = async (): Promise<void> => {
                if (creating.value) return;
                creating.value = true;
                problem.value = null;
                try {
                    const created = await options.commands.execute(CANON_NEW_CHAPTER_COMMAND, {}, {source: "user"});
                    if (created.ok) return;
                    problem.value = options.text.t(projectsText("welcome.createFailed", {reason: options.text.t(created.reason)}));
                    options.report(`${CANON_NEW_CHAPTER_COMMAND} failed: ${diagnosticText(created.reason)}`);
                } finally {
                    creating.value = false;
                }
            };

            return () => h(options.component, {
                title: options.current?.()?.title ?? options.project?.title ?? null,
                description: (options.current?.() ?? {description: description.value}).description,
                stats: stats.value,
                now: now.value,
                quick: quick.value,
                recent: props.context.recent,
                creating: creating.value,
                problem: problem.value,
                shortcut: options.shortcut(),
                "aria-busy": loading.value ? "true" : undefined,
                "onNew-chapter": () => void newChapter(),
                onOpen: (address: string) => execute("nbook.editor.open", {address, mode: "permanent"}),
                onReveal: (address: string) => execute("nbook.files.reveal", {address, expand: true}),
                onShelf: () => execute(BACK_TO_SHELF_COMMAND, {}),
            });
        },
    });
}
