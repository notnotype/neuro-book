/** `nbook.agent/external-approvals` 的服务端实现：把内存里的待批准事项交给窗口。 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {JsonValue} from "@notnotype/nb-harness/kernel/contracts";

import type {externalApprovalsContract} from "../../shared/external-approvals";
import type {ApprovalPreview} from "../../shared/remote";
import {PAGE_BYTES} from "../frames";
import type {PreviewTokens} from "../remote";
import {trimRequest} from "../subagents/tree";
import type {ExternalApprovals, PendingApproval} from "./approvals";

export interface ApprovalsRemoteOptions {
    readonly approvals: ExternalApprovals;
    /** 作品的书名；没有或读不出为 null。 */
    readonly titleOf: (project: string) => Promise<string | null>;
    readonly previews: PreviewTokens;
    readonly preview: (item: PendingApproval, signal: AbortSignal) => Promise<ApprovalPreview>;
}

export function externalApprovalsRemote({approvals, titleOf, previews, preview}: ApprovalsRemoteOptions): RemoteImplementation<typeof externalApprovalsContract> {
    return {
        methods: {
            list: async (_input, context) => context.ok({items: await Promise.all(approvals.list().map(async ({id, client, chat, project, tool, args, effect, reason, cause, remember, requestedAt}) => ({
                id, client, project: project === null ? null : {id: project.id, name: project.name, title: await titleOf(project.id)}, tool, args: trimRequest(args as JsonValue) as Record<string, unknown>, effect, requestedAt,
                ...(chat === undefined ? {} : {chat}),
                ...(reason === undefined ? {} : {reason}),
                ...(cause === undefined ? {} : {cause}),
                ...(remember === undefined ? {} : {remember}),
            })))}),
            preview: async ({id}, context) => {
                const item = approvals.get(id);
                if (item === undefined) return context.fail("unknown-interaction");
                const shown = await preview(item, context.signal);
                const text = JSON.stringify(shown);
                const bytes = Buffer.byteLength(text);
                if (bytes <= PAGE_BYTES) return context.ok({kind: "inline", preview: shown});
                const token = previews.put(text);
                return token === null ? context.fail("result-too-large") : context.ok({kind: "oversized", token, bytes});
            },
            resolve: ({id, decision, note}, context) => {
                const result = approvals.resolve(id, decision, note);
                return result === "ok" ? context.ok({}) : context.fail(result);
            },
        },
        events: {
            changed: {
                subscribe(_filter, sink, context) {
                    if (context.signal.aborted) return;
                    const stop = approvals.onChanged(() => sink.next({}));
                    context.signal.addEventListener("abort", stop, {once: true});
                },
            },
        },
    };
}
