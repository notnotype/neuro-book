/**
 * `nbook.book-opening` 的浏览器入口（docs/specs/writing/book-opening.md）：把铺满窗口的开书界面交给书架的 `projects.opening`。
 * 每次打开建一份模型，关掉即释放；没写完的草稿在记录里，下次打开接着写。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h, onBeforeUnmount, watch} from "vue";
import type {PropType} from "vue";

import {canonClientKey} from "nbook/plugins/canon/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {PROJECTS_BOOK_PAGES_POINT, PROJECTS_OPENING_POINT} from "nbook/plugins/projects/shared/contracts";
import type {BookPageDeclaration, BookPageHost, BookPageImplementation, BookPagePreviewHost, OpeningProps} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_WINDOW_OPEN_KEY, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import type {ComponentSlotImplementation} from "nbook/shared/component-slot";
import {clockKey} from "nbook/shared/host";
import {windowTextPort} from "nbook/shared/window-text";
import {windowTextKey} from "nbook/shared/window-text-key";

import {descriptor} from "../plugin";
import {bookOpeningHandoffKey, bookOpeningRemoteContract} from "../shared/contracts";
import type {BookOpeningHandoffService} from "../shared/contracts";
import {bookOpeningText} from "../shared/text";
import {emptyDraft, isStarted, suggestPact} from "./draft";
import {openingDraftStore} from "./draft-store";
import type {OpeningDraftStore} from "./draft-store";
import {createOpening} from "./opening";
import type {Opening} from "./opening";
import {createPactModel} from "./pact";
import {biomeOf, genreOf} from "./seeds/genres";

const OPENING = "nbook.book-opening.cosmos";

const CONTRACT_V1_TO_STAR_GENRE: Readonly<Record<string, string>> = {
    eastern_cultivation: "xianxia",
    western_fantasy: "western-fantasy",
    urban_modern: "modern-urban",
    scifi_futuristic: "scifi-space",
    historical_military: "alt-history",
    romance_relationship: "palace-intrigue",
    mystery_thriller: "mystery-detective",
    game_sports: "game-system",
    acg_derivative: "fanfic",
    nonfiction_essay: "literary-realism",
};

const CONTRACT_V1_COMPATIBLE_CAPSULES: Readonly<Record<string, ReadonlySet<string>>> = {
    eastern_cultivation: new Set(["xianxia", "xuanhuan", "wuxia"]),
    western_fantasy: new Set(["western-fantasy"]),
    urban_modern: new Set(["modern-urban", "urban-aura", "urban-power", "era-story", "ancient-farming", "literary-realism"]),
    scifi_futuristic: new Set(["scifi-space", "apocalypse"]),
    historical_military: new Set(["alt-history", "real-history"]),
    romance_relationship: new Set(["palace-intrigue", "ceo-romance", "campus-youth", "ancient-farming"]),
    mystery_thriller: new Set(["mystery-detective", "rule-horror", "supernatural-horror"]),
    game_sports: new Set(["game-system"]),
    acg_derivative: new Set(["fanfic"]),
    nonfiction_essay: new Set(["literary-realism"]),
};

function resolveStarGenreForHandoff(recommendedGenre: string | null, subGenreCapsules: readonly string[]): string | null {
    const allowedSet = recommendedGenre !== null ? CONTRACT_V1_COMPATIBLE_CAPSULES[recommendedGenre] : undefined;
    const compatibleCapsule = subGenreCapsules.find(
        (id) => genreOf(id) !== null && (allowedSet === undefined || allowedSet.has(id)),
    ) ?? null;
    if (compatibleCapsule !== null) return compatibleCapsule;
    if (recommendedGenre !== null) {
        return CONTRACT_V1_TO_STAR_GENRE[recommendedGenre] ?? null;
    }
    return subGenreCapsules.find((id) => genreOf(id) !== null) ?? null;
}

export const PACT_BOOK_PAGE = "nbook.book-opening.pact";
const PACT_DECLARATION: BookPageDeclaration = {title: bookOpeningText("bookPact.title"), icon: "i-lucide-sparkles", group: "book", order: 0};

/** 书籍信息窗口里的“开书契约”。单独一个入口：它要世界，开书界面不要，世界不在时开书照样能用。 */
const pactEntry = defineEntry({
    id: "pact",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: canonClientKey, required: false}, {key: windowTextKey, required: false}],
    contributions: [{capability: PROJECTS_BOOK_PAGES_POINT, id: PACT_BOOK_PAGE, declaration: PACT_DECLARATION}],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const settings = context.services.require(settingsKey);
        const client = await context.services.resolve(canonClientKey);
        const text = await windowTextPort(context.services, () => displayLocale(settings));
        const model = createPactModel({
            canon: client.status === "resolved" ? client.instance : null,
            locale: () => text.locale.value,
            requestId: () => crypto.randomUUID(),
            title: (action) => text.t(bookOpeningText(`bookPact.revision.${action}`)),
            report: (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}),
        });
        context.signal.addEventListener("abort", () => model.dispose(), {once: true});
        const page: BookPageImplementation = {
            load: async () => {
                const PactPage = (await import("./components/PactPage.vue")).default;
                return defineComponent({
                    name: "PactPageHost",
                    props: {host: {type: Object as PropType<BookPageHost>, required: true}},
                    setup: (props) => {
                        model.want();
                        return () => h(PactPage, {model, host: props.host});
                    },
                });
            },
            preview: async () => {
                const PactPreview = (await import("./components/PactPreview.vue")).default;
                return defineComponent({
                    name: "PactPreviewHost",
                    props: {host: {type: Object as PropType<BookPagePreviewHost>, required: true}},
                    setup: (props) => {
                        model.want();
                        return () => h(PactPreview, {model, host: props.host});
                    },
                });
            },
            // 目录里的“已立”“未立”要知道立没立：窗口画出目录时才开始读世界，平时开着书不多读一次。
            summary: () => {
                queueMicrotask(() => model.want());
                const {kind} = model.state.value;
                if (kind !== "ready" && kind !== "missing") return null;
                return {badge: text.t(bookOpeningText(kind === "ready" ? "bookPact.made" : "bookPact.unmade")), line: ""};
            },
        };
        return {contributions: {[PROJECTS_BOOK_PAGES_POINT]: {[PACT_BOOK_PAGE]: page}}};
    },
});

