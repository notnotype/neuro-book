/**
 * 星海的三个着色程序，从定稿原型（w00070 t07 赛道四终稿）搬来：
 * - 星尘：一片斜贯的星河；进到题名那一幕，一部分粒子聚成书的星核，机制标签改变它的几何（重生逆旋、穿越斜切、系统六角、无限流双叶、双主角互绕）；
 * - 碎金环：绕着星球的粒子环，分球后、球前两趟画，遮挡关系是对的；
 * - 星球：程序化地貌的球体，五种地貌之间连续过渡；人物那一幕它放大成脚下的地平线。
 *
 * 颜色全是暖色系的插画用色（纸上的矿物颜料与夜里的金），不随主题配色变，只随明暗变。时间一律由调用方累加成相位传进来：在着色器里拿
 * 时间乘会变的速度，速度一变画面就跳。
 */

export const STAR_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aBase;  // wx, wy, depth, size
layout(location = 1) in vec4 aOrbit; // rad, ang0, band(0=field,1=band,2=core), seed

uniform vec2  uRes;
uniform vec2  uPan;
uniform float uZoom;
uniform float uPhaseSlow;
uniform float uPhaseOrbit;
uniform float uAct;
uniform float uHorizon;
uniform float uPlanetMix;
uniform float uThemeMix;
uniform float uDpr;
uniform float uMobile;
uniform vec2  uFocalCenter;
uniform vec4  uGeneA; // rebirth, transmigrate, system, infinite
uniform float uGeneBinary;
// 口吻染上的一层颜色：rgb 与浓度
uniform vec4  uTint;

out vec3  vColor;
out float vAlpha;

