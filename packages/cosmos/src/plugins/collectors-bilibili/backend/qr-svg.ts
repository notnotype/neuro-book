/**
 * 零外部依赖的离线 QR Code SVG 生成器（ISO/IEC 18004，Byte 模式，纠错级别 L，支持 Version 1–10，最大 271 字节）。
 *
 * 用于 B 站页内二维码扫码登录：服务端直接把 `passport.bilibili.com` 返回的登录链接编成标准 SVG 路径，
 * 前端无需请求第三方二维码接口，本机与服务器完全同构。
 */

interface VersionSpec {
    readonly version: number;
    readonly totalCodewords: number;
    readonly eccPerBlock: number;
    readonly numBlocks: number;
    readonly alignmentCenters: readonly number[];
}

// ISO/IEC 18004 表 9（ECC Level L，Version 1–10）
const VERSION_SPECS: readonly VersionSpec[] = [
    {version: 1, totalCodewords: 26, eccPerBlock: 7, numBlocks: 1, alignmentCenters: []},
    {version: 2, totalCodewords: 44, eccPerBlock: 10, numBlocks: 1, alignmentCenters: [6, 18]},
    {version: 3, totalCodewords: 70, eccPerBlock: 15, numBlocks: 1, alignmentCenters: [6, 22]},
    {version: 4, totalCodewords: 100, eccPerBlock: 20, numBlocks: 1, alignmentCenters: [6, 26]},
    {version: 5, totalCodewords: 134, eccPerBlock: 26, numBlocks: 1, alignmentCenters: [6, 30]},
    {version: 6, totalCodewords: 172, eccPerBlock: 18, numBlocks: 2, alignmentCenters: [6, 34]},
    {version: 7, totalCodewords: 196, eccPerBlock: 20, numBlocks: 2, alignmentCenters: [6, 22, 38]},
    {version: 8, totalCodewords: 242, eccPerBlock: 24, numBlocks: 2, alignmentCenters: [6, 24, 42]},
    {version: 9, totalCodewords: 292, eccPerBlock: 30, numBlocks: 2, alignmentCenters: [6, 26, 46]},
    {version: 10, totalCodewords: 346, eccPerBlock: 18, numBlocks: 4, alignmentCenters: [6, 28, 50]},
];

// GF(256) 指数/对数表（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11d）
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
    let value = 1;
    for (let i = 0; i < 255; i += 1) {
        GF_EXP[i] = value;
        GF_LOG[value] = i;
        value <<= 1;
        if (value & 0x100) value ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) {
        GF_EXP[i] = GF_EXP[i - 255]!;
    }
}

function gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i += 1) {
        const next = new Uint8Array(poly.length + 1);
        const factor = GF_EXP[i]!;
        for (let j = 0; j < poly.length; j += 1) {
            next[j] = next[j]! ^ poly[j]!;
            next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
        }
        poly = next;
    }
    return poly;
}

function rsRemainder(data: Uint8Array, eccCount: number): Uint8Array {
    const gen = rsGeneratorPoly(eccCount);
    const result = new Uint8Array(eccCount);
    for (let i = 0; i < data.length; i += 1) {
        const factor = data[i]! ^ result[0]!;
        result.copyWithin(0, 1);
        result[eccCount - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < eccCount; j += 1) {
                result[j] = result[j]! ^ gfMul(gen[j + 1]!, factor);
            }
        }
    }
    return result;
}

function chooseVersion(byteLength: number): VersionSpec {
    for (const spec of VERSION_SPECS) {
        const dataCapacity = spec.totalCodewords - spec.eccPerBlock * spec.numBlocks;
        // 4 位模式指示 + 字符计数位（v1-9 为 8 位，v10 为 16 位）
        const countBits = spec.version <= 9 ? 8 : 16;
        const neededBits = 4 + countBits + byteLength * 8;
        if (neededBits <= dataCapacity * 8) return spec;
    }
    throw new Error(`QR payload too long (${String(byteLength)} bytes; max 271).`);
}

function encodeCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
    const dataCapacity = spec.totalCodewords - spec.eccPerBlock * spec.numBlocks;
    const bits: number[] = [];
    const pushBits = (value: number, width: number): void => {
        for (let i = width - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
    };

    // Byte 模式 (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
    for (const byte of bytes) pushBits(byte, 8);

    // 终止符（最多 4 个 0）+ 补齐到字节边界
    const capacityBits = dataCapacity * 8;
    const terminator = Math.min(4, capacityBits - bits.length);
    for (let i = 0; i < terminator; i += 1) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = new Uint8Array(dataCapacity);
    let offset = 0;
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit += 1) byte = (byte << 1) | bits[i + bit]!;
        data[offset++] = byte;
    }
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (offset < dataCapacity) {
        data[offset++] = padBytes[padIdx % 2]!;
        padIdx += 1;
    }

    // 分块计算 Reed-Solomon 纠错码并按列交织
    const numBlocks = spec.numBlocks;
    const shortBlockLen = Math.floor(dataCapacity / numBlocks);
    const numLongBlocks = dataCapacity % numBlocks;
    const numShortBlocks = numBlocks - numLongBlocks;
    const dataBlocks: Uint8Array[] = [];
    const eccBlocks: Uint8Array[] = [];
    let pos = 0;
    for (let b = 0; b < numBlocks; b += 1) {
        const len = b < numShortBlocks ? shortBlockLen : shortBlockLen + 1;
        const block = data.slice(pos, pos + len);
        pos += len;
        dataBlocks.push(block);
        eccBlocks.push(rsRemainder(block, spec.eccPerBlock));
    }

    const out = new Uint8Array(spec.totalCodewords);
    let outIdx = 0;
    const maxDataLen = shortBlockLen + (numLongBlocks > 0 ? 1 : 0);
    for (let i = 0; i < maxDataLen; i += 1) {
        for (const block of dataBlocks) {
            if (i < block.length) out[outIdx++] = block[i]!;
        }
    }
    for (let i = 0; i < spec.eccPerBlock; i += 1) {
        for (const ecc of eccBlocks) {
            out[outIdx++] = ecc[i]!;
        }
    }
    return out;
}

function formatBits(mask: number): number {
    // ECC Level L = 01
    const data = (0b01 << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
    let rem = version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    return (version << 12) | rem;
}

function maskCondition(mask: number, row: number, col: number): boolean {
    switch (mask) {
        case 0: return (row + col) % 2 === 0;
        case 1: return row % 2 === 0;
        case 2: return col % 3 === 0;
        case 3: return (row + col) % 3 === 0;
        case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
        case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
        case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
        case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
        default: return false;
    }
}

function penaltyScore(grid: Uint8Array, size: number): number {
    let score = 0;
    // 同色连续 5+ 行/列
    for (let r = 0; r < size; r += 1) {
        let runColor = -1;
        let runLen = 0;
        for (let c = 0; c < size; c += 1) {
            const v = grid[r * size + c]!;
            if (v === runColor) {
                runLen += 1;
                if (runLen === 5) score += 3;
                else if (runLen > 5) score += 1;
            } else {
                runColor = v;
                runLen = 1;
            }
        }
    }
    for (let c = 0; c < size; c += 1) {
        let runColor = -1;
        let runLen = 0;
        for (let r = 0; r < size; r += 1) {
            const v = grid[r * size + c]!;
            if (v === runColor) {
                runLen += 1;
                if (runLen === 5) score += 3;
                else if (runLen > 5) score += 1;
            } else {
                runColor = v;
                runLen = 1;
            }
        }
    }
    // 2x2 同色块
    for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
            const v = grid[r * size + c]!;
            if (v === grid[r * size + c + 1] && v === grid[(r + 1) * size + c] && v === grid[(r + 1) * size + c + 1]) {
                score += 3;
            }
        }
    }
    // 深浅模块比例平衡
    let dark = 0;
    for (let i = 0; i < grid.length; i += 1) dark += grid[i]!;
    const ratioDiff = Math.abs((dark * 100) / grid.length - 50);
    score += Math.floor(ratioDiff / 5) * 10;
    return score;
}

export interface QrMatrix {
    readonly size: number;
    readonly modules: Uint8Array;
}

