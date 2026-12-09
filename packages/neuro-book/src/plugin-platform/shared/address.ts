/**
 * 来源地址的信任分级（docs/specs/runtime/plugin-sources.md 输出 4）：用户亲手写的地址与来自应答的地址分开管。
 *
 * - `"user"`：命令行参数、插件页输入框与镜像表的 `to`。只发 https；http 只许回环与私网地址，供测试与内网镜像用。
 * - `"remote"`：来自应答、Atom 或市场索引的地址。只发 https，且主机不能是字面的回环或私网地址：别人的服务器不能借重定向或
 *   索引让本机去访问内网里的服务。
 *
 * 只判断写在地址里的字面主机，不解析域名（解析要联网，结果也会变）；指向内网的域名不在这里拦。放在 `shared/`：镜像表的校验
 * 在服务端、命令行与设置声明里都要用，不依赖 Node 的文件或网络接口。
 */

export type Trust = "user" | "remote";

/** 把 `a.b.c.d` 读成四个字节；不是规范的点分十进制时返回 null（`URL` 已把 `0x7f.1`、`2130706433` 这类写法规范成点分十进制）。 */
function parseIPv4(host: string): [number, number, number, number] | null {
    const parts = host.split(".");
    if (parts.length !== 4) return null;
    const bytes = parts.map((part) => (/^\d{1,3}$/u.test(part) ? Number(part) : Number.NaN));
    if (bytes.some((byte) => !(byte >= 0 && byte <= 255))) return null;
    return bytes as [number, number, number, number];
}

function isLocalIPv4([a, b]: readonly [number, number, number, number]): boolean {
    return a === 0 // 0.0.0.0/8：“本机”与未指定地址
        || a === 10
        || a === 127
        || (a === 100 && b >= 64 && b <= 127) // 100.64.0.0/10：运营商级 NAT，内网穿透与组网软件常用
        || (a === 169 && b === 254) // 链路本地，云厂商的元数据服务在 169.254.169.254
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168);
}

/** 展开成八组 16 位；写法不合格时返回 null。 */
function parseIPv6(host: string): number[] | null {
    let text = host;
    const zone = text.indexOf("%");
    if (zone >= 0) text = text.slice(0, zone);
    // 末尾的点分十进制（`::ffff:1.2.3.4`）折成两组。
    const tail = text.lastIndexOf(":");
    const dotted = tail >= 0 ? parseIPv4(text.slice(tail + 1)) : null;
    if (dotted !== null) text = `${text.slice(0, tail + 1)}${((dotted[0] << 8) | dotted[1]).toString(16)}:${((dotted[2] << 8) | dotted[3]).toString(16)}`;
    const halves = text.split("::");
    if (halves.length > 2) return null;
    const read = (part: string): number[] | null => {
        if (part === "") return [];
        const groups = part.split(":").map((group) => (/^[0-9a-f]{1,4}$/iu.test(group) ? Number.parseInt(group, 16) : Number.NaN));
        return groups.some(Number.isNaN) ? null : groups;
    };
    const head = read(halves[0]!);
    if (head === null) return null;
    if (halves.length === 1) return head.length === 8 ? head : null;
    const rest = read(halves[1]!);
    if (rest === null || head.length + rest.length > 7) return null;
    return [...head, ...Array.from({length: 8 - head.length - rest.length}, () => 0), ...rest];
}

function isLocalIPv6(groups: readonly number[]): boolean {
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [number, number, number, number, number, number, number, number];
    const embedded = (): boolean => isLocalIPv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]);
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
        if (g5 === 0 && g6 === 0 && g7 <= 1) return true; // ::（未指定）与 ::1（回环）
        if (g5 === 0xffff || g5 === 0) return embedded(); // IPv4 映射 ::ffff:a.b.c.d 与已弃用的 IPv4 兼容 ::a.b.c.d
    }
    if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return embedded(); // NAT64 前缀里嵌着的 IPv4
    // 64:ff9b:1::/48 是本地用途的转换前缀（RFC 8215），IPv4 嵌在哪几位随所用前缀的长度变，从地址本身看不出：整段不收。
    if (g0 === 0x64 && g1 === 0xff9b && g2 === 1) return true;
    return (g0 & 0xfe00) === 0xfc00 // fc00::/7 唯一本地地址
        || (g0 & 0xffc0) === 0xfe80; // fe80::/10 链路本地
}

/**
 * 主机是不是字面的回环或私网地址：`localhost` 与 `*.localhost`、IPv4 的回环、私网、链路本地、运营商级 NAT 与 `0.0.0.0/8`，
 * IPv6 的 `::`、`::1`、唯一本地、链路本地、本地用途的转换前缀 `64:ff9b:1::/48`，以及嵌着上述 IPv4 的映射、兼容与 NAT64 写法。参数取 `URL#hostname` 的形式，
 * 带方括号的 IPv6 与末尾的点也认。域名（不是 `localhost`）一律不算。
 */
export function isLocalAddress(host: string): boolean {
    let name = host.trim().toLowerCase();
    if (name.startsWith("[") && name.endsWith("]")) name = name.slice(1, -1);
    if (name.endsWith(".")) name = name.slice(0, -1);
    if (name === "localhost" || name.endsWith(".localhost")) return true;
    const v4 = parseIPv4(name);
    if (v4 !== null) return isLocalIPv4(v4);
    if (name.includes(":")) {
        const v6 = parseIPv6(name);
        return v6 !== null && isLocalIPv6(v6);
    }
    return false;
}

/**
 * 这个地址按 `trust` 能不能发：合格交回 null，不合格交回原因。`relaxRemote` 只给测试：来自应答的地址也按用户的规则（测试里的
 * 假服务在回环地址上、走 http）。地址里带用户名口令的一律不收：口令会随请求发给第三方，也会写进日志。
 */
export function addressProblem(url: URL, trust: Trust, relaxRemote = false): string | null {
    if (url.username !== "" || url.password !== "") return "地址里不能带用户名或口令";
    if (url.protocol !== "https:" && url.protocol !== "http:") return `只支持 https 地址：${url.protocol}`;
    const rules = trust === "remote" && !relaxRemote ? "remote" : "user";
    if (rules === "remote") {
        if (url.protocol !== "https:") return "来自应答的地址只能是 https";
        if (isLocalAddress(url.hostname)) return "来自应答的地址不能指向本机或内网地址";
        return null;
    }
    if (url.protocol === "http:" && !isLocalAddress(url.hostname)) return "http 地址只能指向本机或内网地址，请用 https";
    return null;
}

/** 去掉文字里地址的凭据（`https://user:token@host/` 的 `user:token@`）：说明文字会进界面、日志与诊断，不能带着令牌。 */
export function redactCredentials(text: string): string {
    return text.replace(/(\/\/)[^/@\s]*@/gu, "$1***@");
}