void main() {
  float band = aOrbit.z;
  float seed = aOrbit.w;
  float depth = aBase.z;

  vec2 wPos = aBase.xy;
  float drift = uPhaseSlow * (0.32 + depth * 0.68);
  wPos.x += sin(drift * 0.42 + seed * 6.2831) * 7.5 * depth;
  wPos.y += cos(drift * 0.33 + seed * 12.566) * 5.5 * depth;

  vec2 rel = wPos - uPan * (0.28 + depth * 0.72);
  vec2 span = vec2(2150.0, 1450.0);
  rel = mod(rel + span * 0.5, span) - span * 0.5;

  float zoomScale = mix(1.0, uZoom, 0.34 + depth * 0.56);
  vec2 pGalaxy = rel * zoomScale;
  pGalaxy.y -= uHorizon * 115.0 * depth;

  // 幕二缥缈聚核 + 多基因拓扑平滑变形
  float isCore = smoothstep(1.5, 2.0, band);
  float coreGather = clamp(uAct, 0.0, 1.0) * (1.0 - uPlanetMix * 0.45) * (1.0 - uHorizon * 0.85);
  float r0 = aOrbit.x;
  float ang = aOrbit.y + uPhaseOrbit * (0.62 + (1.0 - r0) * 1.12);

  float rBase = mix(18.0 + r0 * 140.0, 14.0 + r0 * 96.0, uMobile);
  float rCore = rBase * mix(1.0, 1.38, uPlanetMix);

  // 重生：逆向时间螺旋
  float angRebirth = -ang + r0 * 3.6;
  // 穿越：斜切双面裂隙
  float squashTrans = mix(0.64, 0.28, uGeneA.y);
  // 系统：六边形星仪量化
  float hexQuant = 1.0 + 0.11 * cos(6.0 * ang) * uGeneA.z;
  // 无限流：莫比乌斯双叶环
  float mobius = 1.0 + 0.24 * sin(2.0 * ang + uPhaseOrbit * 0.55) * uGeneA.w;

  float effAng = mix(ang, angRebirth, uGeneA.x);
  float effR = rCore * hexQuant * mobius;
  vec2 orbitPos = vec2(cos(effAng) * effR, sin(effAng) * effR * squashTrans);

  float tilt = -0.30 + uGeneA.y * 0.62 - uGeneA.w * 0.26;
  float ct = cos(tilt), st = sin(tilt);
  orbitPos = vec2(orbitPos.x * ct - orbitPos.y * st, orbitPos.x * st + orbitPos.y * ct);

  // 双女主 / 双男主：双生伴星互绕
  float pairSign = step(0.5, fract(seed * 17.3)) * 2.0 - 1.0;
  float binDist = mix(54.0, 36.0, uMobile);
  vec2 binaryOffset = vec2(cos(uPhaseOrbit * 0.72), sin(uPhaseOrbit * 0.72) * 0.52) * binDist * pairSign;
  orbitPos += binaryOffset * uGeneBinary * (1.0 - uPlanetMix * 0.78);

  vec2 screenPx = mix(uRes * 0.5 + pGalaxy, uFocalCenter + orbitPos, isCore * coreGather);

  vec2 ndc = (screenPx / uRes) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);

  float twinkle = 0.74 + 0.26 * sin(uPhaseSlow * 2.5 + seed * 43.0);
  float basePx = aBase.w * (0.86 + 0.34 * twinkle);
  // 亮色窄屏主动收细粒子防“胡椒粉感”
  float lightSizeScale = mix(1.18, 0.76, uMobile);
  float themeScale = mix(lightSizeScale, 1.06, uThemeMix);
  gl_PointSize = clamp(basePx * themeScale * uDpr, 1.15, 11.5 * uDpr);

  // 严格暖色系：亮色（鎏金 / 暖赭石 / 古铜墨），暗色（香槟金 / 云岫白 / 暮绯银）— 零霓虹青蓝
  vec3 lightA = vec3(0.68, 0.48, 0.20);
  vec3 lightB = vec3(0.54, 0.42, 0.30);
  vec3 lightC = vec3(0.42, 0.44, 0.52);

  vec3 darkA  = vec3(0.92, 0.78, 0.52);
  vec3 darkB  = vec3(0.95, 0.91, 0.84);
  vec3 darkC  = vec3(0.76, 0.68, 0.80);

  vec3 palA = mix(lightA, darkA, uThemeMix);
  vec3 palB = mix(lightB, darkB, uThemeMix);
  vec3 palC = mix(lightC, darkC, uThemeMix);

  vec3 col = mix(palA, palB, smoothstep(0.15, 0.85, fract(seed * 7.13)));
  col = mix(col, palC, smoothstep(0.68, 1.0, fract(seed * 19.7)));

  col = mix(col, uTint.rgb, uTint.a * (0.35 + 0.65 * fract(seed * 11.9)));

  // 双生伴星玫瑰金 vs 月华银分色
  if (uGeneBinary > 0.04 && isCore > 0.5) {
    vec3 twinA = mix(vec3(0.76, 0.36, 0.30), vec3(0.95, 0.68, 0.58), uThemeMix);
    vec3 twinB = mix(vec3(0.45, 0.48, 0.58), vec3(0.88, 0.90, 0.96), uThemeMix);
    col = mix(col, pairSign > 0.0 ? twinA : twinB, uGeneBinary * 0.78);
  }

  vColor = col;
  float bandAlpha = band < 0.5 ? 0.55 : (band < 1.5 ? 0.78 : 0.88);
  float mobileLightSoft = mix(1.0, mix(0.62, 0.90, uThemeMix), uMobile);
  float vis = mix(0.66, 0.88, uThemeMix) * mobileLightSoft;
  vAlpha = bandAlpha * vis * twinkle * (0.44 + 0.56 * depth);
}
`;

export const STAR_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
uniform float uThemeMix;
out vec4 outColor;
void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv);
  if (d > 0.5) discard;
  float core = exp(-d * d * 24.0);
  float halo = smoothstep(0.5, 0.05, d) * 0.40;
  float a = clamp((core + halo) * vAlpha, 0.0, 0.95);
  vec3 col = mix(vColor, vColor * (0.86 + core * 0.52), uThemeMix);
  // ACES 轻柔控光压峰值
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = mix(vColor, col, uThemeMix * 0.65);
  outColor = vec4(col * a, a);
}
`;

export const RING_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aRing; // radiusMult, angle0, yJitter, sizeSeed

uniform vec2  uRes;
uniform vec2  uPlanetCenter;
uniform float uPlanetR;
uniform float uTilt;
uniform float uPhaseOrbit;
uniform float uHorizon;
uniform float uPass;     // -1.0 back, +1.0 front
uniform float uAlpha;
uniform float uThemeMix;
uniform float uDpr;

out vec3  vCol;
out float vA;

