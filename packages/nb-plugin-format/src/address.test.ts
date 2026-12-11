/**
 * 来源地址的信任分级（address.ts，plugin-sources 输出 4）：字面回环与私网地址的判断逐种写法测，再测两档规则。
 */

import {describe, expect, it} from "bun:test";

import {addressProblem, isLocalAddress} from "./address";

describe("isLocalAddress", () => {
    it.each([
        "localhost", "LOCALHOST", "localhost.", "app.localhost", "[::1]", "::1", "127.0.0.1", "127.255.255.254", "0.0.0.0", "0.1.2.3",
        "10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.0.1", "192.168.255.255", "169.254.169.254", "100.64.0.1", "100.127.255.255",
        "::", "[::]", "fc00::1", "fd12:3456:789a::1", "fe80::1", "febf::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.1.2.3", "::ffff:c0a8:1",
        "::7f00:1", "64:ff9b::7f00:1", "64:ff9b:1:7f00:0:100::", "64:ff9b:1::808:808", "0:0:0:0:0:0:0:1", "fe80::1%eth0", "[fd00::1]",
    ])("%s 是回环或私网地址", (host) => {
        expect(isLocalAddress(host)).toBe(true);
    });

    it.each([
        "example.com", "github.com", "localhost.example.com", "notlocalhost", "8.8.8.8", "1.1.1.1", "11.0.0.1", "126.255.255.255", "128.0.0.1",
        "172.15.255.255", "172.32.0.1", "192.167.0.1", "192.169.0.1", "169.253.0.1", "100.63.255.255", "100.128.0.1",
        "2606:4700::1111", "[2001:db8::1]", "fbff::1", "fec0::1", "::ffff:8.8.8.8", "::ffff:808:808", "64:ff9b::808:808", "2001::1", "", "1.2.3", "300.1.1.1", "1.2.3.4.5",
    ])("%s 不是", (host) => {
        expect(isLocalAddress(host)).toBe(false);
    });

    it("经 URL 规范化之后的写法也认：十进制、十六进制、八进制与缩写的 IPv4，IPv6 的映射写法", () => {
        for (const text of ["http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://127.1/", "http://[::ffff:127.0.0.1]/", "http://[0:0:0:0:0:ffff:7f00:1]/"]) {
            expect({text, local: isLocalAddress(new URL(text).hostname)}).toEqual({text, local: true});
        }
        expect(isLocalAddress(new URL("http://0x08080808/").hostname)).toBe(false);
    });
});

describe("addressProblem", () => {
    const url = (text: string): URL => new URL(text);

    it("user：https 都发，http 只许回环与私网地址", () => {
        expect(addressProblem(url("https://example.com/a"), "user")).toBeNull();
        expect(addressProblem(url("https://192.168.1.5/a"), "user")).toBeNull();
        expect(addressProblem(url("http://127.0.0.1:8080/a"), "user")).toBeNull();
        expect(addressProblem(url("http://[::1]/a"), "user")).toBeNull();
        expect(addressProblem(url("http://nas.localhost/a"), "user")).toBeNull();
        expect(addressProblem(url("http://example.com/a"), "user")).not.toBeNull();
        expect(addressProblem(url("http://8.8.8.8/a"), "user")).not.toBeNull();
    });

    it("remote：只发 https，主机不能是字面的回环或私网地址", () => {
        expect(addressProblem(url("https://github.com/a"), "remote")).toBeNull();
        expect(addressProblem(url("http://github.com/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("http://127.0.0.1/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("https://127.0.0.1/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("https://[::1]/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("https://10.0.0.2/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("https://localhost/a"), "remote")).not.toBeNull();
        expect(addressProblem(url("https://169.254.169.254/latest/meta-data"), "remote")).not.toBeNull();
    });

    it("relaxRemote：来自应答的地址按用户的规则（测试里假服务在回环地址上）", () => {
        expect(addressProblem(url("http://127.0.0.1:9/a"), "remote", true)).toBeNull();
        expect(addressProblem(url("http://example.com/a"), "remote", true)).not.toBeNull();
    });

    it("不是 http(s) 的协议与带用户名口令的地址都不收", () => {
        expect(addressProblem(url("ftp://example.com/a"), "user")).not.toBeNull();
        expect(addressProblem(url("file:///etc/passwd"), "user")).not.toBeNull();
        expect(addressProblem(url("https://user:pass@example.com/a"), "user")).not.toBeNull();
        expect(addressProblem(url("https://user@example.com/a"), "remote")).not.toBeNull();
    });
});
