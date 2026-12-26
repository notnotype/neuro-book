/**
 * 开书仪式的模型（docs/specs/writing/book-opening.md）：持有草稿、当前在哪一幕、星璃的对话与共创请求，界面只呈现它、把动作交回来。
 * 不碰 DOM；远程、时钟与保存都由入口注入。
 *
 * 共创请求的规矩：
 * - 同一时间只有一个在写（`thinking`），换幕、换星、离开时作废上一个：它的回答不再落进草稿，等着它的那几格改用内置种子；
 * - 没有模型、模型没答成，都退回内置种子，作者随时能往下走；没答成时另留一句话与“再试一次”；
 * - 作者没到过的幕不起草：没看过的内容不会进作品。
 */

import {computed, reactive, ref, toRaw, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextParams} from "@notnotype/nb-ui/text";
import type {TextPort} from "@notnotype/nb-ui/text-port";

import type {OpeningCreateInput, OpeningCreateOutcome, TemplateInfo} from "nbook/plugins/projects/shared/contracts";

import type {bookOpeningRemoteContract, ComposeAct} from "../shared/contracts";
import {bookOpeningText} from "../shared/text";
import type {BookOpeningTextKey} from "../shared/text";
import {addFoundStars, addPerson, addRule, chooseStar, digest, emptyDraft, FIELD_IDS, isStarted, seedCast, seedPact, seedWorld, speak, splitName, suggestCast, suggestPact, suggestWorld, writeField} from "./draft";
import type {Draft, FieldId} from "./draft";
import {landing} from "./landing";
import type {LandingWords} from "./landing";
import {seedContent} from "./seeds/content";
import type {WorldKit} from "./seeds/content";
import {BLANK_TEMPLATE, biomeOf, genreOf, GENRES, SAMPLE_TEMPLATE} from "./seeds/genres";

/** 星海里的一颗星。 */
export interface SkyStar {
    readonly id: string;
    readonly title: string;
    readonly seed: string;
    /** 题材 id；示例书与第三方模板的星没有题材。 */
    readonly genre: string | null;
    readonly genreName: string;
    readonly x: number;
    readonly y: number;
    readonly size: number;
    readonly kind: "genre" | "found" | "sample" | "template";
    readonly template: string | null;
}

export type ModelState = "unknown" | "ready" | "missing";

/** 一次共创等多久：推理型模型慢，但再久作者就该先用种子往下走了。 */
const COMPOSE_TIMEOUT_MS = 90_000;
const INSPIRE_TIMEOUT_MS = 60_000;
const SAVE_DELAY_MS = 600;
const ACTS: ReadonlyArray<ComposeAct | null> = [null, "pact", "world", "cast"];
/** 一片星域的大小：移出这么远算到了没去过的地方。 */
export const SECTOR = {width: 520, height: 420} as const;

export interface OpeningHost {
    readonly remote: RemoteClient<typeof bookOpeningRemoteContract>;
    readonly text: TextPort;
    readonly clock: RuntimeClock;
    /** 上次没写完的草稿；读不到按没有处理。 */
    readonly saved: Promise<Draft | null>;
    /** 记下草稿；null 为清掉。 */
    readonly save: (draft: Draft | null) => void;
    /** 打开设置里的模型分区；给了服务商就停在它的密钥上，没给是去接上一家。 */
    readonly openModels: (provider: string | null) => void;
    readonly report: (event: string, message: string) => void;
}

/** 没答成的原因；界面各写一句话。认不出的都算 `other`。 */
export type FailureReason = "auth" | "quota" | "rate_limit" | "network" | "other";

export interface ComposeFailure {
    readonly reason: FailureReason;
    /** 作者这次说的话，她没听见；没说话（请她写一版）时是空串。界面放回输入框，“再试一次”原样再说。 */
    readonly say: string;
    readonly provider: string | null;
}

const REASONS: ReadonlySet<string> = new Set<FailureReason>(["auth", "quota", "rate_limit", "network"]);