void main() {
  float ang = aRing.y + uPhaseOrbit * (0.52 / max(0.6, aRing.x));
  float sinA = sin(ang);
  float cosA = cos(ang);

  // 双通深度切分：sinA < 0 在球后，sinA >= 0 在球前
  bool isFront = sinA >= 0.0;
  if ((uPass < 0.0 && isFront) || (uPass > 0.0 && !isFront) || uAlpha < 0.01) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    vA = 0.0;
    vCol = vec3(0.0);
    return;
  }

  float rMult = mix(aRing.x, 1.04 + (aRing.x - 1.28) * 0.24, uHorizon);
  float rx = uPlanetR * rMult;
  float ry = rx * mix(0.29, 0.985, uHorizon);

  vec2 local = vec2(cosA * rx, sinA * ry + aRing.z * uPlanetR * (1.0 - uHorizon * 0.8));
  float effTilt = uTilt * (1.0 - uHorizon * 0.72);
  float ct = cos(effTilt), st = sin(effTilt);
  vec2 rot = vec2(local.x * ct - local.y * st, local.x * st + local.y * ct);

  vec2 px = uPlanetCenter + rot;
  vec2 ndc = (px / uRes) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);

  float seed = fract(aRing.w * 13.7);
  float sz = (1.1 + fract(aRing.w * 7.3) * 2.3) * (1.0 - uHorizon * 0.35);
  gl_PointSize = clamp(sz * uDpr, 1.2, 6.5 * uDpr);

  vec3 goldLight = vec3(0.69, 0.49, 0.20);
  vec3 bronzeLight = vec3(0.58, 0.40, 0.24);
  vec3 goldDark = vec3(0.95, 0.80, 0.52);
  vec3 pearlDark = vec3(0.96, 0.91, 0.80);

  vec3 cL = mix(goldLight, bronzeLight, seed);
  vec3 cD = mix(goldDark, pearlDark, smoothstep(0.4, 0.95, seed));
  vCol = mix(cL, cD, uThemeMix);

  // 轨道卡西尼缝微暗层理
  float gap = 1.0 - 0.65 * exp(-pow((aRing.x - 1.62) * 18.0, 2.0));
  float depthFade = isFront ? 1.0 : 0.74;
  vA = uAlpha * gap * depthFade * mix(0.62, 0.86, uThemeMix) * (1.0 - uHorizon * 0.46);
}
`;

export const RING_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vCol;
in float vA;
out vec4 outColor;
void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv);
  if (d > 0.5 || vA <= 0.004) discard;
  float glow = exp(-d * d * 20.0) + smoothstep(0.5, 0.08, d) * 0.35;
  float a = clamp(glow * vA, 0.0, 0.95);
  outColor = vec4(vCol * a, a);
}
`;

export const PLANET_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const PLANET_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec2  uRes;
uniform vec2  uPlanetCenter;
uniform float uPlanetR;
uniform float uPhaseSpin;
uniform float uAlpha;
uniform float uHorizon;
uniform float uThemeMix;
uniform float uBiomePrev;
uniform float uBiomeNext;
uniform float uBiomeMix;
out vec4 outColor;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
        mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
        mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

float fbm3(vec3 p) {
  float v = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 4; i++) {
    v += amp * noise3(p);
    p = p * 2.08 + vec3(13.1, 7.4, 5.2);
    amp *= 0.49;
  }
  return v;
}

