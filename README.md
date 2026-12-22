# community-discord-bot

![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-4.x-E36002?logo=hono&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-Turso%20libSQL-C5F74F?logo=drizzle&logoColor=black)
![Vercel](https://img.shields.io/badge/Tri%E1%BB%83n%20khai-Vercel%20Serverless-000000?logo=vercel&logoColor=white)
![Oxlint](https://img.shields.io/badge/Ki%E1%BB%83m%20tra%20m%C3%A3-Oxlint%20%2B%20Oxfmt-38BDF8)

Bot Discord chạy theo kiến trúc **HTTP Interactions** (serverless trên Vercel, không cần WebSocket gateway), xây dựng bằng **Hono**, **TypeScript** và **Drizzle ORM (Turso libSQL)** để quản lý **vai trò riêng** (cho Server Booster và thành viên vĩnh viễn) cùng hệ thống **Confession** cho máy chủ Discord.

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

- **Quản lý vai trò riêng (`/role`, `/role-admin`):**
  - Cho phép **Server Booster** hoặc thành viên được cấp **quyền vĩnh viễn** tự tùy chỉnh vai trò riêng qua bảng điều khiển tương tác (Components v2 & Modal): đặt tên vai trò, màu đơn sắc hoặc 2 màu chuyển sắc (gradient), tải lên biểu tượng (icon) cho vai trò (khi máy chủ đủ cấp độ nâng cấp) và xóa từng phần hoặc toàn bộ thuộc tính.
  - Tự động sắp xếp vai trò riêng mới tạo nằm ngay phía trên vai trò Server Booster.
  - Bảng quản trị `/role-admin` hỗ trợ liệt kê vai trò theo bộ lọc, cấp hoặc thu hồi quyền vĩnh viễn, chuyển đổi qua lại giữa trạng thái `booster` và `permanent`, và chạy đồng bộ thủ công.
  - **Đồng bộ tự động theo lịch (`api/schedules/sync-roles.ts`):** Tự động gỡ vai trò khi thành viên hết Boost, khôi phục nếu Boost lại trong thời gian ân hạn (`ROLE_GRACE_DAYS`, mặc định `7` ngày), và xóa hẳn vai trò khi quá hạn hoặc khi đã bị xóa thủ công trên Discord (không tác động tới vai trò `permanent`).
- **Hệ thống Confession (`/cfs`, `/cfs-admin`, menu ngữ cảnh):**
  - Gửi confession qua bảng ghim tương tác với hai chế độ **Ẩn danh** và **Công khai**, hỗ trợ đính kèm hình ảnh hoặc video (tối đa `10 MB`) và tự động chia tin nhắn khi nội dung dài (`> 1900` ký tự, giới hạn tối đa `3800` ký tự).
  - Quy trình kiểm duyệt dành cho Quản trị viên: nhận thẻ duyệt tại kênh kiểm duyệt hoặc quản lý tập trung qua `/cfs-admin` (duyệt bài, từ chối kèm lý do, cấu hình kênh diễn đàn và kênh kiểm duyệt, chỉnh số thứ tự confession tiếp theo).
  - Thành viên có thể xem lịch sử bài đã gửi (`/cfs list`), bình luận ẩn danh trong thread confession (`/cfs comment`) hoặc dùng menu chuột phải **Trả lời ẩn danh** để phản hồi trực tiếp một tin nhắn trong thread.
- **Kiến trúc Serverless & An toàn:**
  - Xác thực chữ ký Ed25519 trên điểm cuối `POST /api/interactions`, phản hồi chờ tức thì và xử lý tác vụ nền qua `waitUntil` của `@vercel/functions`.
  - Hỗ trợ gửi cảnh báo lỗi nghiêm trọng khi vận hành về Discord qua `ERROR_WEBHOOK_URL`.

---

## Yêu cầu hệ thống

- **Node.js** (hỗ trợ `--env-file` và chạy TypeScript qua `tsx`)
- [**pnpm**](https://pnpm.io/) để cài đặt gói và chạy các lệnh
- **Ứng dụng & Bot Discord** (Application ID, Public Key, Bot Token và quyền `Manage Roles` đặt cao hơn vai trò của thành viên)
- **Cơ sở dữ liệu Turso (libSQL)** (hoặc dùng `file:local.db` khi phát triển trên máy cá nhân)
- _(Tùy chọn)_ Tài khoản **Vercel** hỗ trợ Vercel Schedules nếu triển khai lên hạ tầng serverless

---

## Cài đặt

```bash
git clone https://github.com/vnmixx/community-discord-bot.git
cd community-discord-bot
pnpm install
cp .env.example .env.local
```

Sau khi điền đầy đủ biến môi trường vào `.env.local`, đẩy lược đồ (schema) lên cơ sở dữ liệu và đăng ký các lệnh gạch chéo (slash commands) cho máy chủ:

```bash
pnpm db:push
pnpm commands:register
```

---

## Cấu hình

Tham khảo mẫu cấu hình tại [`.env.example`](.env.example).

| Biến môi trường      |    Bắt buộc    | Mặc định        | Mô tả                                                                             |
| :------------------- | :------------: | :-------------- | :-------------------------------------------------------------------------------- |
| `DISCORD_APP_ID`     |       Có       | —               | Application ID từ Discord Developer Portal                                        |
| `DISCORD_PUBLIC_KEY` |       Có       | —               | Public Key dùng để xác thực chữ ký Ed25519 cho Interactions                       |
| `DISCORD_BOT_TOKEN`  |       Có       | —               | Bot Token dùng để gọi Discord REST API                                            |
| `DISCORD_GUILD_ID`   |       Có       | —               | ID máy chủ Discord đích (hỗ trợ dự phòng `DISCORD_DEV_GUILD_ID`)                  |
| `TURSO_DATABASE_URL` |     Không      | `file:local.db` | Đường dẫn kết nối Turso (`libsql://...` cho vận hành thực tế hoặc tệp cục bộ)     |
| `TURSO_AUTH_TOKEN`   | Tùy môi trường | —               | Mã xác thực của Turso Cloud SQLite                                                |
| `ROLE_GRACE_DAYS`    |     Không      | `7`             | Số ngày giữ lại vai trò riêng sau khi hết Boost trước khi xóa hẳn                 |
| `ERROR_WEBHOOK_URL`  |     Không      | —               | Discord Webhook URL nhận cảnh báo khi phát sinh lỗi hệ thống trong quá trình chạy |

---

## Hướng dẫn sử dụng

### Lệnh dành cho thành viên

- `/role` — Mở bảng điều khiển quản lý vai trò riêng cá nhân (chỉnh tên, màu sắc, biểu tượng hoặc xóa thuộc tính).
- `/cfs list` — Xem lịch sử và trạng thái kiểm duyệt các confession bạn đã gửi.
- `/cfs comment` — Gửi bình luận ẩn danh vào thread confession đang mở.
- **Tin nhắn → Apps → `Trả lời ẩn danh`** — Trả lời ẩn danh trực tiếp một tin nhắn cụ thể trong thread confession.

### Lệnh dành cho Quản trị viên

- `/role-admin` — Mở bảng quản trị vai trò riêng (danh sách, cấp hoặc thu hồi quyền vĩnh viễn, chuyển loại vai trò, đồng bộ vai trò thủ công).
- `/cfs-admin` — Mở bảng quản trị confession (cấu hình kênh diễn đàn/kiểm duyệt, ghim bảng gửi confession, duyệt hoặc từ chối bài chờ, chỉnh số thứ tự kế tiếp).

### Chạy môi trường phát triển trên máy cá nhân

```bash
# Khởi động máy chủ HTTP cục bộ (mặc định http://localhost:3000)
pnpm dev

# Đăng ký hoặc cập nhật các lệnh lên máy chủ Discord
pnpm commands:register

# Xóa toàn bộ lệnh đã đăng ký của máy chủ
pnpm commands:clear
```

_(Để kiểm thử Discord Interactions trực tiếp trên máy cá nhân, bạn có thể mở cổng `3000` ra ngoài qua tunnel như ngrok hoặc cloudflared và trỏ **Interactions Endpoint URL** trong Discord Developer Portal tới `<tunnel-url>/api/interactions`.)_

---

## Triển khai lên Vercel

1. Cấu hình toàn bộ biến môi trường vận hành trên Vercel Project Settings (kết hợp Turso Cloud qua `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN`).
2. Đẩy lược đồ cơ sở dữ liệu và đăng ký lệnh cho môi trường vận hành (đọc từ `.env.production`):
   ```bash
   pnpm db:push:prod
   pnpm commands:register:prod
   ```
3. Triển khai dự án lên Vercel. Tệp [`vercel.json`](vercel.json) đã cấu hình sẵn:
   - Điều hướng lại toàn bộ `/api/*` (trừ `/api/schedules/*`) về điểm vào Hono tại [`src/index.ts`](src/index.ts).
   - Lịch chạy định kỳ `sync-roles` gọi [`api/schedules/sync-roles.ts`](api/schedules/sync-roles.ts) theo lịch `0 0,8-23 * * *` (múi giờ `Asia/Ho_Chi_Minh`).
4. Trong Discord Developer Portal, đặt **Interactions Endpoint URL** là:
   ```text
   https://<tên-miền-vercel-của-bạn>/api/interactions
   ```

---

## Cấu trúc dự án

```text
community-discord-bot/
├── api/
│   └── schedules/
│       └── sync-roles.ts       # Lịch chạy Vercel Schedule đồng bộ & dọn dẹp vai trò Booster
├── scripts/
│   ├── dev.ts                  # Máy chủ HTTP cục bộ bằng @hono/node-server
│   └── register-commands.ts    # Tệp lệnh đăng ký / xóa lệnh của máy chủ trên Discord
├── src/
│   ├── core/
│   │   ├── config/             # Đọc và kiểm tra biến môi trường (`env.ts`)
│   │   ├── discord/            # Giao tiếp REST API, bộ đăng ký lệnh, phân quyền và thành phần Components v2
│   │   ├── errors/             # AppError, ánh xạ lỗi người dùng, gửi cảnh báo qua Webhook
│   │   ├── logger/             # Trình ghi nhật ký có cấu trúc
│   │   └── utils/              # Kiểm tra dữ liệu đầu vào (mã màu hex, tên vai trò, tệp đính kèm) và tiện ích
│   ├── db/
│   │   ├── schema/             # Tập hợp lược đồ Drizzle
│   │   ├── client.ts           # Kết nối Turso libSQL + Drizzle client
│   │   └── relations.ts        # Định nghĩa quan hệ giữa các bảng
│   ├── modules/
│   │   ├── booster-roles/      # Phân hệ vai trò riêng (/role, /role-admin, tác vụ đồng bộ)
│   │   └── confessions/        # Phân hệ Confession (/cfs, /cfs-admin, kiểm duyệt & trả lời)
│   └── index.ts                # Ứng dụng Hono chính xử lý /api/interactions & kiểm tra trạng thái
├── drizzle.config.ts           # Cấu hình Drizzle Kit (dialect: turso)
├── vercel.json                 # Cấu hình điều hướng & Vercel Schedules
└── package.json                # Các lệnh chạy và gói phụ thuộc
```

---

## Kiểm thử & Phát triển

```bash
# Kiểm tra kiểu dữ liệu TypeScript
pnpm typecheck

# Kiểm tra lỗi tĩnh bằng Oxlint
pnpm lint

# Tự động sửa lỗi tĩnh và định dạng mã bằng Oxfmt
pnpm lint:fix
pnpm fmt

# Kiểm tra định dạng (không ghi đè)
pnpm fmt:check

# Quản lý lược đồ Drizzle / Drizzle Studio
pnpm db:generate
pnpm db:studio
```

---

## Đóng góp

Mọi đóng góp (báo lỗi, đề xuất cải tiến, Pull Request) đều được hoan nghênh. Dự án có cấu hình sẵn Husky + `lint-staged` để tự động chạy `oxlint --fix` và `oxfmt` khi commit; trước khi gửi PR vui lòng đảm bảo `pnpm typecheck`, `pnpm lint` và `pnpm fmt:check` đều đạt.
