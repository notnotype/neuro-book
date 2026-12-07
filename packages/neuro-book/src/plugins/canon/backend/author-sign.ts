/**
 * 作者确认的轻量进程内 HMAC-SHA256 签发与校验（docs/specs/canon/revisions.md 输出 21）。
 *
 * 密钥仅驻留宿主进程内存，绝不落盘进 `.nbook/world/`（ADR 0039）。持久化密钥、离线复验与对抗同权限无沙箱本地代码
 * 的 OS 隔离明确暂缓。
 */

import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto";

import {authorizationBinds, signedContent} from "@notnotype/nb-canon";
import type {Authorization, AuthorSource, NeededAuthorization, RevertRequest, WriteRequest} from "@notnotype/nb-canon";

import type {AuthorConfirm} from "../shared/contracts";

const HEX_64 = /^[0-9a-f]{64}$/u;

export interface BrowserConfirmSignInput {
    readonly request: WriteRequest | RevertRequest;
    readonly needed: readonly NeededAuthorization[];
    readonly now: string;
    readonly confirm: AuthorConfirm;
    readonly author?: string;
}

export interface AuthorSigner {
    readonly project: string;
    verify(source: AuthorSource): boolean;
    signBrowserConfirm(input: BrowserConfirmSignInput): readonly Authorization[];
}

function sha256Hex(text: string): string {
    return createHash("sha256").update(text).digest("hex");
}

/** 为一个项目宿主实例创建 32 字节随机进程内 HMAC-SHA256 签名器。 */
export function createAuthorSigner(project: string, key: Buffer = randomBytes(32)): AuthorSigner {
    const mac = (payload: string): Buffer => createHmac("sha256", key).update(payload).digest();

    return {
        project,
        verify(source) {
            if (!HEX_64.test(source.signature)) return false;
            const given = Buffer.from(source.signature, "hex");
            const expected = mac(signedContent(source));
            return given.length === expected.length && timingSafeEqual(given, expected);
        },
        signBrowserConfirm({request, needed, now, confirm, author}) {
            const actor = author !== undefined && author.length > 0 ? author : "author";
            return needed.map((item) => {
                const binds = authorizationBinds(
                    "puts" in request
                        ? {project, request, decision: item.decision, transition: item.transition}
                        : {project, request, decision: item.decision, transition: item.transition, fields: item.fields},
                    sha256Hex,
                );
                const unsigned: Omit<AuthorSource, "signature"> = {
                    author: actor,
                    via: "confirm",
                    id: confirm.id !== undefined && confirm.id.length > 0 ? confirm.id : `confirm:${request.requestId}:${item.decision}`,
                    quote: confirm.quote ?? request.title ?? item.transition,
                    time: now,
                    binds,
                };
                return {
                    decision: item.decision,
                    transition: item.transition,
                    source: {...unsigned, signature: mac(signedContent(unsigned)).toString("hex")},
                };
            });
        },
    };
}