// 评估单套地貌颜色与暖色大气边光
void evalBiome(float idx, vec3 n, float elev, float detail, float cloud, float cloudShadow, float lightDot, out vec3 surf, out vec3 rimCol) {
  // 0: 云海浮陆（深靛墨海 + 青玉浅岸 + 古铜苍苔与鎏金高原 + 丝缕灵云 + 暖香槟金边光）
  float coast = smoothstep(0.475, 0.505, elev);
  float shallow = smoothstep(0.36, 0.485, elev);
  vec3 c0_ocean = mix(vec3(0.065, 0.095, 0.145), vec3(0.145, 0.195, 0.245), shallow);
  vec3 c0_low   = mix(vec3(0.32, 0.36, 0.29), vec3(0.56, 0.50, 0.36), smoothstep(0.49, 0.62, elev));
  vec3 c0_high  = mix(c0_low, vec3(0.79, 0.70, 0.52), smoothstep(0.62, 0.77, elev));
  vec3 c0_peak  = mix(c0_high, vec3(0.92, 0.88, 0.80), smoothstep(0.75, 0.86, elev + (detail - 0.5) * 0.14));
  vec3 s0 = mix(c0_ocean, c0_peak, coast);
  s0 *= (1.0 - cloudShadow * 0.20);
  s0 = mix(s0, vec3(0.96, 0.92, 0.85), smoothstep(0.54, 0.79, cloud) * 0.58);
  vec3 r0 = vec3(0.92, 0.77, 0.50);

  // 1: 潮汐雾海（深黛潮海 + 珍珠白礁 + 银金雾带）
  vec3 c1_ocean = mix(vec3(0.075, 0.10, 0.155), vec3(0.20, 0.23, 0.29), smoothstep(0.26, 0.57, elev));
  vec3 c1_land  = mix(vec3(0.52, 0.49, 0.43), vec3(0.84, 0.78, 0.68), smoothstep(0.57, 0.78, elev));
  vec3 s1 = mix(c1_ocean, c1_land, smoothstep(0.555, 0.59, elev));
  s1 *= (1.0 - cloudShadow * 0.16);
  s1 = mix(s1, vec3(0.93, 0.90, 0.84), smoothstep(0.52, 0.77, cloud) * 0.52);
  vec3 r1 = vec3(0.87, 0.80, 0.67);

  // 2: 永夜铁城（玄墨大陆 + 赤道暖琥珀灯火脉络）
  float landM2 = smoothstep(0.44, 0.48, elev);
  float eqBand = exp(-n.y * n.y * 5.0);
  float cityGrid = smoothstep(0.60, 0.80, detail) * landM2 * eqBand * (1.0 - smoothstep(0.05, 0.45, lightDot));
  vec3 s2 = mix(vec3(0.06, 0.07, 0.105), vec3(0.17, 0.16, 0.20), landM2);
  s2 += vec3(0.96, 0.68, 0.30) * cityGrid * 1.18;
  s2 = mix(s2, vec3(0.68, 0.60, 0.48), smoothstep(0.62, 0.82, cloud) * 0.26);
  vec3 r2 = vec3(0.90, 0.70, 0.42);

  // 3: 赤沙古墟（赤赭高原 + 古铜裂谷 + 暖砂霞云）
  vec3 s3 = mix(vec3(0.28, 0.17, 0.13), vec3(0.64, 0.39, 0.25), smoothstep(0.34, 0.52, elev));
  s3 = mix(s3, vec3(0.85, 0.63, 0.41), smoothstep(0.52, 0.78, elev));
  s3 *= (1.0 - cloudShadow * 0.16);
  s3 = mix(s3, vec3(0.94, 0.82, 0.66), smoothstep(0.58, 0.80, cloud) * 0.40);
  vec3 r3 = vec3(0.91, 0.64, 0.40);

  // 4: 霜玉裂谷（象牙冰原 + 暮绯暗裂谷 + 珍珠暖珀晕）
  float rift = 1.0 - smoothstep(0.0, 0.052, abs(elev - 0.51));
  vec3 s4 = mix(vec3(0.62, 0.57, 0.56), vec3(0.86, 0.82, 0.78), smoothstep(0.35, 0.72, elev));
  s4 = mix(s4, vec3(0.31, 0.21, 0.26), rift * 0.76);
  s4 *= (1.0 - cloudShadow * 0.14);
  s4 = mix(s4, vec3(0.96, 0.92, 0.88), smoothstep(0.56, 0.78, cloud) * 0.44);
  vec3 r4 = vec3(0.89, 0.76, 0.64);

  float w0 = 1.0 - clamp(abs(idx - 0.0), 0.0, 1.0);
  float w1 = 1.0 - clamp(abs(idx - 1.0), 0.0, 1.0);
  float w2 = 1.0 - clamp(abs(idx - 2.0), 0.0, 1.0);
  float w3 = 1.0 - clamp(abs(idx - 3.0), 0.0, 1.0);
  float w4 = 1.0 - clamp(abs(idx - 4.0), 0.0, 1.0);
  surf   = s0*w0 + s1*w1 + s2*w2 + s3*w3 + s4*w4;
  rimCol = r0*w0 + r1*w1 + r2*w2 + r3*w3 + r4*w4;
}

