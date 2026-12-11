/** `__Host-` Cookie 的读写：一律 `HttpOnly; Secure; SameSite=Lax; Path=/`、不带 `Domain`，满足浏览器对这个前缀的要求。 */

export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
    const map = new Map<string, string>();
    if (header === null || header === undefined || header === "") return map;
    for (const part of header.split(";")) {
        const eq = part.indexOf("=");
        if (eq <= 0) continue;
        const name = part.slice(0, eq).trim();
        const value = part.slice(eq + 1).trim();
        if (name !== "" && !map.has(name)) map.set(name, value);
    }
    return map;
}

export function buildHostCookie(name: string, value: string, maxAgeSec: number): string {
    return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${String(Math.max(0, Math.floor(maxAgeSec)))}`;
}

export function clearHostCookie(name: string): string {
    return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
