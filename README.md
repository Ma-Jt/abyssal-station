# 深渊九号 · Abyssal Station IX

**[下载单文件，离线体验 ↓](https://github.com/Ma-Jt/abyssal-station/releases/latest/download/Abyssal-Station-IX.html)**　·　[在线观看](https://ma-jt.github.io/abyssal-station/)　·　[查看 Releases](https://github.com/Ma-Jt/abyssal-station/releases/latest)

**Abyssal-Station-IX.html**（1.95 MiB）　双击文件，在支持 WebGL 2 的浏览器中即可断网交互观赏。支持鼠标拖拽旋转、滚轮缩放、界面方向按键操控与多编队任务调度。

[![深渊九号未来深海基地与海底施工平台全景](showcase/cover.jpg)](https://ma-jt.github.io/abyssal-station/)

## 潜入 -3,840 米深渊，一座立于完整海底岩台的未来施工基地

整座深海基地与海底施工平台构筑在一块完整的层状玄武岩海底岩台底座之上，底部以精密倒角钛合金底座框收边。水下无自然阳光，照明完全依靠冷白探照灯光束、机械臂作业灯与暖橙色压力舱室内部灯光，上方渐暗为深蓝至漆黑的水柱，远处漂浮着零星克制的深海生物荧光。

中央高台为核心指挥主舱，全景观测穹顶内可清晰看见旋转的全息海底地形战术台、弧形控制台阵列与操作席，外接西侧居住舱（`HAB-01`）、东北生科实验舱（`LAB-02`）以及顶部双扫描探照灯通讯尖塔；东侧重型施工平台横跨海底基坑，配备 80 吨轨道式龙门吊（`CRANE-01 // 80T`）、深孔钻井井架与双 2-Link IK 液压焊接机械臂（实时喷射水下等离子焊接电弧与火花）；西南深水切槽船坞（`DOCK-C`）停泊着可离港巡航的 `TRITON-09` 深潜器；西北高台矗立着双地热冷凝反应塔（`GEO-01 / 02`）与热液黑烟囱群落；东南饱和潜水区则集成减压气闸、升降潜水钟、`ROV` 停机坪与海底管汇（`MNF-E`）。

| 核心指挥主舱与全景观测穹顶内景 | 东侧重型施工平台、龙门吊与水下焊接机械臂 |
| :---: | :---: |
| [![核心指挥主舱与全景观测穹顶内景](showcase/detail.jpg)](showcase/detail.jpg) | [![东侧重型施工平台、龙门吊与水下焊接机械臂](showcase/scene.jpg)](showcase/scene.jpg) |
| **西南潜艇船坞与 TRITON-09 深潜器离港** | **完整海底岩台底座、全息交互界面与夜景光色层次** |
| [![西南潜艇船坞与 TRITON-09 深潜器离港](showcase/rear.jpg)](showcase/rear.jpg) | [![完整海底岩台底座、全息交互界面与夜景光色层次](showcase/cover.jpg)](showcase/cover.jpg) |

## 操作与交互

| 动作 | 操作方式 |
| --- | --- |
| 环绕旋转 / 平移 / 缩放 | 鼠标左键拖动 / 右键拖动 / 滚轮缩放（支持触控手势） |
| 界面方向与缩放按键 | 点击或长按右下角 `▲ ▼ ◀ ▶`、`+ / -`、`◎` 复位，或键盘 `WASD` / 方向键 / `R` |
| 派出潜艇 · 潜艇跟随 | 点击底部「派出潜艇」解锁船坞液压锁扣并启航巡航，可开启右上角「潜艇跟随」第三视角追踪 |
| 派出潜水员 · 派出 ROV | 开启东南减压气闸并下放潜水钟，派出 3 名饱和潜水员执行管汇焊接、基坑激光扫测与船坞巡检，同时起飞 `MANTA-A/B` 巡检无人机 |
| 重型施工 · 声呐 · 照明 | 切换 80 吨龙门吊吊装/钻机加速/双臂焊接高功率作业，发射 360° 主动声呐扫描波，或在 4 档深海照明模式与 8 组预设机位间自由切换 |

## 工程与版本

[离线单文件网页](深渊九号_ABYSSAL_STATION_IX.html)内嵌 Three.js r160、程序化 PBR 工业舱体与玄武岩贴图、自定义深海体积光束与焦散着色器、4× MSAA HDR 选择性辉光与 ACES Filmic 水下调色管线、Web Audio 离线合成深海声景；仓库同时保留模块化源码 [index.html](index.html)、[styles.css](styles.css)、[src/](src/)、[vendor/](vendor/)、[build_standalone.py](build_standalone.py) 与本地启动脚本 [启动.command](启动.command)。

在项目根目录执行 `python3 build_standalone.py` 可重新构建 `深渊九号_ABYSSAL_STATION_IX.html` 与 GitHub Pages 发布的 `docs/index.html`。可比较同系列 3D 场景[《雨夜便利店街角》](https://github.com/Ma-Jt/rainy-konbini-diorama)、[《洄湾 · 赛博夜城》](https://github.com/Ma-Jt/lumenbay-cyberpunk)、[《Nivalis · 冰谷观测站》](https://github.com/Ma-Jt/nivalis-ice-canyon)与[《瓶中沧海》](https://github.com/Ma-Jt/ocean-in-a-bottle)。

制作模型　`Gemini 4 Neon`
