/**
 * 本机回环的假 SMTP 服务器（真实 TCP）：支持 EHLO、AUTH PLAIN / LOGIN、STARTTLS、隐式 TLS、MAIL / RCPT / DATA，
 * 记录收到的邮件与认证凭据；可配置拒绝认证。收件正文按 base64 解码后交给断言。
 * `misbehave` 让它模拟行为不端的服务器（升级后不握手、只有三位码的末行、无换行灌数据），用来验证客户端不会被拖死。
 */

import {createServer} from "node:net";
import type {Server, Socket} from "node:net";
import {createServer as createTlsServer, TLSSocket} from "node:tls";

import {TEST_CERT_PEM, TEST_KEY_PEM} from "./test-tls-material";

export interface ReceivedMail {
    readonly from: string;
    readonly to: string[];
    readonly subject: string;
    readonly body: string;
    readonly raw: string;
}

export interface FakeSmtp {
    readonly port: number;
    readonly mails: ReceivedMail[];
    /** 每次成功解析的 AUTH：用户名与密码。 */
    readonly logins: Array<{readonly username: string; readonly password: string; readonly viaTls: boolean}>;
    stop(): void;
}

export interface FakeSmtpOptions {
    readonly mode?: "plain" | "starttls" | "tls";
    readonly authMethods?: readonly string[];
    /** 只接受这组凭据，其余返回 535。 */
    readonly accept?: {readonly username: string; readonly password: string};
    /**
     * - `starttls-no-handshake`：回 `220` 之后不再读写（需要 `mode: "starttls"`）；
     * - `bare-final-code`：EHLO 响应的末行只有 `250`，没有空格与文本；
     * - `flood-without-newline`：连上后直接灌一大段没有换行的数据，不发问候。
     */
    readonly misbehave?: "starttls-no-handshake" | "bare-final-code" | "flood-without-newline";
}

function decodeSubject(raw: string): string {
    const match = /^=\?UTF-8\?B\?(.+)\?=$/u.exec(raw.trim());
    return match === null ? raw.trim() : Buffer.from(match[1]!, "base64").toString("utf8");
}

export async function startFakeSmtp(options: FakeSmtpOptions = {}): Promise<FakeSmtp> {
    const mode = options.mode ?? "plain";
    const authMethods = options.authMethods ?? ["PLAIN", "LOGIN"];
    const mails: ReceivedMail[] = [];
    const logins: FakeSmtp["logins"] = [];
    const sockets = new Set<Socket>();

    const handle = (initial: Socket): void => {
        let socket: Socket = initial;
        sockets.add(initial);
        initial.on("close", () => sockets.delete(initial));
        let secure = initial instanceof TLSSocket;
        let buffer = "";
        let state: "command" | "data" | "login-user" | "login-pass" = "command";
        let loginUser = "";
        let from = "";
        let to: string[] = [];
        let data = "";

        const write = (line: string): void => void socket.write(`${line}\r\n`);
        const finishAuth = (username: string, password: string): void => {
            const ok = options.accept === undefined || (options.accept.username === username && options.accept.password === password);
            if (ok) logins.push({username, password, viaTls: secure});
            write(ok ? "235 2.7.0 Authentication successful" : "535 5.7.8 Authentication credentials invalid");
        };

        const onLine = (line: string): void => {
            if (state === "data") {
                if (line === ".") {
                    const separator = data.indexOf("\r\n\r\n");
                    const head = separator < 0 ? data : data.slice(0, separator);
                    const bodyRaw = separator < 0 ? "" : data.slice(separator + 4);
                    const subject = decodeSubject(/^Subject: (.*)$/mu.exec(head)?.[1] ?? "");
                    const body = /Content-Transfer-Encoding: base64/iu.test(head) ? Buffer.from(bodyRaw.replace(/\s+/gu, ""), "base64").toString("utf8") : bodyRaw;
                    mails.push({from, to, subject, body, raw: data});
                    data = "";
                    state = "command";
                    write("250 2.0.0 queued");
                } else {
                    data += `${line.startsWith("..") ? line.slice(1) : line}\r\n`;
                }
                return;
            }
            if (state === "login-user") {
                loginUser = Buffer.from(line, "base64").toString("utf8");
                state = "login-pass";
                write("334 UGFzc3dvcmQ6");
                return;
            }
            if (state === "login-pass") {
                state = "command";
                finishAuth(loginUser, Buffer.from(line, "base64").toString("utf8"));
                return;
            }
            const upper = line.toUpperCase();
            if (upper.startsWith("EHLO") && options.misbehave === "bare-final-code") {
                socket.write("250-cosmos.fake\r\n250\r\n");
            } else if (upper.startsWith("EHLO")) {
                const lines = ["250-cosmos.fake"];
                if (mode === "starttls" && !secure) lines.push("250-STARTTLS");
                lines.push(`250 AUTH ${authMethods.join(" ")}`);
                socket.write(`${lines.join("\r\n")}\r\n`);
            } else if (upper === "STARTTLS") {
                write("220 Ready to start TLS");
                const plain = socket;
                plain.removeAllListeners("data");
                if (options.misbehave === "starttls-no-handshake") return;
                const wrapped = new TLSSocket(plain, {isServer: true, key: TEST_KEY_PEM, cert: TEST_CERT_PEM});
                wrapped.setEncoding("utf8");
                wrapped.on("data", (chunk: string) => onData(chunk));
                wrapped.on("error", () => undefined);
                socket = wrapped;
                secure = true;
            } else if (upper.startsWith("AUTH PLAIN")) {
                const [, username = "", password = ""] = Buffer.from(line.slice(11).trim(), "base64").toString("utf8").split("\u0000");
                finishAuth(username, password);
            } else if (upper === "AUTH LOGIN") {
                state = "login-user";
                write("334 VXNlcm5hbWU6");
            } else if (upper.startsWith("MAIL FROM:")) {
                from = /<(.*)>/u.exec(line)?.[1] ?? "";
                to = [];
                write("250 2.1.0 ok");
            } else if (upper.startsWith("RCPT TO:")) {
                to.push(/<(.*)>/u.exec(line)?.[1] ?? "");
                write("250 2.1.5 ok");
            } else if (upper === "DATA") {
                state = "data";
                write("354 End data with <CR><LF>.<CR><LF>");
            } else if (upper === "QUIT") {
                write("221 2.0.0 bye");
                socket.end();
            } else {
                write("502 5.5.2 unrecognized");
            }
        };
        const onData = (chunk: string): void => {
            buffer += chunk;
            for (;;) {
                const newline = buffer.indexOf("\r\n");
                if (newline < 0) break;
                const line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 2);
                onLine(line);
            }
        };

        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => onData(chunk));
        socket.on("error", () => undefined);
        if (options.misbehave === "flood-without-newline") socket.write("x".repeat(200_000));
        else write("220 cosmos.fake ESMTP ready");
    };

    const server: Server = mode === "tls"
        ? (createTlsServer({key: TEST_KEY_PEM, cert: TEST_CERT_PEM}, handle) as unknown as Server)
        : createServer(handle);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("fake smtp has no port");
    return {
        port: address.port,
        mails,
        logins,
        stop: () => {
            server.close();
            // 行为不端的连接不会自己结束，不销毁的话测试进程会被它们拖着不退出。
            for (const socket of sockets) socket.destroy();
        },
    };
}
