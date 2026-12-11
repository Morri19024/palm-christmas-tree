# 🎄 送给小张的圣诞礼物

用摄像头识别「张开手掌 / 握拳」，驱动粒子在「满天星」和「圣诞树」之间变换。

- 张开手掌（Open Palm）→ 粒子散开成满天星
- 握拳（Closed Fist）→ 粒子聚合成一棵带灯带和树顶星星的圣诞树
- 圣诞树成形后会浮现祝福留言，双击屏幕会炸出爱心
- 散开时星星会周期性组成「小张 ❤」，比 🤟 手势会下爱心雨
- 页面显示圣诞倒计时，右下角可一键保存画面
- 支持背景音乐、飘雪和流星

## 技术栈

- Three.js：粒子渲染与动画
- MediaPipe Tasks Vision（GestureRecognizer）：手势识别
- 原生 HTML / CSS / JS，无需构建步骤

## 运行方式

摄像头需要通过 `localhost` 或 `https` 访问，直接用 `file://` 打开可能拿不到摄像头权限。

### 方式一：VS Code Live Server

1. 在 VS Code 扩展商店安装 **Live Server**。
2. 右键 `index.html` → **Open with Live Server**。

### 方式二：命令行本地服务器

```bash
cd /Users/jq-ext-02/Documents/ChatGPT/Merry
python3 -m http.server 8000
```

然后浏览器打开 <http://localhost:8000>。

## 使用说明

1. 点击「开启摄像头体验」，允许浏览器访问摄像头。
2. 把手放进画面：张开手掌散成星空，握拳聚成圣诞树。
3. 右下角可手动切换「散开 / 合拢 / 自动」；键盘 `1` 散开、`2` 合拢、`0` 回到自动。
4. 鼠标拖拽可旋转视角，滚轮可拉近拉远。

## 背景音乐

把音乐文件命名为 `music.mp3`，放到项目根目录（和 `index.html` 同一层），重新部署后即可在点击「开启这份礼物」时自动播放。页面右下角有音乐开关。

## 文件结构

- `index.html` — 页面结构
- `styles.css` — 界面样式
- `app.js` — 粒子场景与手势识别逻辑
