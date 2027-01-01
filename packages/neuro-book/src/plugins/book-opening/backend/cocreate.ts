/**
 * 共创的提供方：把远程调用变成一次强制调工具的模型请求，再把工具参数收拾成合同里的形状。模型答得长了、多了、漏了都在这里收口：
 * 截到上限、丢掉空的与不认识的，浏览器拿到的一定能直接放进草稿。没有模型时回 `no-model`，不抛错。
 */

import {fail} from "@notnotype/nb-runtime/remote";
import {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
import type {CoreSettings, JsonValue, ModelPort, ModelRequest, ToolDeclaration} from "@notnotype/nb-harness/kernel/contracts";
import {splitReference} from "@notnotype/nb-models/config";
import {Type} from "typebox";

import {modelFailureLogFields} from "nbook/backend/model-failure-log";

import {BOOK_OPENING_PLUGIN} from "../shared/contracts";
import type {BookDigest, ComposeAct, ComposeReply, InspiredStar} from "../shared/contracts";
import {composePrompt, inspirePrompt} from "./prompts";

const PROFILE = "nbook.book-opening.lyra";
const TOOL_ID = "book-opening.answer";
const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;
/** 推理型模型的思考也算在输出里，给足余量；答案本身只有几百字。 */
const MAX_TOKENS = 8000;

const Text = Type.String();
const STARS_PARAMETERS = Type.Object({stars: Type.Array(Type.Object({title: Text, seed: Text, genre: Text}))});
const REPLY = {echo: Text, question: Type.Union([Text, Type.Null()])};
const COMPOSE_PARAMETERS = {
    pact: Type.Object({...REPLY, pact: Type.Object({title: Type.Optional(Text), premise: Type.Optional(Text), hero: Type.Optional(Text), foe: Type.Optional(Text), stakes: Type.Optional(Text)})}),
    world: Type.Object({...REPLY, rules: Type.Array(Type.Object({name: Text, text: Text, cost: Text})), places: Type.Array(Type.Object({name: Text, text: Text}))}),
    cast: Type.Object({...REPLY, people: Type.Array(Type.Object({name: Text, role: Text, want: Text, secret: Text})), bonds: Type.Array(Type.Object({from: Text, to: Text, label: Text}))}),
} as const;

type Failure = {readonly failed: ReturnType<typeof failure>};
const failure = (kind: string, retryable: boolean, provider: string | null) => fail("model-failed", {kind, retryable, provider});

const record = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const list = (value: unknown): ReadonlyArray<Readonly<Record<string, unknown>>> => (Array.isArray(value) ? value.map(record) : []);
/** 收成一行、截到上限；不是文字的当没给。 */
const line = (value: unknown, max: number): string => (typeof value === "string" ? [...value.replace(/\s+/gu, " ").trim()].slice(0, max).join("") : "");
/** 模型爱给书名带上书名号，书名里不要。 */
const bare = (value: string): string => value.replace(/^[《「“"]+|[》」”"]+$/gu, "");

export function cleanStars(args: unknown, genres: ReadonlySet<string>, fallback: string): InspiredStar[] {
    return list(record(args).stars)
        .map((star) => ({title: bare(line(star.title, 24)), seed: line(star.seed, 160), genre: typeof star.genre === "string" && genres.has(star.genre) ? star.genre : fallback}))
        .filter((star) => star.title !== "" && star.seed !== "")
        .slice(0, 3);
}

export function cleanReply(act: ComposeAct, args: unknown): ComposeReply | null {
    const input = record(args);
    const question = line(input.question, 60);
    const head = {echo: line(input.echo, 160), question: question === "" ? null : question};
    if (act === "pact") {
        const given = record(input.pact);
        const pact = Object.fromEntries(([["title", 40], ["premise", 300], ["hero", 240], ["foe", 240], ["stakes", 240]] as const)
            .map(([key, max]) => [key, key === "title" ? bare(line(given[key], max)) : line(given[key], max)] as const)
            .filter(([, value]) => value !== ""));
        return head.echo === "" && Object.keys(pact).length === 0 ? null : {...head, pact};
    }
    if (act === "world") {
        const rules = list(input.rules).map((rule) => ({name: line(rule.name, 24), text: line(rule.text, 240), cost: line(rule.cost, 200)})).filter((rule) => rule.name !== "" && rule.text !== "").slice(0, 4);
        const places = list(input.places).map((place) => ({name: line(place.name, 24), text: line(place.text, 240)})).filter((place) => place.name !== "").slice(0, 3);
        return head.echo === "" && rules.length + places.length === 0 ? null : {...head, rules, places};
    }
    const people = list(input.people).map((person) => ({name: line(person.name, 24), role: line(person.role, 60), want: line(person.want, 160), secret: line(person.secret, 160)})).filter((person) => person.name !== "").slice(0, 4);
    const bonds = list(input.bonds).map((bond) => ({from: line(bond.from, 24), to: line(bond.to, 24), label: line(bond.label, 30)})).filter((bond) => bond.from !== "" && bond.to !== "" && bond.from !== bond.to && bond.label !== "").slice(0, 6);
    return head.echo === "" && people.length === 0 ? null : {...head, people, bonds};
}

export function cocreateMethods(port: ModelPort | null, report: (kind: string, detail?: Readonly<Record<string, unknown>>) => void) {
    const resolve = () => (port === null ? {ok: false as const, code: "no-model"} : port.resolve({settings: SETTINGS, purpose: "background", profile: PROFILE, role: "main"}));

    async function ask(prompt: {readonly system: string; readonly user: string}, parameters: unknown, signal: AbortSignal): Promise<{readonly args: unknown; readonly provider: string | null} | Failure | {readonly problem: string}> {
        const resolution = resolve();
        if (!resolution.ok) return {problem: resolution.code};
        const provider = splitReference(resolution.info.id)?.provider ?? null;
        const tool: ToolDeclaration = {
            id: TOOL_ID,
            description: "交回这一次的结果。",
            parameters: parameters as {readonly [key: string]: JsonValue},
            provider: BOOK_OPENING_PLUGIN,
            version: "1",
            finish: true,
            concurrency: "exclusive",
            strict: false,
            effect: "read",
        };
        const reasoning = requestEffort(null, resolution);
        const request: ModelRequest = {
            purpose: "background",
            model: resolution.info.id,
            ...(reasoning.effort === undefined ? {} : {effort: reasoning.effort}),
            params: {
                maxTokens: Math.min(MAX_TOKENS, resolution.info.maxOutput ?? Number.POSITIVE_INFINITY),
                ...(reasoning.disableReasoning === true ? {disableReasoning: true} : {}),
            },
            headers: {},
            system: [{kind: "text", text: prompt.system, origin: ORIGIN}],
            messages: [{role: "user", content: [{kind: "text", text: prompt.user, origin: ORIGIN}]}],
            tools: [tool],
            toolChoice: {tool: TOOL_ID},
        };
        const response = await resolution.call(request, signal, () => undefined);
        if (response.stopReason === "error" || response.stopReason === "aborted" || response.stopReason === "length") {
            const kind = response.stopReason === "error" ? response.error?.kind ?? "provider" : response.stopReason;
            if (kind !== "aborted") {
                const detail = response.stopReason === "error"
                    ? {model: response.model || resolution.info.id, ...modelFailureLogFields(response.error)}
                    : {model: response.model || resolution.info.id};
                report(kind, detail);
            }
            return {failed: failure(kind, response.error?.retryable === true, provider)};
        }
        return {args: response.toolCalls.find((call) => call.tool === TOOL_ID)?.args ?? null, provider};
    }

    /** 答得不成样子：和连不上一样当作没答成，作者可以再试一次。 */
    const shapeless = (provider: string | null) => {
        report("shapeless");
        return failure("shapeless", true, provider);
    };

    return {
        available: () => {
            const resolution = resolve();
            return {ok: true as const, value: {problem: resolution.ok ? null : resolution.code}};
        },
        inspire: async (input: Parameters<typeof inspirePrompt>[0], context: {readonly signal: AbortSignal}) => {
            const answer = await ask(inspirePrompt(input), STARS_PARAMETERS, context.signal);
            if ("problem" in answer) return fail("no-model", {problem: answer.problem});
            if ("failed" in answer) return answer.failed;
            const stars = cleanStars(answer.args, new Set(input.genres.map((genre) => genre.id)), input.genres[0]!.id);
            return stars.length === 0 ? shapeless(answer.provider) : {ok: true as const, value: {stars}};
        },
        compose: async (input: {readonly locale: "zh-CN" | "en-US"; readonly act: ComposeAct; readonly book: BookDigest; readonly say: string; readonly asked: number}, context: {readonly signal: AbortSignal}) => {
            const answer = await ask(composePrompt(input), COMPOSE_PARAMETERS[input.act], context.signal);
            if ("problem" in answer) return fail("no-model", {problem: answer.problem});
            if ("failed" in answer) return answer.failed;
            const reply = cleanReply(input.act, answer.args);
            return reply === null ? shapeless(answer.provider) : {ok: true as const, value: reply};
        },
    };
}
