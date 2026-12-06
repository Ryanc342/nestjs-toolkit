# Service Desk

这是一个本地运行的工单样例，使用 NestJS、Next.js App Router、React 和项目内定制的 shadcn 风格 Badge。运行需要 Node 22.13 或以上及 npm。包版本以 package-lock.json 为准。

在本目录运行 `npm ci` 安装，`npm test` 编译并运行现有测试。运行 `npm run api` 和 `npm run web` 后可打开 `http://localhost:3000/orders/s1`。API 默认绑定本机 3101 端口，web 通过 ORDERS_API_URL 指向其他本地端口。`npm run build:web` 构建 Next.js 页面。

工单数据按进程保存在内存中。q1 为排队工单，s1 已排期，c1 已完成。每个新建的 Nest 应用都会重新载入种子数据。队列适配器以 Nest provider 方法形式提供，可直接调用，样例没有外部消息代理。此数据集只包含合成工单，没有登录、租户或数据库。契约源为 contracts/work-order.ts。
