# API 自动签到 Chrome 扩展程序

扩展在 Chrome 启动时签到，并每小时检查一次是否需要补签。各站点分别同步网页登录凭据、刷新令牌和记录签到结果。

- 星驰API 每天北京时间 00:00 开启新的签到日。[星驰API 控制台](https://xingchiapi.com/dashboard)
- Chatflows AI 每天北京时间 12:00 开启新一轮签到。[Chatflows AI 签到页](https://ai.chatflowsai.com/checkin/)
- OmniAI 每天北京时间 00:00 开启新的签到日。[OmniAI 签到页](https://sub.omniai.cc/checkin/)
- OpenMinds 每天北京时间 00:00 重置当日额度，可在领取页补满当天额度。[OpenMinds 领取页](https://openminds.one/claim/)
- AI福利站 每天北京时间 00:00 重置每日签到。[AI福利站签到页](https://apifuli.com/checkin)
- APIKey.Casa 每天北京时间 00:00 重置每日签到，奖励计入余额。[APIKey.Casa 签到页](https://apikey.casa/redeem)

## 安装与使用

1. 打开 `chrome://extensions/`，启用**开发者模式**，选择**加载已解压的扩展程序**，然后选择包含 `manifest.json` 的项目目录。已安装旧版时，点击扩展卡片上的**重新加载**，并授予新增站点的访问权限。
2. 在普通窗口打开要签到的站点并登录。已经登录时，刷新站点页面一次，让扩展同步凭据。OpenMinds 请先登录 [主站](https://openminds.one/)，AI福利站请登录 [签到页](https://apifuli.com/checkin)，APIKey.Casa 请登录 [签到页](https://apikey.casa/redeem)；同步完成后即可关闭页面，扩展会在 Chrome 运行时每小时继续检查。
3. 点击工具栏上的扩展图标，即可查看六个站点的账号及签到状态，点击**一键全部签到**或单站卡片内的**立即签到**（OpenMinds 为**立即领取**）按钮，也可以点击右上角齿轮图标调整通用设置。Chatflows AI 还会显示当前额度和下次重置时间，OmniAI 则会显示本月签到次数、单次奖励与连续签到天数，OpenMinds 会显示今日目标、当前余额与可领额度。

浏览器启动签到、每小时补签和桌面通知的开关同时适用于所有站点。OpenMinds 的额度按日补满、不累积，余额已满时会稍后自动检查，待可领取时再补领。

在站点退出登录后，扩展会同步清除该站凭据并停止自动签到；重新登录后恢复。

## 目录结构

```text
xccheckin/
├── manifest.json       # Chrome Extension MV3 配置文件
├── background.js       # 后台 Service Worker（启动监听、签到请求、令牌续期、定时任务）
├── content.js          # 内容脚本（自动读取并同步网页登录凭证）
├── popup/
│   ├── popup.html      # 弹出面板结构
│   ├── popup.css       # 现代化卡片样式（支持深色模式）
│   └── popup.js        # 弹出面板交互逻辑
├── icons/              # 扩展图标 (16x16, 32x32, 48x48, 128x128)
└── README.md           # 使用说明
```
