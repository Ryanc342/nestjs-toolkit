# 平台与设备情境

先区分浏览器页面与原生客户端，再确认项目声称支持的系统、输入和窗口。平板浏览器仍以 Web 语义处理链接、表单和焦点，也要检查平板键盘和分屏。共享业务语义不必要求每个平台用同一种组件。

| 平台 | 决策依据与最小走查 |
| --- | --- |
| Web | 选择有语义的链接、按钮、表单和数据表。原生表格加行内按钮通常能服务精确对比，若项目采用 ARIA grid，须验证相应键盘模型。用 Tab/Shift+Tab 找到最后一个操作，激活、退出并观察焦点。测试实际窗口与放大状态，数据表若需二维比较，可局部滚动，外围控件独立重排。区分缩窄 viewport 与实际浏览器缩放。 |
| iOS | 沿用产品的原生导航栈、返回与取消语义。测试 Dynamic Type、VoiceOver、软件键盘与底部安全区。打开多步表单、输入并返回时，确认哪些值按产品约定保留。 |
| iPadOS | 依据实际可用宽度切换分栏/单栏；保留所选对象、编辑位置和草稿。探测分屏、旋转、键盘接入和触控的同一关键操作。避免让关键操作仅靠悬停出现。 |
| Android | 遵循系统 Back、系统栏边距和当前窗口尺寸；相机、扫描器等能力中断时沿用现有后备入口。试旋转或调整平板窗口后重新检查对象 ID、数量、键盘和 TalkBack 行为。 |
| macOS | 读取当前文档、关键窗口、选择和项目命令约定。快捷键应与菜单及文本编辑协调。打开两个文档切换后执行保存或撤销，检查命令归属；在同一窗口还原检查器和焦点。 |
| Windows | 窗口分屏或缩放后检查工具栏、上下文菜单和键盘路径。通过已用 UI 框架保留高对比主题中的焦点与选择。需要确认播报时在目标配置使用 Narrator。 |
| Linux 桌面 | 先识别 GNOME/GTK、KDE/Qt 或项目的跨桌面方案。沿用对应的命令、对话框、标准快捷键和缩放策略。检查窄宽度下退出检查器后，焦点是否回到目标。仅把结果归给实际运行的桌面组合。 |

每次只测会左右结论的组合，记录浏览器、窗口、缩放、平台设置和输入。使用模拟器时标明。跨平台提案可直接在此基础上交付设计假设。宣称某个读屏器的输出、真实触控或原生功能已通过，需要相应运行观察。

平台参考可选。[Web 重排](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [Apple HIG](https://developer.apple.com/design/human-interface-guidelines) · [Android 自适应设计](https://developer.android.com/develop/ui/compose/layouts/adaptive) · [Windows 设计](https://learn.microsoft.com/en-us/windows/apps/design/) · [GNOME HIG](https://developer.gnome.org/hig/) · [KDE HIG](https://develop.kde.org/hig/)