export const bookOpeningBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [pactEntry, defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        provides: [bookOpeningHandoffKey],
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
            // 关窗口时入口先停、界面后卸载。store 从 abort 起不再收写入，它的监听在建 store 时才挂上；这一份先挂，还来得及存最后几个字。
            const open = new Set<() => void>();
            const activeOpenings = new Set<Opening>();
            let stopped = false;
            context.signal.addEventListener("abort", () => {
                for (const finish of open) finish();
                activeOpenings.clear();
                stopped = true;
            }, {once: true});
            const settingsOpen = (): boolean => {
                const read = state.read(SETTINGS_WINDOW_OPEN_KEY);
                return read.status === "ready" && read.value === true;
            };

            const handoffService: BookOpeningHandoffService = {
                applyDraftHandoff: async (input) => {
                    if (stopped) {
                        return {ok: false, message: "stopped"};
                    }
                    const mappedStar = resolveStarGenreForHandoff(input.recommendedGenre, input.subGenreCapsules);
                    const liveOpening = [...activeOpenings].at(-1) ?? null;
                    if (liveOpening !== null) {
                        const nextDraft = liveOpening.applyExternalHandoff({
                            mappedStar,
                            seedNote: input.seedNote,
                        });
                        return await drafts().actions.saveAndWait(nextDraft);
                    }

                    const loaded = await drafts().actions.loadChecked();
                    if (!loaded.ok) {
                        return {ok: false, message: loaded.message};
                    }
                    const draft = loaded.draft ?? emptyDraft();
                    if (mappedStar !== null && (draft.genre === null || !isStarted(draft))) {
                        draft.genre = mappedStar;
                        draft.template = genreOf(mappedStar)?.template ?? null;
                        draft.biome = biomeOf(mappedStar);
                    }
                    // 严禁预填任何竞品书名；作者已亲手写过的 `by: "human"` 字段由 suggestPact 自动转为待选 offer，绝不覆盖。
                    if (input.seedNote.trim() !== "") {
                        suggestPact(draft, {premise: input.seedNote.trim()});
                    }
                    return await drafts().actions.saveAndWait(draft);
                },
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
                                save: (draft) => {
                                    if (!stopped) drafts().actions.save(draft);
                                },
                                openModels: (provider) => void commands.execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, focus: provider ?? "add", layer: "user"}).then((result) => {
                                    if (!result.ok) report("book-opening.settings-not-opened", "Opening the model settings failed");
                                }),
                                report,
                            });
                            void opening.refreshModel();
                            // 从设置里配好模型回来：不用重开，星璃就能接上话。
                            watch(settingsOpen, (shown, before) => {
                                if (before && !shown) void opening.refreshModel();
                            });
                            open.add(opening.dispose);
                            activeOpenings.add(opening);
                            onBeforeUnmount(() => {
                                open.delete(opening.dispose);
                                activeOpenings.delete(opening);
                                opening.dispose();
                            });
                            return () => h(BookOpening, {opening, templates: props.templates, create: props.create, onClose: () => emit("close"), onOpen: (id: string) => emit("open", id)});
                        },
                    });
                },
            };
            return {
                services: [provideService(bookOpeningHandoffKey, handoffService)],
                contributions: {[PROJECTS_OPENING_POINT]: {[OPENING]: implementation}},
            };
        },
    })],
};