/** 生成标准 QR 矩阵（1 表示深色模块，0 表示浅色模块）。 */
export function encodeQrMatrix(text: string): QrMatrix {
    const bytes = new TextEncoder().encode(text);
    const spec = chooseVersion(bytes.length);
    const codewords = encodeCodewords(bytes, spec);
    const size = spec.version * 4 + 17;

    const modules = new Uint8Array(size * size);
    const isFunc = new Uint8Array(size * size);
    const setFunc = (row: number, col: number, dark: boolean): void => {
        if (row < 0 || row >= size || col < 0 || col >= size) return;
        const idx = row * size + col;
        modules[idx] = dark ? 1 : 0;
        isFunc[idx] = 1;
    };

    // 1. 定位图案（左上、右上、左下）及 1 格白边
    const drawFinder = (top: number, left: number): void => {
        for (let dy = -1; dy <= 7; dy += 1) {
            for (let dx = -1; dx <= 7; dx += 1) {
                const dark = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6
                    && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
                setFunc(top + dy, left + dx, dark);
            }
        }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // 2. 定时图案
    for (let i = 8; i < size - 8; i += 1) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
    }

    // 3. 校正图案
    const centers = spec.alignmentCenters;
    for (let i = 0; i < centers.length; i += 1) {
        for (let j = 0; j < centers.length; j += 1) {
            if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) {
                continue;
            }
            const cy = centers[i]!;
            const cx = centers[j]!;
            for (let dy = -2; dy <= 2; dy += 1) {
                for (let dx = -2; dx <= 2; dx += 1) {
                    const dist = Math.max(Math.abs(dx), Math.abs(dy));
                    setFunc(cy + dy, cx + dx, dist !== 1);
                }
            }
        }
    }

    // 4. 保留格式信息区与暗模块
    for (let i = 0; i <= 8; i += 1) {
        if (i !== 6) {
            setFunc(8, i, false);
            setFunc(i, 8, false);
        }
    }
    for (let i = 0; i < 8; i += 1) {
        setFunc(8, size - 1 - i, false);
        if (i < 7) setFunc(size - 1 - i, 8, false);
    }
    setFunc(size - 8, 8, true);

    // 5. Version >= 7 的版本信息区
    if (spec.version >= 7) {
        const vBits = versionBits(spec.version);
        for (let i = 0; i < 18; i += 1) {
            const dark = ((vBits >>> i) & 1) === 1;
            const a = size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            setFunc(a, b, dark);
            setFunc(b, a, dark);
        }
    }

    // 6. 按蛇形轨迹填充数据码字
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        const upward = ((right + 1) & 2) === 0;
        for (let vert = 0; vert < size; vert += 1) {
            const row = upward ? size - 1 - vert : vert;
            for (let dx = 0; dx < 2; dx += 1) {
                const col = right - dx;
                const idx = row * size + col;
                if (isFunc[idx] === 1) continue;
                let dark = false;
                if (bitIdx < totalBits) {
                    dark = ((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) === 1;
                }
                modules[idx] = dark ? 1 : 0;
                bitIdx += 1;
            }
        }
    }

    // 7. 试跑 8 种掩码，挑惩罚最低的方案
    const writeFormat = (grid: Uint8Array, mask: number): void => {
        const bits = formatBits(mask);
        for (let i = 0; i <= 5; i += 1) grid[i * size + 8] = (bits >>> i) & 1;
        grid[7 * size + 8] = (bits >>> 6) & 1;
        grid[8 * size + 8] = (bits >>> 7) & 1;
        grid[8 * size + 7] = (bits >>> 8) & 1;
        for (let i = 9; i < 15; i += 1) grid[8 * size + (14 - i)] = (bits >>> i) & 1;
        for (let i = 0; i < 8; i += 1) grid[8 * size + (size - 1 - i)] = (bits >>> i) & 1;
        for (let i = 8; i < 15; i += 1) grid[(size - 15 + i) * size + 8] = (bits >>> i) & 1;
        grid[(size - 8) * size + 8] = 1;
    };

    let bestMask = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    let bestGrid = new Uint8Array(size * size);
    for (let mask = 0; mask < 8; mask += 1) {
        const candidate = new Uint8Array(modules);
        for (let r = 0; r < size; r += 1) {
            for (let c = 0; c < size; c += 1) {
                const idx = r * size + c;
                if (isFunc[idx] === 0 && maskCondition(mask, r, c)) {
                    candidate[idx] = candidate[idx]! ^ 1;
                }
            }
        }
        writeFormat(candidate, mask);
        const score = penaltyScore(candidate, size);
        if (score < bestScore) {
            bestScore = score;
            bestMask = mask;
            bestGrid = candidate;
        }
    }
    void bestMask;
    return {size, modules: bestGrid};
}

/** 将内容编成带 4 格静区的安全内联 SVG 字符串（可直接用于 `<img>` data URI 或受控渲染）。 */
export function renderQrSvg(text: string, quietZone = 4): string {
    const {size, modules} = encodeQrMatrix(text);
    const total = size + quietZone * 2;
    const parts: string[] = [];
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
            if (modules[r * size + c] === 1) {
                parts.push(`M${String(c + quietZone)},${String(r + quietZone)}h1v1h-1z`);
            }
        }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(total)} ${String(total)}" shape-rendering="crispEdges" role="img" aria-label="Bilibili QR Code"><rect width="${String(total)}" height="${String(total)}" fill="#ffffff"/><path fill="#111111" d="${parts.join("")}"/></svg>`;
}