export interface Opening {
    readonly draft: Draft;
    readonly model: Readonly<Ref<ModelState>>;
    readonly thinking: Readonly<Ref<boolean>>;
    /** 这一次没答成：界面写明原因、给“再试一次”，密钥与额度的问题多一个去设置的入口。 */
    readonly failed: Readonly<Ref<ComposeFailure | null>>;
    /** 正在给一片新星域凝星。 */
    readonly condensing: Readonly<Ref<boolean>>;
    /** 没有模型时，内置的灵感星也用完了：再往外走就给配置模型的提示。 */
    readonly exhausted: Readonly<Ref<boolean>>;
    readonly creating: Readonly<Ref<boolean>>;
    readonly refusal: Readonly<Ref<{readonly field: "title" | null; readonly message: string} | null>>;
    readonly question: ComputedRef<string>;
    readonly echo: ComputedRef<string>;
    readonly genreName: ComputedRef<string>;
    stars(templates: ReadonlyArray<TemplateInfo> | null): SkyStar[];
    refreshModel(): Promise<void>;
    openModels(): void;
    /** 没答成时去改那一家的密钥或额度。 */
    openFailedProvider(): void;
    choose(star: SkyStar): void;
    startBlank(): void;
    goTo(act: number): void;
    setMode(mode: Draft["mode"]): void;
    say(text: string): void;
    /** 请星璃按现在的草稿再写一版（没点名任何一格）。 */
    redraft(): void;
    /** 没答成之后再试一次：上次说了话就把那句话再说一遍，不重复记进对话。 */
    retry(): void;
    explore(x: number, y: number): void;
    startOver(): void;
    land(templates: ReadonlyArray<TemplateInfo> | null, create: (input: OpeningCreateInput) => Promise<OpeningCreateOutcome>): Promise<string | null>;
    /** 示例书不经过四幕：直接按示例模板建一本。 */
    landSample(title: string, create: (input: OpeningCreateInput) => Promise<OpeningCreateOutcome>): Promise<string | null>;
    clearRefusal(): void;
    /** 接收外部插件（如扫榜立项）交接，合并进当前活跃草稿实例而不覆盖 `by: "human"` 字段，并返回合并后快照。 */
    applyExternalHandoff(patch: {readonly mappedStar: string | null; readonly seedNote: string}): Draft;
    dispose(): void;
}

