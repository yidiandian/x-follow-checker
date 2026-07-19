# x-follow-checker 冒烟清单

每次架构改动后按顺序勾选：

## 扩展加载
- [ ] chrome://extensions 重新加载无 service worker 报错
- [ ] Manifest / content module 无红色错误

## Popup
- [ ] 打开 popup，无初始化错误
- [ ] 语言切换 en / zh / zh-TW
- [ ] 当前账号识别（已登录 X）
- [ ] 最近账号下拉 / 键盘选择
- [ ] 开始检查 / 停止 / 继续
- [ ] 结果筛选 all / mutual / notFollowing / tracked
- [ ] 搜索框过滤
- [ ] 追踪目标增删
- [ ] 清空历史 / 清空全部数据确认框（Esc / Enter）

## 浮窗（x.com）
- [ ] 工具栏图标打开浮窗
- [ ] 浮窗中文文案正常
- [ ] 拖拽 launcher / 标题栏
- [ ] 右下角缩放
- [ ] 最小化 / 关闭
- [ ] 浮窗内 popup 功能可用

## 后台扫描
- [ ] 进度更新
- [ ] cooldown / 继续
- [ ] 完成后缓存可恢复

## 静态
```powershell
Get-ChildItem . -Recurse -Filter *.js |
  Where-Object { $_.FullName -notmatch 'node_modules|dist' } |
  ForEach-Object { node --check $_.FullName }
```
