import {BlockList} from "node:net";
import {describe, expect, it} from "bun:test";
import {Hono} from "hono";

import {createClientAddress} from "./client-address";

function setup() {
    const trusted = new BlockList();
    trusted.addSubnet("172.31.0.0", 16, "ipv4");
    let now = Date.parse("2026-12-12T12:00:00Z");
    const warnings: string[] = [];
    const clientAddress = createClientAddress(trusted, {warn: (event) => void warnings.push(event), now: () => now});
    const api = new Hono();
    api.get("/", (c) => c.json({address: clientAddress(c)}));
    const request = async (peer: string, headers: Record<string, string> = {}): Promise<string | null> => {
        const server = {requestIP: () => ({address: peer, family: "IPv4", port: 1})};
        const response = await api.request("/", {headers}, {server});
        return ((await response.json()) as {address: string | null}).address;
    };
    return {request, warnings, setNow: (ms: number) => void (now = ms), now: () => now};
}

describe("漏配可信代理的告警（site.operations 来源地址）", () => {
    it("不可信对端带着 X-Forwarded-For 时告警一次，同一分钟里再来不告警，过一分钟再告警", async () => {
        const {request, warnings, setNow, now} = setup();
        expect(await request("203.0.113.9", {"x-forwarded-for": "198.51.100.1"})).toBe("203.0.113.9");
        expect(warnings).toEqual(["client_address.untrusted_forwarded"]);
        await request("203.0.113.9", {"x-forwarded-for": "198.51.100.2"});
        expect(warnings).toHaveLength(1);
        setNow(now() + 60_000);
        await request("203.0.113.9", {"x-forwarded-for": "198.51.100.3"});
        expect(warnings).toHaveLength(2);
    });

    it("可信对端带头、不可信对端不带头，都不告警；可信对端取转发的那一跳", async () => {
        const {request, warnings} = setup();
        expect(await request("172.31.0.1", {"x-forwarded-for": "198.51.100.7"})).toBe("198.51.100.7");
        expect(await request("203.0.113.9")).toBe("203.0.113.9");
        expect(warnings).toEqual([]);
    });
});
