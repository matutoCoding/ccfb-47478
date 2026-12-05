import { getState, openArtwork, navigate } from '../state/store';
import { analyzeArtwork } from '../core/analysis';

const LESSONS = [
  {
    title: '第一步:选纸与定尺寸',
    body: '红宣纤维长、韧性好,透光时呈温润的暗红色,是传统剪纸的标准用纸;蜡光纸表面有光泽、颜色鲜亮,价格低,适合学员反复练习。尺寸建议从 200×200mm 起步,三折、米字折务必使用正方形纸,否则扇形层对不齐。',
  },
  {
    title: '第二步:理解折叠层数',
    body: '对折把纸分成 2 层;三折以中心角 60° 把纸分成 6 个扇形层;米字折在横竖两折后再折两条对角线,得到 8 个 45° 扇形层。在折叠后的纸层上剪一刀,展开后会在每一层的对应位置各出现一个完全相同的图案——本系统用等距反射矩阵保证这种对应关系严格成立。',
  },
  {
    title: '第三步:剪线与刻孔',
    body: '折线剪适合轮廓,弧线剪适合花瓣与云纹,刻孔用于做眼睛、花蕊等独立圆孔。下剪尽量让刀线连通到纸边或形成闭合环;停在纸层内部的悬空端点最容易被学员顺手撕大。闭合环内部的纸是被刻除的废料,展开后自然脱落,不算缺陷。',
  },
  {
    title: '第四步:识别碎片(断开)',
    body: '真正会出问题的是"孤岛":两条同心闭合刀路之间夹着的留存纸,它和主体没有任何连接,一展开就掉。系统用 4-邻域连通域分析抓出所有不接触纸张外边界的纸块,再结合闭合环嵌套关系区分"正常镂空"与"意外孤岛",保证不漏报也不误报。',
  },
  {
    title: '第五步:识别细颈(连接太细)',
    body: '两块纸只靠一条很窄的"桥"相连时,纸张张力和装裱拉扯都会让它断裂。系统对纸张做精确欧氏距离变换,逐级腐蚀直到连通域一分为二,断裂阈值乘 2 就是最窄连接宽度。默认安全值为 2mm,团花等需要承重的部位建议留 3mm 以上。',
  },
  {
    title: '第六步:逆光检验与打印',
    body: '把成品贴在窗上,镂空处透入暖光、纸面留下纤维纹理,可以直观检查花纹疏密和刀口是否干净。系统用 WebGL2 片元着色器模拟这一效果。满意后导出 SVG 剪线稿打印,折痕以灰色虚线标注,照着描到红宣上即可下剪。',
  },
];

export function renderTeachPage(root: HTMLElement) {
  const arts = getState().artworks;
  const flawed = arts.filter((a) => a.flaw);

  root.innerHTML = `
    <div class="card">
      <h2>剪纸入门六讲</h2>
      ${LESSONS.map(
        (l, i) => `
        <div class="teach-step">
          <div class="num">${i + 1}</div>
          <div>
            <strong>${l.title}</strong>
            <p style="margin:6px 0 0;line-height:1.7;font-size:14px;color:#4d423c">${l.body}</p>
          </div>
        </div>`
      ).join('')}
    </div>

    <div class="card">
      <h2>缺陷对照样稿(系统自动检出)</h2>
      <div class="grid2">
        ${flawed
          .map((a) => {
            const res = analyzeArtwork(a, { cellMm: 0.5, minBridgeMm: 6 });
            return `
            <div style="border:1px solid var(--line);border-radius:12px;padding:14px;background:#fff">
              <strong>${a.name}</strong>
              <div style="margin:10px 0">
                ${res.issues
                  .filter((i) => i.severity !== 'info')
                  .map((i) => `<div style="margin-bottom:6px"><span class="badge ${i.severity}">${
                    i.kind === 'fragment' ? '碎片' : '细颈'
                  }</span> <span style="font-size:13px">${i.message.slice(0, 48)}…</span></div>`)
                  .join('')}
              </div>
              <button class="btn ghost" data-open="${a.id}">打开样稿观察 →</button>
            </div>`;
          })
          .join('')}
      </div>
      <p class="hint" style="margin-top:14px">
        建议流程:先打开缺陷样稿看检查报告 → 「复制改版」→ 加宽连接桥或连通内外环,
        直到报告变为「检查通过」,再回到作品库对比两版缩略图。
      </p>
    </div>`;

  root.querySelectorAll<HTMLElement>('[data-open]').forEach((btn) =>
    btn.addEventListener('click', () => {
      openArtwork(btn.dataset.open!);
      navigate('preview');
    })
  );
}
