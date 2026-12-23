/**
 * `nbook.book-opening` 的浏览器入口（docs/specs/writing/book-opening.md）：把铺满窗口的开书界面交给书架的 `projects.opening`。
 * 每次打开建一份模型，关掉即释放；没写完的草稿在记录里，下次打开接着写。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h, onBeforeUnmount, watch} from "vue";
import type {PropType} from "vue";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {PROJECTS_OPENING_POINT} from "nbook/plugins/projects/shared/contracts";
import type {OpeningProps} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_WINDOW_OPEN_KEY, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import type {ComponentSlotImplementation} from "nbook/shared/component-slot";
import {clockKey} from "nbook/shared/host";
import {windowTextPort} from "nbook/shared/window-text";
import {windowTextKey} from "nbook/shared/window-text-key";

import {descriptor} from "../plugin";
import {bookOpeningRemoteContract} from "../shared/contracts";
import {openingDraftStore} from "./draft-store";
import type {OpeningDraftStore} from "./draft-store";
import {createOpening} from "./opening";

const OPENING = "nbook.book-opening.cosmos";

export const bookOpeningBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: storageKey}, {key: clockKey}, {key: commandServiceKey}, {key: publicStateKey}, {key: windowTextKey, required: false}],
        contributions: [{capability: PROJECTS_OPENING_POINT, id: OPENING, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const settings = context.services.require(settingsKey);
            const storage = context.services.require(storageKey);
            const clock = context.services.require(clockKey);
            const commands = context.services.require(commandServiceKey);
            const state = context.services.require(publicStateKey);
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            const remote = context.remote.use(bookOpeningRemoteContract);
            const report = (event: string, message: string): void => {
                diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}});
            };
            // 草稿记录第一次打开开书时才读：只看书架、写作的窗口不为它多读一次。
            let store: OpeningDraftStore | null = null;
            const drafts = (): OpeningDraftStore => (store ??= openingDraftStore.create(context, {storage, diagnostics}));
            const settingsOpen = (): boolean => {
                const read = state.read(SETTINGS_WINDOW_OPEN_KEY);
                return read.status === "ready" && read.value === true;
            };

            const implementation: ComponentSlotImplementation = {
                load: async () => {
                    const BookOpening = (await import("./components/BookOpening.vue")).default;
                    return defineComponent({
                        name: "BookOpeningOverlay",
                        props: {
                            templates: {type: Array as PropType<OpeningProps["templates"]>, default: null},
                            create: {type: Function as PropType<OpeningProps["create"]>, required: true},
                        },
                        emits: ["close", "open"],
                        setup: (props, {emit}) => {
                            const opening = createOpening({
                                remote,
                                text,
                                clock,
                                saved: drafts().actions.load(),
                                save: (draft) => drafts().actions.save(draft),
                                openModels: () => void commands.execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, focus: "add", layer: "user"}).then((result) => {
                                    if (!result.ok) report("book-opening.settings-not-opened", "Opening the model settings failed");
                                }),
                                report,
                            });
                            void opening.refreshModel();
                            // 从设置里配好模型回来：不用重开，星璃就能接上话。
                            watch(settingsOpen, (open, before) => {
                                if (before && !open) void opening.refreshModel();
                            });
                            onBeforeUnmount(() => opening.dispose());
                            return () => h(BookOpening, {opening, templates: props.templates, create: props.create, onClose: () => emit("close"), onOpen: (id: string) => emit("open", id)});
                        },
                    });
                },
            };
            return {contributions: {[PROJECTS_OPENING_POINT]: {[OPENING]: implementation}}};
        },
    })],
};
