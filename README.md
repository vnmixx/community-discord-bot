# community-discord-bot

![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-4.x-E36002?logo=hono&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-Turso%20libSQL-C5F74F?logo=drizzle&logoColor=black)
![Vercel](https://img.shields.io/badge/Deploy-Vercel%20Serverless-000000?logo=vercel&logoColor=white)
![Oxlint](https://img.shields.io/badge/Linter-Oxlint%20%2B%20Oxfmt-38BDF8)

Discord Bot chạy theo mô hình **HTTP Interactions** (serverless trên Vercel, không cần WebSocket gateway), xây dựng bằng **Hono**, **TypeScript** và **Drizzle ORM (Turso libSQL)** để quản lý **Custom Role** (Server Booster & Permanent) và hệ thống **Confession** cho máy chủ Discord.

---

## Mục lục

- [Tính năng chính](#tính-năng-chính)
- [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
- [Cài đặt](#cài-đặt)
- [Cấu hình](#cấu-hình)
- [Hướng dẫn sử dụng](#hướng-dẫn-sử-dụng)
- [Triển khai lên Vercel](#triển-khai-lên-vercel)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Kiểm thử & Phát triển](#kiểm-thử--phát-triển)
- [Đóng góp](#đóng-góp)

---

## Tính năng chính

- **Quản lý Custom Role (`/role`, `/role-admin`):**
  - Cho phép **Server Booster** hoặc thành viên được cấp **Permanent Role** tự tùy chỉnh vai trò riêng qua bảng điều khiển tương tác (Components v2 & Modal): đặt tên role, màu đơn sắc hoặc 2 màu (gradient), tải lên icon role (khi máy chủ đủ cấp độ perk) và xóa từng phần hoặc toàn bộ thuộc tính.
  - Tự động sắp xếp role tùy chỉnh mới tạo nằm ngay phía trên role Server Booster.
  - Bảng quản trị `/role-admin` hỗ trợ liệt kê role theo bộ lọc, cấp/thu hồi Permanent Role, chuyển đổi qua lại giữa `booster` và `permanent`, và chạy đồng bộ thủ công.
  - **Đồng bộ tự động theo lịch (`api/schedules/sync-roles.ts`):** Tự động gỡ role khi thành viên hết Boost, khôi phục nếu Boost lại trong thời gian ân hạn (`ROLE_GRACE_DAYS`, mặc định `7` ngày), và xóa hẳn role khi quá hạn hoặc khi role đã bị xóa thủ công trên Discord (không tác động tới role `permanent`).
- **Hệ thống Confession (`/cfs`, `/cfs-admin`, Context Menu):**
  - Gửi confession qua bảng ghim tương tác với hai chế độ **Ẩn danh** và **Công khai**, hỗ trợ đính kèm hình ảnh/video (tối đa `10 MB`) và tự động chia tin nhắn khi nội dung dài (`> 1900` ký tự, giới hạn tối đa `3800` ký tự).
  - Quy trình kiểm duyệt dành cho Quản trị viên: nhận thẻ duyệt tại kênh Review hoặc quản lý tập trung qua `/cfs-admin` (duyệt bài, từ chối kèm lý do, cấu hình kênh Forum/Review, chỉnh số thứ tự confession tiếp theo).
  - Thành viên có thể xem lịch sử bài đã gửi (`/cfs list`), bình luận ẩn danh trong thread confession (`/cfs comment`) hoặc dùng menu chuột phải **Trả lời ẩn danh** để phản hồi trực tiếp tin nhắn trong thread.
- **Kiến trúc Serverless & An toàn:**
  - Xác thực chữ ký Ed25519 trên endpoint `POST /api/interactions`, phản hồi deferred tức thì và xử lý tác vụ nền qua `waitUntil` của `@vercel/functions`.
  - Hỗ trợ gửi cảnh báo lỗi runtime nghiêm trọng về Discord qua `ERROR_WEBHOOK_URL`.

---

## Yêu cầu hệ thống

- **Node.js** (hỗ trợ `--env-file` và TypeScript runtime qua `tsx`)
- [**pnpm**](https://pnpm.io/) để cài đặt và chạy script
- **Discord Application & Bot** (Application ID, Public Key, Bot Token và quyền `Manage Roles` đặt cao hơn role của thành viên)
- **Turso (libSQL)** database (hoặc dùng `file:local.db` khi phát triển local)
- _(Tùy chọn)_ Tài khoản **Vercel** hỗ trợ Vercel Schedules nếu triển khai serverless

---

## Cài đặt

```bash
git clone https://github.com/vnmixx/community-discord-bot.git
cd community-discord-bot
pnpm install
cp .env.example .env.local
```

Sau khi điền đầy đủ biến môi trường vào `.env.local`, đẩy schema lên database và đăng ký slash commands cho server:

```bash
pnpm db:push
pnpm commands:register
```

---

## Cấu hình

Tham khảo mẫu cấu hình tại [`.env.example`](.env.example).

| Biến môi trường      |    Bắt buộc    | Mặc định        | Mô tả                                                                |
| :------------------- | :------------: | :-------------- | :------------------------------------------------------------------- |
| `DISCORD_APP_ID`     |       Có       | —               | Application ID từ Discord Developer Portal                           |
| `DISCORD_PUBLIC_KEY` |       Có       | —               | Public Key dùng để xác thực chữ ký Ed25519 cho Interactions          |
| `DISCORD_BOT_TOKEN`  |       Có       | —               | Bot Token dùng để gọi Discord REST API                               |
| `DISCORD_GUILD_ID`   |       Có       | —               | ID máy chủ Discord đích (hỗ trợ fallback `DISCORD_DEV_GUILD_ID`)     |
| `TURSO_DATABASE_URL` |     Không      | `file:local.db` | URL kết nối Turso (`libsql://...` cho production hoặc file local)    |
| `TURSO_AUTH_TOKEN`   | Tùy môi trường | —               | Auth token của Turso Cloud SQLite                                    |
| `ROLE_GRACE_DAYS`    |     Không      | `7`             | Số ngày giữ lại custom role sau khi hết Boost trước khi xóa hẳn      |
| `ERROR_WEBHOOK_URL`  |     Không      | —               | Discord Webhook URL nhận cảnh báo khi phát sinh lỗi hệ thống runtime |

---

## Hướng dẫn sử dụng

### Lệnh dành cho thành viên

- `/role` — Mở bảng điều khiển quản lý custom role cá nhân (chỉnh tên, màu sắc, icon hoặc xóa thuộc tính).
- `/cfs list` — Xem lịch sử và trạng thái kiểm duyệt các confession bạn đã gửi.
- `/cfs comment` — Gửi bình luận ẩn danh vào thread confession đang mở.
- **Tin nhắn → Apps → `Trả lời ẩn danh`** — Trả lời ẩn danh trực tiếp một tin nhắn cụ thể trong thread confession.

### Lệnh dành cho Quản trị viên

- `/role-admin` — Mở bảng quản trị custom role (danh sách, cấp/thu hồi Permanent Role, chuyển loại role, đồng bộ role thủ công).
- `/cfs-admin` — Mở bảng quản trị confession (cấu hình kênh Forum/Review, ghim bảng gửi confession, duyệt/từ chối bài chờ, chỉnh số thứ tự kế tiếp).

### Chạy môi trường phát triển local

```bash
# Khởi động server HTTP local (mặc định http://localhost:3000)
pnpm dev

# Đăng ký / cập nhật slash commands lên server Discord
pnpm commands:register

# Xóa toàn bộ guild commands đã đăng ký
pnpm commands:clear
```

_(Để test Discord Interactions trực tiếp ở local, có thể expose port `3000` bằng tunnel như ngrok/cloudflared và trỏ **Interactions Endpoint URL** trong Discord Developer Portal tới `<tunnel-url>/api/interactions`.)_

---

## Triển khai lên Vercel

1. Cấu hình toàn bộ biến môi trường production trên Vercel Project Settings (kết hợp Turso Cloud qua `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN`).
2. Đẩy schema database và đăng ký commands cho môi trường production (đọc từ `.env.production`):
   ```bash
   pnpm db:push:prod
   pnpm commands:register:prod
   ```
3. Deploy dự án lên Vercel. Tệp [`vercel.json`](vercel.json) đã cấu hình sẵn:
   - Rewrite toàn bộ `/api/*` (trừ `/api/schedules/*`) về Hono entrypoint [`src/index.ts`](src/index.ts).
   - Cron schedule `sync-roles` gọi [`api/schedules/sync-roles.ts`](api/schedules/sync-roles.ts) theo lịch `0 0,8-23 * * *` (múi giờ `Asia/Ho_Chi_Minh`).
4. Trong Discord Developer Portal, đặt **Interactions Endpoint URL** là:
   ```text
   https://<your-vercel-domain>/api/interactions
   ```

---

## Cấu trúc dự án

```text
community-discord-bot/
├── api/
│   └── schedules/
│       └── sync-roles.ts       # Vercel Schedule đồng bộ & dọn dẹp booster roles
├── scripts/
│   ├── dev.ts                  # HTTP server local bằng @hono/node-server
│   └── register-commands.ts    # Script đăng ký / xóa guild commands trên Discord
├── src/
│   ├── core/
│   │   ├── config/             # Đọc và kiểm tra biến môi trường (`env.ts`)
│   │   ├── discord/            # REST client, registry, permissions, Components v2 helpers
│   │   ├── errors/             # AppError, ánh xạ lỗi người dùng, gửi cảnh báo webhook
│   │   ├── logger/             # Structured logger
│   │   └── utils/              # Validators (hex color, role name, attachment) và tiện ích
│   ├── db/
│   │   ├── schema/             # Tập hợp Drizzle schema
│   │   ├── client.ts           # Kết nối Turso libSQL + Drizzle client
│   │   └── relations.ts        # Định nghĩa quan hệ bảng
│   ├── modules/
│   │   ├── booster-roles/      # Module Custom Role (/role, /role-admin, sync job)
│   │   └── confessions/        # Module Confession (/cfs, /cfs-admin, review & reply)
│   └── index.ts                # Hono app chính xử lý /api/interactions & healthcheck
├── drizzle.config.ts           # Cấu hình Drizzle Kit (dialect: turso)
├── vercel.json                 # Cấu hình rewrite & Vercel Schedules
└── package.json                # Scripts và dependencies
```

---

## Kiểm thử & Phát triển

```bash
# Kiểm tra kiểu dữ liệu TypeScript
pnpm typecheck

# Kiểm tra lint bằng Oxlint
pnpm lint

# Tự động sửa lỗi lint và format bằng Oxfmt
pnpm lint:fix
pnpm fmt

# Kiểm tra format (không ghi đè)
pnpm fmt:check

# Quản lý Drizzle schema / Drizzle Studio
pnpm db:generate
pnpm db:studio
```

---

## Đóng góp

Mọi đóng góp (báo lỗi, đề xuất cải tiến, Pull Request) đều được hoan nghênh. Repo có cấu hình sẵn Husky + `lint-staged` để tự động chạy `oxlint --fix` và `oxfmt` khi commit; trước khi gửi PR vui lòng đảm bảo `pnpm typecheck`, `pnpm lint` và `pnpm fmt:check` đều đạt.