void main() {
  if (uAlpha <= 0.005) discard;
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec2 d = (px - uPlanetCenter) / uPlanetR;
  float r2 = dot(d, d);
  float dist = sqrt(r2);
  vec3 lightDir = normalize(mix(vec3(-0.62, 0.42, 0.66), vec3(0.0, 0.92, 0.38), uHorizon));

  // 球外物理定向暖金大气散射薄弧（暗面自然沉入深空，杜绝 360° 气球外发光圈！）
  if (r2 > 1.0) {
    float outerSpan = mix(0.145, 0.088, uHorizon);
    if (dist > 1.0 + outerSpan) discard;
    float t = 1.0 - clamp((dist - 1.0) / outerSpan, 0.0, 1.0);
    vec3 edgeDir = normalize(vec3(d.x, -d.y, 0.16));
    float sunSide = mix(smoothstep(-0.32, 0.62, dot(edgeDir, lightDir)), 1.0, uHorizon);
    float glow = pow(t, 3.2) * mix(0.42, 0.66, uHorizon) * (0.14 + 0.86 * sunSide) * mix(0.68, 1.0, uThemeMix);
    vec3 dummyS1, rim1, dummyS2, rim2;
    evalBiome(uBiomePrev, vec3(0.0, 1.0, 0.0), 0.5, 0.5, 0.5, 0.0, 0.5, dummyS1, rim1);
    evalBiome(uBiomeNext, vec3(0.0, 1.0, 0.0), 0.5, 0.5, 0.5, 0.0, 0.5, dummyS2, rim2);
    vec3 rim = mix(rim1, rim2, uBiomeMix);
    float a = glow * uAlpha;
    outColor = vec4(rim * a, a);
    return;
  }

  // 3D 球面法线
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 n = vec3(d.x, -d.y, z);

  // 绕 Y 轴缓慢自转
  float ca = cos(uPhaseSpin), sa = sin(uPhaseSpin);
  vec3 nr = vec3(n.x * ca + n.z * sa, n.y, -n.x * sa + n.z * ca);

  // 零额外采样的 GPU 硬件偏导数地形浮雕（dFdx/dFdy），山脊锐利而不多采样
  float freqScale = mix(2.55, 7.6, uHorizon);
  float warpS = noise3(nr * (freqScale * 0.9) + vec3(1.7, 3.2, 0.9)) - 0.5;
  float elev = fbm3((nr + vec3(warpS * 0.18, -warpS * 0.12, warpS * 0.15)) * freqScale + vec3(2.4, 1.3, 0.8));
  float detail = fbm3(nr * (freqScale * 2.7) + vec3(8.1, -3.2, 4.7));
  float landMask = smoothstep(0.47, 0.52, elev);
  float reliefScale = mix(16.0, 26.0, uHorizon) * landMask * z;
  vec3 bumpN = normalize(n + vec3(-dFdx(elev), dFdy(elev), 0.0) * reliefScale);

  vec3 cloudP = vec3(
    nr.x * cos(uPhaseSpin * 0.25) - nr.z * sin(uPhaseSpin * 0.25),
    nr.y * 1.72,
    nr.x * sin(uPhaseSpin * 0.25) + nr.z * cos(uPhaseSpin * 0.25)
  );
  float cloud = fbm3((cloudP + vec3(warpS * 0.22, -warpS * 0.10, 0.0)) * (freqScale * 1.42) + vec3(5.2, 9.1, -2.3));
  float cloudShadow = smoothstep(0.55, 0.78, cloud + (dFdx(cloud) * 2.8 - dFdy(cloud) * 1.8));

  // 锐利晨昏线 + 地形受光立体浮雕 + 微弱海面高光
  float ndlBase = dot(n, lightDir);
  float ndlBump = dot(bumpN, lightDir);
  float diffuse = smoothstep(-0.18, 0.84, ndlBump) * smoothstep(-0.26, 0.14, ndlBase);
  float shade = mix(mix(0.38, 0.085, uThemeMix), 1.08, diffuse);
  vec3 halfV = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float oceanSpec = pow(max(0.0, dot(n, halfV)), 26.0) * (1.0 - landMask) * smoothstep(0.0, 0.4, ndlBase) * (1.0 - smoothstep(0.55, 0.76, cloud)) * 0.16;

  vec3 surfPrev, rimPrev, surfNext, rimNext;
  evalBiome(uBiomePrev, nr, elev, detail, cloud, cloudShadow, ndlBase, surfPrev, rimPrev);
  evalBiome(uBiomeNext, nr, elev, detail, cloud, cloudShadow, ndlBase, surfNext, rimNext);

  vec3 surf = mix(surfPrev, surfNext, uBiomeMix);
  vec3 rimCol = mix(rimPrev, rimNext, uBiomeMix);

  surf = mix(mix(surf, vec3(0.95, 0.92, 0.86), 0.16), surf, uThemeMix);

  // 幕四底部自然融入深空暗部，顶部保留细腻大气透视薄雾与晨昏金边
  float horizonDarken = mix(1.0, mix(0.92, 0.46, uThemeMix) * (0.42 + 0.58 * pow(1.0 - clamp((1.0 - dist) * 5.0, 0.0, 1.0), 0.65)), uHorizon);
  vec3 col = (surf * shade + rimCol * oceanSpec) * horizonDarken;

  // 物理受光侧 Fresnel 大气薄弧（暗面克制）
  float fresnel = pow(1.0 - z, mix(3.1, 3.8, uHorizon));
  float rimSun = mix(0.10 + 0.90 * smoothstep(-0.28, 0.65, ndlBase), 1.0, uHorizon);
  float rimStrength = mix(0.62, 1.08, uHorizon) * rimSun;
  col += rimCol * fresnel * rimStrength;

  // 极柔和球缘抗锯齿
  float edgeAA = smoothstep(1.0, 0.992 - uHorizon * 0.004, dist);
  float a = uAlpha * edgeAA;
  outColor = vec4(col * a, a);
}
`;
