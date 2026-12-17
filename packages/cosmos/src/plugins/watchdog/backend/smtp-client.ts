/**
 * 最小 SMTP 客户端（`node:net` / `node:tls`）：EHLO、可选 STARTTLS 或隐式 TLS、AUTH PLAIN / LOGIN、发信、探活。
 *
 * 为什么手写：只需要“登录并发一封纯文本告警邮件”，引入完整邮件库（含 MIME 解析、连接池）超出需要；
 * 协议面很窄，且探活与发信共用同一条握手路径，由本机假 SMTP 服务器的测试覆盖。
 *
 * 安全约束：
 * - 密码只在 AUTH 步骤编码发送，不进错误说明、不进日志；失败只给类别码；
 * - `security: "none"` 不加密，只适用于本机或受信网络，凭据明文走线（调用方应只在回环上用）；
 * - 证书校验默认开启，私有 CA 通过 `ca` 传入 PEM。
 */

import {connect as netConnect, isIP} from "node:net";
import type {Socket} from "node:net";
import {connect as tlsConnect} from "node:tls";
import type {TLSSocket} from "node:tls";

export type SmtpSecurity = "none" | "starttls" | "tls";

export interface SmtpConnectionConfig {
    readonly host: string;
    readonly port: number;
    readonly security: SmtpSecurity;
    /** 私有 CA 的 PEM 证书（公开材料，不是密钥）。 */
    readonly ca?: string;
}

export interface SmtpCredentials {
    readonly username: string;
    readonly password: string;
}

export interface SmtpMail {
    readonly from: string;
    readonly to: readonly string[];
    readonly subject: string;
    readonly text: string;
}

export type SmtpFailureCode = "unreachable" | "timeout" | "tls_failed" | "auth_failed" | "rejected" | "protocol_error";

export class SmtpError extends Error {
    constructor(readonly code: SmtpFailureCode, message: string) {
        super(message);
        this.name = "SmtpError";
    }
}

export interface SmtpProbeResult {
    readonly ok: boolean;
    readonly code: SmtpFailureCode | null;
    readonly latencyMs: number;
    readonly starttls: boolean;
    readonly authMethods: readonly string[];
    readonly authenticated: boolean;
}

interface Reply {
    readonly code: number;
    readonly lines: readonly string[];
}

const COMMAND_TIMEOUT_MS = 10_000;

/** TLS 的 SNI 不允许是 IP 地址；连 IP 时不设，证书仍按主机地址校验。 */
function tlsHostOptions(config: SmtpConnectionConfig): {host?: string; servername?: string; ca?: string} {
    return {
        ...(isIP(config.host) === 0 ? {servername: config.host} : {}),
        ...(config.ca === undefined ? {} : {ca: config.ca}),
    };
}

/** 把一条连接上的数据按“行”解析成多行响应（`250-` 续行，`250 ` 结束）。 */
class ReplyReader {
    #buffer = "";
    readonly #pending: Array<{resolve: (reply: Reply) => void; reject: (error: Error) => void}> = [];
    readonly #lines: string[] = [];
    readonly #ready: Reply[] = [];
    #failure: Error | null = null;

    push(chunk: string): void {
        this.#buffer += chunk;
        for (;;) {
            const newline = this.#buffer.indexOf("\n");
            if (newline < 0) break;
            const line = this.#buffer.slice(0, newline).replace(/\r$/u, "");
            this.#buffer = this.#buffer.slice(newline + 1);
            this.#lines.push(line);
            const match = /^(\d{3})([ -])/u.exec(line);
            if (match !== null && match[2] === " ") {
                const reply: Reply = {code: Number(match[1]), lines: this.#lines.splice(0)};
                const waiter = this.#pending.shift();
                if (waiter === undefined) this.#ready.push(reply);
                else waiter.resolve(reply);
            }
        }
    }

    fail(error: Error): void {
        this.#failure = error;
        for (const waiter of this.#pending.splice(0)) waiter.reject(error);
    }

    next(timeoutMs: number): Promise<Reply> {
        const ready = this.#ready.shift();
        if (ready !== undefined) return Promise.resolve(ready);
        if (this.#failure !== null) return Promise.reject(this.#failure);
        return new Promise<Reply>((resolve, reject) => {
            const timer = setTimeout(() => reject(new SmtpError("timeout", "SMTP server did not answer in time.")), timeoutMs);
            this.#pending.push({
                resolve: (reply) => {
                    clearTimeout(timer);
                    resolve(reply);
                },
                reject: (error) => {
                    clearTimeout(timer);
                    reject(error);
                },
            });
        });
    }
}

class SmtpSession {
    #socket: Socket | TLSSocket;
    #reader = new ReplyReader();

