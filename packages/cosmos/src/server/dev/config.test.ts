import {describe, expect, test} from "bun:test";

import {CosmosDevConfigError, readCosmosDevConfig} from "./config";

describe("cosmos 开发模式配置", () => {
    test("端口必须是 1..65535，0 被拒绝（页面与后端端口要在启动前写进来源与代理目标）", () => {
        for (const name of ["COSMOS_DEV_PORT", "COSMOS_DEV_RPC_PORT", "COSMOS_DEV_BACKEND_PORT"]) {
            expect(() => readCosmosDevConfig({[name]: "0"}, "/pkg")).toThrow(CosmosDevConfigError);
            expect(() => readCosmosDevConfig({[name]: "65536"}, "/pkg")).toThrow(CosmosDevConfigError);
        }
        expect(readCosmosDevConfig({COSMOS_DEV_PORT: "5000"}, "/pkg").pagePort).toBe(5000);
    });
});
