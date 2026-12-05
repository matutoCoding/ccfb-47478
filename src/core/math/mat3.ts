// 2D 仿射矩阵(列主序 3x3),用于折叠等距变换。
// 矩阵数组索引:
//   [ m0 m3 m6 ]     [x']   [m0*x + m3*y + m6]
//   [ m1 m4 m7 ]  *  [y'] = [m1*x + m4*y + m7]
//   [ m2 m5 m8 ]     [1 ]   [       ...       ]
// 折叠只用等距变换(平移/旋转/反射),行列式绝对值恒为 1,保证纸不变形。

import type { Pt } from '../../types';

export type Mat3 = number[]; // 长度 9

export const identity = (): Mat3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function translate(tx: number, ty: number): Mat3 {
  return [1, 0, 0, 0, 1, 0, tx, ty, 1];
}

export function rotate(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/** 关于过原点、与 x 轴夹角为 beta 的直线的镜像 */
export function reflect(beta: number): Mat3 {
  const c = Math.cos(2 * beta);
  const s = Math.sin(2 * beta);
  return [c, s, 0, s, -c, 0, 0, 0, 1];
}

/** 矩阵乘法 a * b(先应用 b 再应用 a) */
export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out = new Array(9).fill(0);
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      out[col * 3 + row] =
        a[0 * 3 + row] * b[col * 3 + 0] +
        a[1 * 3 + row] * b[col * 3 + 1] +
        a[2 * 3 + row] * b[col * 3 + 2];
    }
  }
  return out;
}

export function apply(m: Mat3, p: Pt): Pt {
  return {
    x: m[0] * p.x + m[3] * p.y + m[6],
    y: m[1] * p.x + m[4] * p.y + m[7],
  };
}

/** 逆矩阵。折叠矩阵为等距矩阵,这里给出通用仿射逆以求稳。 */
export function invert(m: Mat3): Mat3 {
  const a = m[0],
    b = m[1],
    c = m[3],
    d = m[4],
    tx = m[6],
    ty = m[7];
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) throw new Error('矩阵不可逆(退化变换)');
  const inv = 1 / det;
  return [
    d * inv,
    -b * inv,
    0,
    -c * inv,
    a * inv,
    0,
    (c * ty - d * tx) * inv,
    (b * tx - a * ty) * inv,
    1,
  ];
}

/** 行列式:负值表示含一次反射(左右手系翻转) */
export function determinant(m: Mat3): number {
  return m[0] * m[4] - m[1] * m[3];
}

/** 构造:先平移到原点,做 linear(2x2),再平移回去 */
export function aroundOrigin(linear: Mat3): Mat3 {
  // linear 本身就是以原点为不动点的变换
  return linear;
}

export const EPS = 1e-9;
