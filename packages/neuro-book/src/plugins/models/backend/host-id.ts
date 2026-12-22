/**
 * 用 ChatGPT 登录时告诉 OpenAI 的主机 id（`ext_agent_host_id`，docs/specs/models/service.md 输出 33）：每个状态根一个，首次登录前
 * 生成、之后一直沿用，存在状态根的 `agent/chatgpt-host-id`。它不是凭据，也不能认出用户：是随机的 `urn:uuid:`。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {dirname} from "node:path";

const HOST_ID = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export async function loadHostId(path: string): Promise<string> {
    const read = async (): Promise<string | null> => {
        try {
            const value = (await readFile(path, "utf8")).trim();
            return HOST_ID.test(value) ? value : null;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
        }
    };
    const existing = await read();
    if (existing !== null) return existing;
    const created = `urn:uuid:${randomUUID()}`;
    await mkdir(dirname(path), {recursive: true, mode: 0o700});
    try {
        // `wx`：两处同时第一次登录时只有一个写成，另一个读回对方的。
        await writeFile(path, `${created}\n`, {mode: 0o600, flag: "wx"});
        return created;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const raced = await read();
    if (raced !== null) return raced;
    // 文件在、内容不合格式（被手改坏）：覆盖。主机 id 换了只是下次登录算一次新注册。
    await writeFile(path, `${created}\n`, {mode: 0o600});
    return created;
}