export function createOpening(host: OpeningHost): Opening {
    const draft = reactive(emptyDraft()) as Draft;
    const model = ref<ModelState>("unknown");
    const thinking = ref(false);
    const failed = ref<ComposeFailure | null>(null);
    const condensing = ref(false);
    const exhausted = ref(false);
    const creating = ref(false);
    const refusal = ref<{readonly field: "title" | null; readonly message: string} | null>(null);
    /** 星璃此刻的话：与历史分开放，换幕时换掉而不必往历史里塞一条。 */
    const spoken = ref<{readonly echo: string; readonly question: string | null}>({echo: "", question: null});

    const t = (key: BookOpeningTextKey, params?: TextParams): string => host.text.t(bookOpeningText(key, params));
    const locale = (): "zh-CN" | "en-US" => (host.text.locale.value === "zh-CN" ? "zh-CN" : "en-US");
    const content = () => seedContent(locale());
    const kit = (): WorldKit | null => {
        const genre = draft.genre === null ? null : genreOf(draft.genre);
        return genre === null ? null : content().kits[genre.group];
    };
    const genreName = computed(() => (draft.genre === null ? "" : content().genres[draft.genre]?.name ?? ""));

    let disposed = false;
    let writing: AbortController | null = null;
    let exploring: AbortController | null = null;
    let cancelSave: (() => void) | null = null;
    /** 落了盘或从头再来之后，草稿不再自动写回记录。 */
    let saving = false;

    // 草稿的保存

    const snapshot = (): Draft => JSON.parse(JSON.stringify(toRaw(draft))) as Draft;
    function saveNow(): void {
        cancelSave?.();
        cancelSave = null;
        host.save(isStarted(draft) ? snapshot() : null);
    }
    void host.saved.then((previous) => {
        // 读得慢时作者可能已经动手了：不拿旧草稿盖掉新写的。
        if (!disposed && previous !== null && !isStarted(draft)) {
            Object.assign(draft, previous);
            greet();
        }
        saving = true;
    });
    watch(draft, () => {
        if (!saving || disposed) return;
        cancelSave?.();
        cancelSave = host.clock.schedule(saveNow, SAVE_DELAY_MS);
    }, {deep: true});

    // 星璃的话

    /** 这一幕里还空着、值得问的一件事。 */
    function nextQuestion(): string {
        if (draft.act === 0) return t("lyra.opening");
        if (draft.act === 1) {
            const empty = FIELD_IDS.find((id) => draft.fields[id].text.trim() === "");
            return empty === undefined ? t("lyra.pactReady") : t(`lyra.ask.${empty}`);
        }
        return t(draft.act === 2 ? "lyra.ask.rule" : "lyra.ask.person");
    }
    const question = computed(() => spoken.value.question ?? nextQuestion());
    const echo = computed(() => spoken.value.echo);
    function greet(): void {
        spoken.value = {echo: "", question: null};
    }

    // 共创

    function seedAct(act: number): void {
        const source = kit();
        if (source === null) return;
        if (act === 1) seedPact(draft, source);
        else if (act === 2) {
            if (draft.rules.length + draft.places.length === 0 || draft.rules.every((rule) => rule.by === "human")) seedWorld(draft, source);
        } else if (act === 3) seedCast(draft, source);
    }

    function stopWriting(): void {
        writing?.abort();
        writing = null;
        thinking.value = false;
    }

    async function compose(act: number, say: string): Promise<void> {
        const name = ACTS[act];
        if (name === null || name === undefined) return;
        stopWriting();
        failed.value = null;
        const controller = new AbortController();
        writing = controller;
        thinking.value = true;
        const genes = [
            ...(draft.relation === null ? [] : [t(`genes.relation.${draft.relation}`)]),
            ...draft.devices.map((device) => t(`genes.device.${device}`)),
            ...(draft.tone === null ? [] : [t(`genes.tone.${draft.tone}`)]),
        ];
        const result = await host.remote.compose(
            {locale: locale(), act: name, book: digest(draft, {genre: genreName.value, genes}), say, asked: draft.asked},
            {signal: controller.signal, timeout: COMPOSE_TIMEOUT_MS},
        );
        // 作废的回答：换了幕、换了星或已经离开，草稿早就按别的走了。
        if (writing !== controller || disposed) return;
        writing = null;
        thinking.value = false;
        if (!result.ok) {
            if (result.code === "no-model") {
                model.value = "missing";
                if (say !== "") keepSaying(act, say);
            } else {
                // 作者说的多半是要求或问题，不是要写进某一格的字：她没听见时不替作者写进草稿，留着再说一遍。
                const detail = result.code === "model-failed" ? result.detail : null;
                const reason = detail === null ? "network" : REASONS.has(detail.kind) ? detail.kind as FailureReason : "other";
                failed.value = {reason, say, provider: detail?.provider ?? null};
                host.report("book-opening.compose-failed", `Composing failed: ${result.code}`);
            }
            seedAct(act);
            return;
        }
        const reply = result.value;
        const fresh = say === "";
        if (reply.pact !== undefined) suggestPact(draft, reply.pact);
        if (reply.rules !== undefined || reply.places !== undefined) suggestWorld(draft, reply, fresh);
        if (reply.people !== undefined || reply.bonds !== undefined) suggestCast(draft, reply, fresh);
        // 模型只给了一半（例如没给挡路的人）：空着的格子仍用种子补上，作者看到的是完整的一幕。
        if (fresh) seedAct(act);
        const asks = reply.question !== null && draft.asked < 3;
        if (asks) draft.asked += 1;
        spoken.value = {echo: reply.echo, question: asks ? reply.question : null};
        const line = [reply.echo, asks ? reply.question : ""].filter((part) => part !== "" && part !== null).join(" ");
        if (line !== "") speak(draft, "lyra", line);
    }

    /** 没有模型时，作者说的话直接放到这一幕还空着的地方，算作者写的。 */
    function keepSaying(act: number, say: string): void {
        if (act === 1) {
            const empty = (["premise", "hero", "foe", "stakes", "title"] as const).find((id) => draft.fields[id].text.trim() === "");
            if (empty !== undefined) writeField(draft, empty, say);
            else writeField(draft, "premise", say);
        } else if (act === 2) {
            const {name, rest} = splitName(say);
            addRule(draft, {name: name ?? "", text: rest, cost: ""}, "human");
        } else if (act === 3) {
            const {name, rest} = splitName(say);
            addPerson(draft, {name: name ?? say.slice(0, 12), role: name === null ? "" : rest, want: "", secret: ""}, "human");
        }
        spoken.value = {echo: t("lyra.kept"), question: null};
    }

    /** 第一次走进一幕时起草它；作者一开始就进的是这一幕看得见的内容，没到过的幕不动。 */
    function draftAct(act: number): void {
        if (act === 0 || draft.drafted.includes(act)) return;
        draft.drafted.push(act);
        if (model.value === "ready") void compose(act, "");
        else seedAct(act);
    }

    /** 离开时还没等到回答的那一幕：用种子补上，回来看到的不是空的。 */
    function settleAct(): void {
        if (writing === null) return;
        stopWriting();
        seedAct(draft.act);
    }

    function goTo(act: number): void {
        const target = Math.max(0, Math.min(3, act));
        if (target === draft.act) return;
        settleAct();
        failed.value = null;
        refusal.value = null;
        draft.act = target;
        greet();
        draftAct(target);
    }

    async function refreshModel(): Promise<void> {
        const result = await host.remote.available({});
        if (disposed) return;
        // 问不到就当没有：全流程照样走得通。
        model.value = result.ok && result.value.problem === null ? "ready" : "missing";
        if (!result.ok) host.report("book-opening.available-failed", `Asking for the model failed: ${result.code}`);
    }

    // 星海

    function stars(templates: ReadonlyArray<TemplateInfo> | null): SkyStar[] {
        const {genres} = content();
        const list: SkyStar[] = GENRES.map((genre) => ({
            id: genre.id, title: genres[genre.id]!.star, seed: genres[genre.id]!.seed, genre: genre.id, genreName: genres[genre.id]!.name,
            x: genre.x, y: genre.y, size: genre.size, kind: "genre", template: genre.template,
        }));
        for (const star of draft.found) list.push({id: star.id, title: star.title, seed: star.seed, genre: star.genre, genreName: genres[star.genre]?.name ?? "", x: star.x, y: star.y, size: star.size, kind: "found", template: genreOf(star.genre)?.template ?? null});
        const sample = templates?.find((template) => template.id === SAMPLE_TEMPLATE);
        if (sample !== undefined) list.push({id: "sample", title: t("sky.sampleTitle"), seed: t("sky.sampleSeed"), genre: null, genreName: t("sky.sample"), x: -92, y: -34, size: 1.3, kind: "sample", template: sample.id});
        // 第三方插件带来的模板各成一颗星，排在主星带外侧的一段弧上。
        const extensions = (templates ?? []).filter((template) => template.group === "extension").slice(0, 12);
        for (const [index, template] of extensions.entries()) {
            const angle = Math.PI * 0.2 + index * 0.42;
            const words = (value: TemplateInfo["title"]): string => host.text.t(value);
            list.push({id: `template:${template.id}`, title: words(template.title), seed: words(template.summary), genre: null, genreName: words(template.accent.mood), x: Math.cos(angle) * 640, y: Math.sin(angle) * 330, size: 0.92, kind: "template", template: template.id});
        }
        return list;
    }

    function choose(star: SkyStar): void {
        settleAct();
        if (star.kind === "template") {
            chooseStar(draft, {id: star.id, title: "", seed: star.seed, genre: ""});
            draft.genre = null;
            draft.template = star.template;
        } else if (star.genre !== null) chooseStar(draft, {id: star.id, title: star.title, seed: star.seed, genre: star.genre});
        draft.act = 0;
        goTo(1);
    }

    function startBlank(): void {
        settleAct();
        chooseStar(draft, {id: "blank", title: "", seed: "", genre: ""});
        draft.genre = null;
        draft.template = BLANK_TEMPLATE;
        // 空白手稿就是空白的：这一幕不起草，等作者自己写，或者主动请星璃写。
        draft.drafted = [1, 2, 3];
        draft.act = 0;
        goTo(1);
    }

    function explore(x: number, y: number): void {
        const cell = `${String(Math.round(x / SECTOR.width))},${String(Math.round(y / SECTOR.height))}`;
        if (draft.act !== 0 || condensing.value || draft.visited.includes(cell)) return;
        draft.visited.push(cell);
        const local = (): void => {
            const known = new Set(stars(null).map((star) => star.title));
            const fresh = content().wild.filter((star) => !known.has(star.star)).slice(0, 2);
            addFoundStars(draft, fresh.map((star) => ({title: star.star, seed: star.seed, genre: star.genre})), {x, y});
            exhausted.value = fresh.length === 0;
        };
        if (model.value !== "ready") {
            local();
            return;
        }
        const {genres} = content();
        const near = [...GENRES].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, 3).map((genre) => genres[genre.id]!.name);
        const controller = new AbortController();
        exploring = controller;
        condensing.value = true;
        void host.remote.inspire({
            locale: locale(),
            genres: GENRES.map((genre) => ({id: genre.id, name: genres[genre.id]!.name})),
            genes: [...draft.devices.map((device) => t(`genes.device.${device}`)), ...(draft.tone === null ? [] : [t(`genes.tone.${draft.tone}`)])],
            known: stars(null).map((star) => star.title).slice(-80),
            near,
        }, {signal: controller.signal, timeout: INSPIRE_TIMEOUT_MS}).then((result) => {
            if (disposed || exploring !== controller) return;
            exploring = null;
            condensing.value = false;
            if (result.ok) {
                addFoundStars(draft, result.value.stars, {x, y});
                return;
            }
            if (result.code === "no-model") model.value = "missing";
            else host.report("book-opening.inspire-failed", `Finding new stars failed: ${result.code}`);
            local();
        });
    }

    // 说话

    function say(input: string): void {
        const text = input.trim().slice(0, 1000);
        if (text === "") return;
        // 她没听见的那句话已经在对话里了，原样再说一遍不记第二行。
        if (failed.value?.say !== text) speak(draft, "author", text);
        if (draft.act === 0) {
            // 一句话就能开头：它就是这本书的一句话，题材之后随时能补。
            settleAct();
            const matched = GENRES.find((genre) => text.includes(content().genres[genre.id]!.name));
            chooseStar(draft, {id: matched?.id ?? "spoken", title: "", seed: "", genre: matched?.id ?? ""});
            if (matched === undefined) {
                draft.genre = null;
                draft.template = BLANK_TEMPLATE;
            }
            writeField(draft, "premise", text);
            goTo(1);
            return;
        }
        if (model.value === "ready") void compose(draft.act, text);
        else keepSaying(draft.act, text);
    }

    // 落盘

    const words = (): LandingWords => ({
        notes: t("landing.notes"),
        notesKind: t("landing.notesKind"),
        ruleKind: t("landing.ruleKind"),
        lead: t("landing.lead"),
        opponent: t("landing.opponent"),
        rule: (index) => t("landing.rule", {index}),
        line: (label, text) => t(`landing.lines.${label}`, {text}),
        tone: [
            ...(genreName.value === "" ? [] : [genreName.value]),
            ...(draft.relation === null ? [] : [t(`genes.relation.${draft.relation}`)]),
            ...draft.devices.map((device) => t(`genes.device.${device}`)),
            ...(draft.tone === null ? [] : [t(`genes.tone.${draft.tone}`)]),
        ].join(t("landing.join")),
    });

    async function submit(input: OpeningCreateInput, create: (input: OpeningCreateInput) => Promise<OpeningCreateOutcome>): Promise<string | null> {
        if (creating.value) return null;
        creating.value = true;
        refusal.value = null;
        try {
            const outcome = await create(input);
            if (outcome.ok) return outcome.id;
            refusal.value = {field: outcome.field, message: outcome.message};
            return null;
        } finally {
            creating.value = false;
        }
    }

    return {
        draft,
        model,
        thinking,
        failed,
        condensing,
        exhausted,
        creating,
        refusal,
        question,
        echo,
        genreName,
        stars,
        refreshModel,
        openModels: () => host.openModels(null),
        openFailedProvider: () => host.openModels(failed.value?.provider ?? null),
        choose,
        startBlank,
        goTo,
        setMode: (mode) => {
            settleAct();
            refusal.value = null;
            draft.mode = mode;
        },
        say,
        redraft: () => {
            if (draft.act === 0) return;
            if (model.value === "ready") void compose(draft.act, "");
            else seedAct(draft.act);
        },
        retry: () => {
            const words = failed.value?.say ?? "";
            if (draft.act === 0) return;
            if (words !== "") say(words);
            else if (model.value === "ready") void compose(draft.act, "");
            else seedAct(draft.act);
        },
        explore,
        startOver: () => {
            stopWriting();
            exploring?.abort();
            exploring = null;
            condensing.value = false;
            failed.value = null;
            exhausted.value = false;
            refusal.value = null;
            Object.assign(draft, emptyDraft());
            greet();
            saveNow();
        },
        land: async (templates, create) => {
            if (draft.fields.title.text.trim() === "") {
                refusal.value = {field: "title", message: t("landing.needTitle")};
                return null;
            }
            settleAct();
            const id = await submit(landing(draft, words(), (templates ?? []).map((template) => template.id)), create);
            if (id !== null) {
                // 书已经在书架上了，草稿不再留着。
                saving = false;
                cancelSave?.();
                cancelSave = null;
                host.save(null);
            }
            return id;
        },
        landSample: (title, create) => submit({title, description: "", template: SAMPLE_TEMPLATE, sections: []}, create),
        clearRefusal: () => {
            refusal.value = null;
        },
        applyExternalHandoff: (patch) => {
            cancelSave?.();
            cancelSave = null;
            if (patch.mappedStar !== null && (draft.genre === null || !isStarted(draft))) {
                draft.genre = patch.mappedStar;
                draft.template = genreOf(patch.mappedStar)?.template ?? null;
                draft.biome = biomeOf(patch.mappedStar);
            }
            if (patch.seedNote.trim() !== "") {
                suggestPact(draft, {premise: patch.seedNote.trim()});
            }
            return snapshot();
        },
        dispose: () => {
            if (disposed) return;
            if (saving) saveNow();
            disposed = true;
            stopWriting();
            exploring?.abort();
        },
    };
}

export type {FieldId};