    private constructor(socket: Socket | TLSSocket) {
        this.#socket = socket;
        this.#attach(socket);
    }

    #attach(socket: Socket | TLSSocket): void {
        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => this.#reader.push(chunk));
        socket.on("error", (error: Error) => this.#reader.fail(new SmtpError(error.message.includes("TLS") || error.message.includes("certificate") ? "tls_failed" : "unreachable", "SMTP connection failed.")));
        socket.on("close", () => this.#reader.fail(new SmtpError("protocol_error", "SMTP connection closed unexpectedly.")));
    }

    static async open(config: SmtpConnectionConfig): Promise<SmtpSession> {
        const socket = await new Promise<Socket | TLSSocket>((resolve, reject) => {
            const timer = setTimeout(() => reject(new SmtpError("timeout", "SMTP connection timed out.")), COMMAND_TIMEOUT_MS);
            const onError = (error: Error): void => {
                clearTimeout(timer);
                reject(new SmtpError(config.security === "tls" ? "tls_failed" : "unreachable", `SMTP connection failed (${error.name}).`));
            };
            const ready = (opened: Socket | TLSSocket): void => {
                clearTimeout(timer);
                opened.removeListener("error", onError);
                resolve(opened);
            };
            const opened = config.security === "tls"
                ? tlsConnect({host: config.host, port: config.port, ...tlsHostOptions(config)}, () => ready(opened))
                : netConnect({host: config.host, port: config.port}, () => ready(opened));
            opened.once("error", onError);
        });
        return new SmtpSession(socket);
    }

    async expect(accept: readonly number[], failure: SmtpFailureCode = "protocol_error"): Promise<Reply> {
        const reply = await this.#reader.next(COMMAND_TIMEOUT_MS);
        if (!accept.includes(reply.code)) throw new SmtpError(failure, `SMTP server answered ${String(reply.code)}.`);
        return reply;
    }

    async command(line: string, accept: readonly number[], failure: SmtpFailureCode = "protocol_error"): Promise<Reply> {
        this.#socket.write(`${line}\r\n`);
        return this.expect(accept, failure);
    }

    /** STARTTLS 之后把同一条连接升级成 TLS，并换一个全新的响应读取器。 */
    async upgrade(config: SmtpConnectionConfig): Promise<void> {
        const plain = this.#socket;
        plain.removeAllListeners("data");
        plain.removeAllListeners("close");
        plain.removeAllListeners("error");
        const secured = await new Promise<TLSSocket>((resolve, reject) => {
            const tls = tlsConnect({socket: plain, ...tlsHostOptions(config)}, () => resolve(tls));
            tls.once("error", () => reject(new SmtpError("tls_failed", "SMTP STARTTLS handshake failed.")));
        });
        this.#reader = new ReplyReader();
        this.#socket = secured;
        this.#attach(secured);
    }

    sendRaw(data: string): void {
        this.#socket.write(data);
    }

    close(): void {
        this.#socket.destroy();
    }
}

function capabilities(reply: Reply): {starttls: boolean; authMethods: string[]} {
    const lines = reply.lines.map((line) => line.slice(4).toUpperCase());
    const auth = lines.find((line) => line.startsWith("AUTH "));
    return {
        starttls: lines.includes("STARTTLS"),
        authMethods: auth === undefined ? [] : auth.slice(5).split(/\s+/u).filter((method) => method !== ""),
    };
}

async function handshake(
    session: SmtpSession,
    config: SmtpConnectionConfig,
    credentials: SmtpCredentials | null,
): Promise<{starttls: boolean; authMethods: string[]; authenticated: boolean}> {
    await session.expect([220]);
    let ehlo = await session.command("EHLO cosmos.local", [250]);
    let caps = capabilities(ehlo);
    // 升级到 TLS 之后的第二次 EHLO 不再宣告 STARTTLS，所以“服务器支持 STARTTLS”以第一次的为准。
    const offeredStarttls = caps.starttls;
    if (config.security === "starttls") {
        if (!caps.starttls) throw new SmtpError("tls_failed", "SMTP server does not offer STARTTLS.");
        await session.command("STARTTLS", [220], "tls_failed");
        await session.upgrade(config);
        ehlo = await session.command("EHLO cosmos.local", [250]);
        caps = capabilities(ehlo);
    }
    let authenticated = false;
    if (credentials !== null) {
        if (caps.authMethods.includes("PLAIN")) {
            const token = Buffer.from(`\u0000${credentials.username}\u0000${credentials.password}`, "utf8").toString("base64");
            await session.command(`AUTH PLAIN ${token}`, [235], "auth_failed");
        } else if (caps.authMethods.includes("LOGIN")) {
            await session.command("AUTH LOGIN", [334], "auth_failed");
            await session.command(Buffer.from(credentials.username, "utf8").toString("base64"), [334], "auth_failed");
            await session.command(Buffer.from(credentials.password, "utf8").toString("base64"), [235], "auth_failed");
        } else {
            throw new SmtpError("auth_failed", "SMTP server offers no supported AUTH method.");
        }
        authenticated = true;
    }
    return {...caps, starttls: offeredStarttls, authenticated};
}

function encodeHeader(value: string): string {
    // 邮件头里的非 ASCII 文字用 RFC 2047 encoded-word；纯 ASCII 原样写，换行一律去掉防头注入。
    const clean = value.replace(/[\r\n]+/gu, " ");
    // eslint-disable-next-line no-control-regex
    return /^[\u0020-\u007e]*$/u.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function bareAddress(value: string): string {
    return value.replace(/[\r\n<>]/gu, "").trim();
}

function buildMessage(mail: SmtpMail): string {
    const body = Buffer.from(mail.text, "utf8").toString("base64").replace(/(.{76})/gu, "$1\r\n");
    return [
        `From: ${bareAddress(mail.from)}`,
        `To: ${mail.to.map(bareAddress).join(", ")}`,
        `Subject: ${encodeHeader(mail.subject)}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${crypto.randomUUID()}@cosmos.local>`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=utf-8",
        "Content-Transfer-Encoding: base64",
        "",
        body,
    ].join("\r\n");
}

export async function probeSmtp(config: SmtpConnectionConfig, credentials: SmtpCredentials | null): Promise<SmtpProbeResult> {
    const started = Date.now();
    let session: SmtpSession | null = null;
    try {
        session = await SmtpSession.open(config);
        const result = await handshake(session, config, credentials);
        await session.command("QUIT", [221]).catch(() => undefined);
        return {ok: true, code: null, latencyMs: Date.now() - started, ...result};
    } catch (error) {
        const code = error instanceof SmtpError ? error.code : "protocol_error";
        return {ok: false, code, latencyMs: Date.now() - started, starttls: false, authMethods: [], authenticated: false};
    } finally {
        session?.close();
    }
}

export async function sendSmtpMail(config: SmtpConnectionConfig, credentials: SmtpCredentials | null, mail: SmtpMail): Promise<void> {
    let session: SmtpSession | null = null;
    try {
        session = await SmtpSession.open(config);
        await handshake(session, config, credentials);
        await session.command(`MAIL FROM:<${bareAddress(mail.from)}>`, [250], "rejected");
        for (const recipient of mail.to) await session.command(`RCPT TO:<${bareAddress(recipient)}>`, [250, 251], "rejected");
        await session.command("DATA", [354], "rejected");
        // 点填充：以 `.` 开头的行补一个 `.`，避免提前结束 DATA。正文已是 base64，这里只是兜底。
        session.sendRaw(`${buildMessage(mail).replace(/^\./gmu, "..")}\r\n.\r\n`);
        await session.expect([250], "rejected");
        await session.command("QUIT", [221]).catch(() => undefined);
    } finally {
        session?.close();
    }
}
