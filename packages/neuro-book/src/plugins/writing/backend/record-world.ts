/** 记账要项目那边做的几样（docs/specs/writing/record.md）：剧情插件只算、世界服务来写。两种失败在这里并成一个码。 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {WriteRequest} from "@notnotype/nb-canon/schema";

import {canonWorldContract, fromRemote} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CanonResult, CanonOutputs, Published, RemoteRaw} from "nbook/plugins/canon/shared/contracts";
import {plotRecordContract} from "nbook/plugins/plot/shared/contracts";
import type {Known, MarkedChapter, PastText, RecordComposed, RecordFollowed, RecordPrompt, RecordRefs, Yield} from "nbook/plugins/plot/shared/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

export interface RecordWorld {
    prompt(project: string, input: {readonly chapter: string; readonly text: string | null}): Promise<CanonResult<RecordPrompt | null>>;
    compose(project: string, input: {readonly chapter: string; readonly text: string | null; readonly requestId: string; readonly refs: RecordRefs; readonly reply: string; readonly known: readonly Known[]; readonly draft: string | null; readonly yields: readonly Yield[]}): Promise<CanonResult<RecordComposed>>;
    /** 有对上过的节拍的几章。 */
    marked(project: string): Promise<CanonResult<readonly MarkedChapter[]>>;
    follow(project: string, input: {readonly chapter: string; readonly text: string | null; readonly requestId: string; readonly past: readonly PastText[]; readonly known: readonly Known[]; readonly now: number; readonly yields: readonly Yield[]}): Promise<CanonResult<RecordFollowed>>;
    publish(project: string, request: WriteRequest): Promise<CanonResult<{readonly revision: string}>>;
    /** 这次写入写成了没有；写成了交回修订。 */
    outcome(project: string, requestId: string): Promise<CanonResult<string | null>>;
    revert(project: string, input: {readonly revision: string; readonly withDependents: boolean; readonly requestId: string}): Promise<CanonResult<null>>;
    /** 一次修订是哪个后台任务写的；作者与 Agent 写的为 null。 */
    taskOf(project: string, revision: string): Promise<CanonResult<string | null>>;
    /** 正文变了就说是哪一章；说不出哪一章、或中间断过，给 null。返回停止的函数。 */
    watchText(project: string, listener: (chapter: string | null) => void): () => void;
}

/** 项目进程重启、换代以后隔这么久再订一次。 */
const RESUBSCRIBE_MS = 2_000;

/** `plot` 与 `canon` 两种业务失败都把原来的码露出来。 */
function plain<T>(result: RemoteRaw): CanonResult<T> {
    if (!result.ok && result.code === "plot") return {ok: false, failure: result.detail as CanonFailure};
    return fromRemote<T>(result);
}
const then = <A, B>(result: CanonResult<A>, use: (value: A) => CanonResult<B>): CanonResult<B> => (result.ok ? use(result.value) : result);

export function remoteRecordWorld(remote: ActivationContext["remote"], clock: RuntimeClock): RecordWorld {
    const plot = (project: string) => remote.use(plotRecordContract).at({project});
    const canon = (project: string) => remote.use(canonWorldContract).at({project});
    return {
        prompt: async (project, input) => plain(await plot(project).prompt(input)),
        compose: async (project, input) => plain(await plot(project).compose({...input, refs: [...input.refs], known: [...input.known], yields: [...input.yields]})),
        marked: async (project) => then(plain<{chapters: MarkedChapter[]}>(await plot(project).marked({})), ({chapters}) => ({ok: true, value: chapters})),
        follow: async (project, input) => plain(await plot(project).follow({...input, past: input.past.map(({at, text}) => ({at, text})), known: [...input.known], yields: [...input.yields]})),
        publish: async (project, request) => plain<Published>(await canon(project).publish({request})),
        outcome: async (project, requestId) => then(plain<CanonOutputs["outcome"]>(await canon(project).outcome({requestId})), (found) => ({ok: true, value: found.published ? found.revision : null})),
        revert: async (project, input) => then(plain<Published>(await canon(project).revert({...input, by: {kind: "author"}})), () => ({ok: true, value: null})),
        taskOf: async (project, id) => then(plain<CanonOutputs["revision"]>(await canon(project).revision({id})), ({revision}) => ({ok: true, value: revision?.by.kind === "task" ? revision.by.name : null})),
        watchText: (project, listener) => {
            let stopped = false;
            let release = (): void => undefined;
            const again = (): void => {
                if (!stopped) release = clock.schedule(() => void subscribe(), RESUBSCRIBE_MS);
            };
            const subscribe = async (): Promise<void> => {
                const found = await canon(project).events.textChanged.subscribe({}, ({chapter}) => listener(chapter ?? null), {onResync: () => listener(null), onEnd: again});
                if (!found.ok) return again();
                if (stopped) return found.value.release();
                release = () => found.value.release();
                listener(null);
            };
            void subscribe();
            return () => {
                stopped = true;
                release();
            };
        },
    };
}
