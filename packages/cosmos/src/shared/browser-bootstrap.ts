/**
 * 浏览器引导协议：`/api/runtime/bootstrap` 的请求路径与 TypeBox Schema（前后端共用）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

export const BROWSER_BOOTSTRAP_PATH = "/api/runtime/bootstrap";
export const BROWSER_PROTOCOL_VERSION = 1;

export const BrowserBootstrapPluginSchema = Type.Object({
    id: Type.String({minLength: 1}),
    version: Type.String({minLength: 1}),
}, {additionalProperties: false});

export const BrowserBootstrapSchema = Type.Object({
    protocolVersion: Type.Literal(BROWSER_PROTOCOL_VERSION),
    revision: Type.String({minLength: 1}),
    runId: Type.String({minLength: 1}),
    plugins: Type.Array(BrowserBootstrapPluginSchema),
    rpc: Type.Object({
        port: Type.Integer({minimum: 1, maximum: 65_535}),
        path: Type.String({minLength: 1}),
    }, {additionalProperties: false}),
}, {additionalProperties: false});

export type BrowserBootstrap = Static<typeof BrowserBootstrapSchema>;

export function declaredProtocolVersion(raw: unknown): number | null {
    if (typeof raw !== "object" || raw === null || !("protocolVersion" in raw)) return null;
    const value = (raw as {protocolVersion?: unknown}).protocolVersion;
    return typeof value === "number" ? value : null;
}
