# Enterprise Technical Implementation Plan

## Discord Booster Custom Role Bot (Serverless Edition)

| Thuộc tính             | Chi tiết                                                                        |
| :--------------------- | :------------------------------------------------------------------------------ |
| **Tên dự án**          | `vnmixx-discord-bot` — Discord Booster Custom Role Bot                          |
| **Phiên bản tài liệu** | `v1.0`                                                                          |
| **Ngày lập**           | `2026-12-06`                                                                    |
| **Kiến trúc mục tiêu** | 100% Serverless Event-Driven (Zero-Gateway)                                     |
| **Ngân sách vận hành** | **\$0 / tháng** (Vercel Hobby + Turso Starter Free Tier)                        |
| **Tech Stack chính**   | Bun `1.x` · Hono · TypeScript · Turso (`@libsql/client`) · Discord REST API v10 |

---

## 1. Executive Summary & Scope

### 1.1 Mục tiêu nghiệp vụ

Xây dựng hệ thống Discord Bot cho phép **Server Boosters** (và các thành viên được Admin cấp quyền vĩnh viễn) tự tạo và tùy biến một **Role cá nhân** (tên, 1 màu đơn hoặc 2 màu Gradient, ảnh Icon), đồng thời tự động quản lý vòng đời role khi thành viên hết Boost hoặc Boost lại mà không cần duy trì server chạy Gateway 24/7.

### 1.2 Nguyên tắc thiết kế (Clean Architecture Scope)

- **Minimalist Surface:** Chỉ cung cấp đúng **2 Slash Commands** (`/role` và `/role-grant`) và **1 Cron Job** (`/api/schedules/sync-roles`). Không xây dựng Web Dashboard, Button/Modal rườm rà hay các lệnh thừa.
- **Zero Privileged Intents:** Không dùng Gateway WebSocket và không yêu cầu `GUILD_MEMBERS` Privileged Intent, đảm bảo bot có thể mở rộng sang nhiều server mà không vướng quy trình xét duyệt Intent của Discord.
- **Fail-Safe & Self-Healing:** Tự động phục hồi khi role bị xóa thủ công trên Discord và giữ lại thiết kế role cũ cho Booster trong một khoảng thời gian ân hạn (`ROLE_GRACE_DAYS`) sau khi hết Boost.

### 1.3 Ngoài phạm vi (Out of Scope)

- Không đọc tin nhắn chat thường, reaction, voice channel hoặc hiển thị trạng thái Online 24/7.
- Không tự nén/resize ảnh phía server bằng binary nặng (chỉ kiểm tra giới hạn `<= 256 KB` theo chuẩn Discord).

---

## 2. System Architecture & Technology Stack

### 2.1 Kiến trúc tổng thể

```mermaid
flowchart LR
    User["Discord User (Booster / Admin)"] -->|"Slash Command (/role, /role-grant)"| DiscordEdge["Discord Interactions Gateway"]
    DiscordEdge -->|"HTTP POST + Ed25519 Signature"| HonoApp["Vercel Function (Hono + Bun Runtime)"]

    HonoApp -->|"1. Sync Ack < 200ms (Type 5 Ephemeral)"| DiscordEdge
    HonoApp -->|"2. waitUntil() Async Worker"| DiscordAPI["Discord REST API v10"]
    HonoApp -->|"Read / Write State"| TursoDB[("Turso Cloud SQLite")]

    Schedule["Vercel Schedules (Hourly Cron)"] -->|"Trigger + Auth"| SyncJob["Sync & Cleanup Handler"]
    SyncJob -->|"Query non-permanent roles"| TursoDB
    SyncJob -->|"Check premium_since / Detach / Re-attach / Delete"| DiscordAPI
```

### 2.2 Technology Stack & Lý do lựa chọn

| Thành phần           | Công nghệ                                              | Vai trò & Lý do kỹ thuật                                                                |
| :------------------- | :----------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| **Compute Platform** | **Vercel Functions (Fluid Compute)**                   | Timeout `300s` trên gói Hobby, tái sử dụng warm instance giảm cold start.               |
| **Runtime**          | **Bun (`"bunVersion": "1.x"`)**                        | Khởi động nhanh, độ trễ CPU thấp hơn Node.js cho tác vụ verify Ed25519 và xử lý Base64. |
| **Web Framework**    | **Hono (TypeScript)**                                  | Siêu nhẹ, chuẩn Web `Request`/`Response`, đọc `rawBody` trực tiếp bằng `c.req.text()`.  |
| **Discord Layer**    | `discord-interactions` + `discord-api-types` + `fetch` | Loại bỏ hoàn toàn `discord.js` (nặng, phục vụ Gateway); gọi thẳng REST API v10.         |
| **Async Execution**  | `@vercel/functions` (`waitUntil`)                      | Tách tác vụ tải ảnh và gọi Discord API khỏi luồng phản hồi `< 3s`.                      |
| **Database**         | **Turso Cloud (`@libsql/client`)**                     | SQLite phân tán qua HTTP (không mất dữ liệu như file SQLite local trên serverless).     |
| **Scheduler**        | **Vercel Schedules (`@vercel/schedules`)**             | Chạy định kỳ tự động thu hồi/khôi phục/xóa role mà không cần server ngoài.              |

---

## 3. Functional Specifications & Command Design

### 3.1 Đặc tả & Cấu hình Slash Commands

Khi đăng ký ở phạm vi **Global Commands**, cả 2 lệnh dùng `integration_types: [0]` (`GUILD_INSTALL`) và `contexts: [0]` (`GUILD`) để vô hiệu hóa hoàn toàn trong tin nhắn riêng (DM). _(Nếu đăng ký Guild Command để test riêng trên 1 server, bỏ 2 trường này vì chúng chỉ áp dụng cho Global Command)._

#### Lệnh 1: `/role` (Dành cho Booster & User Vĩnh viễn)

- **Hiển thị (`default_member_permissions`):** `null` (mặc định mở cho mọi thành viên trong server để cả Booster lẫn người được `/role-grant add` đều thấy lệnh mà không cần cấu hình tay; backend sẽ chặn người không đủ quyền bằng tin nhắn ẩn Ephemeral).
  - _Tùy chọn Server Settings:_ Nếu Admin muốn ẩn hẳn `/role` khỏi người chưa Boost trên UI `/` → vào **Server Settings → Integrations → Bot → `/role`**, tắt `@everyone` và bật Role **Server Booster** (lưu ý: khi đó cần bật thêm cho từng user được `/role-grant add`).
- **Cơ chế:** _Upsert_ (chưa có role thì tự tạo và gắn; đã có role thì cập nhật các trường được truyền vào; nếu từng bị tháo do hết boost trước đó và nay đủ điều kiện lại thì tự gắn lại role cũ trước khi cập nhật).
- **Danh sách Options (tất cả đều tùy chọn — Optional):**

| Option   | Type                | Ràng buộc & Hành vi                                                                                                     |
| :------- | :------------------ | :---------------------------------------------------------------------------------------------------------------------- |
| `name`   | `STRING` (`3`)      | Độ dài `1..100` ký tự (`max_length: 100`). Tên hiển thị của role.                                                       |
| `color1` | `STRING` (`3`)      | Mã màu Hex hợp lệ (`#RRGGBB` hoặc `RRGGBB`). Dùng làm màu chính (`primary_color`).                                      |
| `color2` | `STRING` (`3`)      | Mã màu Hex thứ 2 cho hiệu ứng **Gradient 2 màu** (`secondary_color`). Truyền `"none"` để gỡ màu thứ 2 về lại 1 màu đơn. |
| `icon`   | `ATTACHMENT` (`11`) | Ảnh PNG, JPEG hoặc WebP, dung lượng `<= 256 KB`. Bot tải từ CDN Discord và mã hóa sang Base64 Data URI.                 |

> [!NOTE]
> Nếu user gọi `/role` mà không truyền bất kỳ option nào:
>
> - Nếu họ vừa boost lại và đang có role cũ bị tháo (`unboosted_at != null`), bot sẽ **gắn lại ngay role cũ** cho họ.
> - Nếu họ đang đeo role bình thường, bot trả về thông tin role hiện tại (tên, màu, trạng thái).

#### Lệnh 2: `/role-grant` (Chỉ dành cho Admin)

- **Hiển thị (`default_member_permissions`):** `"0"` (**Chỉ Administrator** mới thấy lệnh theo mặc định). Có thể đổi sang `"268435456"` (`MANAGE_ROLES`) nếu muốn cho phép Mod giữ quyền Manage Roles sử dụng.
- **Mục đích:** Cấp hoặc thu hồi quyền sở hữu role riêng **vĩnh viễn** (`is_permanent = 1`) cho thành viên không phải Booster.
- **Subcommands & Options:**

| Subcommand               | Option | Type         | Bắt buộc | Hành vi                                                                                                                                                                       |
| :----------------------- | :----- | :----------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`/role-grant add`**    | `user` | `USER` (`6`) | Có       | Thành viên được cấp quyền giữ role riêng vĩnh viễn (`is_permanent = 1`, `unboosted_at = NULL`).                                                                               |
| **`/role-grant add`**    | `role` | `ROLE` (`8`) | Không    | Liên kết một role có sẵn của thành viên vào DB để họ tự chỉnh bằng `/role` (gắn role cho user nếu chưa đeo). Nếu bỏ trống, bot lưu quyền chờ user tự gõ `/role` tạo role mới. |
| **`/role-grant remove`** | `user` | `USER` (`6`) | Có       | Gỡ cờ vĩnh viễn (`is_permanent = 0`). Nếu user không còn Boost, bot tháo role ngay và bắt đầu đếm `ROLE_GRACE_DAYS` (nếu đang Boost thì giữ nguyên như Booster thường).       |

#### Payload mẫu đăng ký Commands (`scripts/register-commands.ts`)

```json
[
  {
    "name": "role",
    "type": 1,
    "description": "Tạo hoặc tùy chỉnh role riêng của bạn (Booster / VIP)",
    "integration_types": [0],
    "contexts": [0],
    "default_member_permissions": null,
    "options": [
      {
        "name": "name",
        "type": 3,
        "description": "Tên role (tối đa 100 ký tự)",
        "required": false,
        "max_length": 100
      },
      {
        "name": "color1",
        "type": 3,
        "description": "Mã màu chính Hex (vd: #ff5500)",
        "required": false
      },
      {
        "name": "color2",
        "type": 3,
        "description": "Mã màu thứ 2 cho Gradient (nhập 'none' để về 1 màu)",
        "required": false
      },
      {
        "name": "icon",
        "type": 11,
        "description": "Ảnh icon cho role (PNG/JPG/WebP <= 256KB)",
        "required": false
      }
    ]
  },
  {
    "name": "role-grant",
    "type": 1,
    "description": "Cấp hoặc gỡ quyền dùng role riêng vĩnh viễn (Admin)",
    "integration_types": [0],
    "contexts": [0],
    "default_member_permissions": "0",
    "options": [
      {
        "name": "add",
        "type": 1,
        "description": "Cấp quyền giữ role riêng vĩnh viễn cho thành viên",
        "options": [
          {
            "name": "user",
            "type": 6,
            "description": "Thành viên được cấp quyền",
            "required": true
          },
          {
            "name": "role",
            "type": 8,
            "description": "Role có sẵn của họ (bỏ trống nếu để họ tự tạo)",
            "required": false
          }
        ]
      },
      {
        "name": "remove",
        "type": 1,
        "description": "Gỡ quyền vĩnh viễn khỏi thành viên",
        "options": [
          { "name": "user", "type": 6, "description": "Thành viên cần gỡ quyền", "required": true }
        ]
      }
    ]
  }
]
```

### 3.2 Sequence Diagram cho luồng `/role`

```mermaid
sequenceDiagram
    autonumber
    participant U as Booster
    participant D as Discord API
    participant V as Vercel Hono Endpoint
    participant DB as Turso SQLite

    U->>D: Gõ /role (name, color1, color2, icon)
    D->>V: POST /api/interactions (Ed25519 Headers + Body)
    V->>V: Verify Ed25519 Signature
    alt Chữ ký không hợp lệ
        V-->>D: 401 Unauthorized
    end
    V->>V: Check app_permissions (MANAGE_ROLES) & member.premium_since
    V-->>D: 200 OK { type: 5, data: { flags: 64 } } (Ack < 200ms)
    Note over V,D: Bắt đầu xử lý nền trong waitUntil()
    V->>DB: SELECT role record (guild_id, user_id)
    alt Không phải Booster VÀ is_permanent == 0
        opt Có role_id cũ & unboosted_at IS NULL
            V->>D: DELETE /guilds/{id}/members/{uid}/roles/{rid}
            V->>DB: UPDATE unboosted_at = now
        end
        V->>D: PATCH @original ("Bạn cần Boost server để dùng lệnh này")
    else Hợp lệ (Booster hoặc Permanent)
        opt Có color2 hoặc icon
            V->>D: GET /guilds/{id} (kiểm tra guild.features)
        end
        opt Có icon attachment
            V->>D: Fetch file từ CDN Discord -> Base64 Data URI
        end
        alt Chưa có role_id (hoặc role trên Discord trả 404)
            V->>D: POST /guilds/{id}/roles + PATCH position ngay trên @Server Booster
            V->>D: PUT /guilds/{id}/members/{uid}/roles/{new_rid}
            V->>DB: UPSERT custom_roles (unboosted_at = NULL)
        else Đã có role_id
            opt Đang bị unboosted_at != NULL
                V->>D: PUT /guilds/{id}/members/{uid}/roles/{rid}
            end
            V->>D: PATCH /guilds/{id}/roles/{rid} (name, colors, icon)
            V->>DB: UPDATE custom_roles (unboosted_at = NULL, updated_at = now)
        end
        V->>D: PATCH @original ("Cập nhật role thành công")
    end
```

---

## 4. Database Design (Turso / SQLite)

### 4.1 Schema định nghĩa

```sql
CREATE TABLE IF NOT EXISTS custom_roles (
  guild_id      TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  role_id       TEXT,                         -- NULL nếu Admin grant quyền trước khi user tạo role
  is_permanent  INTEGER NOT NULL DEFAULT 0,   -- 0: Booster thường | 1: Vĩnh viễn
  unboosted_at  INTEGER,                      -- Unix ms lúc hết boost & bị tháo role; NULL nếu đang dùng
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_custom_roles_cleanup
  ON custom_roles (is_permanent, unboosted_at);
```

### 4.2 State Machine (Vòng đời Role)

```mermaid
stateDiagram-v2
    [*] --> Active: "/role (Booster hoặc Permanent)"
    Active --> Detached: "Cron hoặc /role phát hiện hết Boost (is_permanent=0)"
    Detached --> Active: "Boost lại (Cron tự gắn lại hoặc user gõ /role)"
    Detached --> Deleted: "now - unboosted_at >= ROLE_GRACE_DAYS hoặc rời server"
    Active --> Deleted: "Role bị xóa tay trên Discord (404 Self-Healing)"
    Deleted --> [*]
```

- **Chú thích quy tắc dữ liệu:**
  - Bot **tuyệt đối không can thiệp** các role nằm ngoài bảng `custom_roles` (role do Admin tạo thủ công ngoài hệ thống được bảo toàn 100%).
  - Khi `is_permanent = 1`, tiến trình dọn dẹp tự động luôn bỏ qua bản ghi đó.

---

## 5. Security, Permissions & Compliance Matrix

Hệ thống áp dụng kiểm soát **4 lớp phòng thủ (Defense-in-Depth)** trên mọi request:

| Lớp                                      | Điểm kiểm tra                    | Cơ chế triển khai                                                                                                                                                                                                                                                                                                        | Hành động khi thất bại                                                                |
| :--------------------------------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| **Lớp 1: Transport & Webhook**           | Xác thực nguồn Discord           | `verifyKey(rawBody, signature, timestamp, PUBLIC_KEY)` từ `discord-interactions`.                                                                                                                                                                                                                                        | Trả ngay HTTP `401 Unauthorized`.                                                     |
| **Lớp 1b: Cron Auth**                    | Bảo vệ endpoint Schedule         | Dùng private function của `@vercel/schedules` (`handleSchedule`) hoặc Bearer `CRON_SECRET`.                                                                                                                                                                                                                              | Từ chối request công khai từ bên ngoài.                                               |
| **Lớp 2: Bot Capabilities**              | Quyền của Bot                    | Kiểm tra `BigInt(app_permissions)` chứa bit `MANAGE_ROLES` (`1n << 28n`) hoặc `ADMINISTRATOR` (`1n << 3n`).                                                                                                                                                                                                              | Báo Admin cấp quyền **Manage Roles**.                                                 |
| **Lớp 2b: Role Hierarchy & Positioning** | Thứ tự Role trên Server          | Tự động tìm role `@Server Booster` mặc định (`role.tags && "premium_subscriber" in role.tags`) để xếp custom role mới **ngay phía trên** nó (giúp màu/icon riêng đè được màu hồng mặc định nhưng vẫn nằm dưới Admin/Mod; fallback `botTopPosition - 1` nếu chưa có). Bắt lỗi HTTP `403` (`50013`) nếu Bot đứng thấp hơn. | Hướng dẫn Admin kéo role của Bot lên cao hơn `@Server Booster` trong Server Settings. |
| **Lớp 3: Caller Auth**                   | Quyền của User gọi `/role`       | `member.premium_since !== null \|\| record?.is_permanent === 1`.                                                                                                                                                                                                                                                         | Từ chối & tháo role cũ nếu từng có và không phải permanent.                           |
| **Lớp 3b: Admin Auth**                   | Quyền của User gọi `/role-grant` | Kiểm tra `BigInt(member.permissions)` chứa `ADMINISTRATOR` (`1n << 3n`) bất kể cấu hình UI (hoặc mở rộng thêm `MANAGE_ROLES` `1n << 28n` nếu chọn mức quyền đó).                                                                                                                                                         | Trả thông báo từ chối quyền Admin.                                                    |
| **Lớp 4: Discord Feature & Input**       | Boost Perks & Payload            | - `color2` yêu cầu `guild.features.includes("ENHANCED_ROLE_COLORS")` (3 Boosts).<br>- `icon` yêu cầu `guild.features.includes("ROLE_ICONS")` (Level 2), MIME `png/jpeg/webp`, `size <= 256 KB`.<br>- Hex khớp `/^#?[0-9a-fA-F]{6}$/`.                                                                                    | Trả lỗi chi tiết, dễ hiểu qua Ephemeral message (`flags: 64`).                        |

---

## 6. Background Jobs & Lifecycle Automation

### 6.1 Cấu hình `vercel.json`

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "bunVersion": "1.x",
  "functions": {
    "api/schedules/sync-roles.ts": {
      "experimentalTriggers": [{ "type": "schedule/v1beta" }]
    }
  },
  "schedules": {
    "sync-roles": {
      "schedule": "0 0,8-23 * * *",
      "timezone": "Asia/Ho_Chi_Minh",
      "function": "api/schedules/sync-roles"
    }
  }
}
```

### 6.2 Quy trình xử lý trong `sync-roles` (1 lần/giờ)

1. Truy vấn toàn bộ bản ghi `WHERE is_permanent = 0` từ `custom_roles`.
2. Duyệt từng bản ghi với độ trễ nhỏ / batching an toàn để không chạm Discord Rate Limit (`429`):
   - Gọi `GET /guilds/{guild_id}/members/{user_id}` (không cần Privileged Intent):
     - **Trả về `404` (user đã rời server):** Nếu `unboosted_at` là `NULL`, gán `unboosted_at = now` (hoặc xóa role ngay nếu cấu hình `DELETE_ON_LEAVE=true`).
     - **Còn trong server, `premium_since !== null`:**
       - Nếu `unboosted_at !== null`: gọi `PUT /guilds/{id}/members/{uid}/roles/{rid}` để **gắn lại role cũ**, cập nhật `unboosted_at = NULL`.
     - **Còn trong server, `premium_since === null`:**
       - Nếu `unboosted_at === null`: gọi `DELETE /guilds/{id}/members/{uid}/roles/{rid}` để **tháo role**, cập nhật `unboosted_at = now`.
   - Sau bước cập nhật, kiểm tra nếu `unboosted_at !== null` và `now - unboosted_at >= ROLE_GRACE_DAYS * 86400000`:
     - Gọi `DELETE /guilds/{id}/roles/{rid}` (bỏ qua nếu Discord trả `404` vì đã bị xóa trước đó).
     - Xóa bản ghi khỏi `custom_roles`.

---

## 7. Project Directory Structure

```text
vnmixx-discord-bot/
├── api/
│   ├── index.ts                     # Entrypoint Hono cho toàn bộ HTTP routes (/api/interactions)
│   └── schedules/
│       └── sync-roles.ts         # Private schedule handler (@vercel/schedules)
├── src/
│   ├── app.ts                                 # Khởi tạo Hono instance, Ed25519 guard & Command Router
│   ├── core/                                  # Hạ tầng dùng chung cho mọi module
│   │   ├── config/
│   │   │   └── env.ts                         # Typed environment configuration
│   │   ├── discord/
│   │   │   ├── permissions.ts                 # Bitwise permission & role hierarchy helpers
│   │   │   ├── registry.ts                    # Central Command Registry (1 nguồn duy nhất)
│   │   │   ├── rest.ts                        # Wrapper Discord REST API v10 + lỗi 403/404/429
│   │   │   └── types.ts                       # Contract BotCommand & CommandDefinition
│   │   └── utils/
│   │       └── validators.ts                  # Parse hex, validate tên & attachment -> base64
│   ├── db/
│   │   ├── client.ts                          # Khởi tạo Drizzle ORM (libSQL + RQB v2)
│   │   ├── relations.ts                       # Định nghĩa quan hệ tập trung (defineRelations)
│   │   └── schema/
│   │       └── index.ts                       # Gom re-export schema từ các modules
│   └── modules/                               # Kiến trúc Feature-Module (mỗi tính năng 1 folder)
│       └── booster-roles/
│           ├── booster-roles.schema.ts        # Drizzle schema bảng custom_roles
│           ├── booster-roles.repo.ts          # Repository truy vấn DB cho module
│           ├── booster-roles.service.ts       # Nghiệp vụ cốt lõi (tạo/sửa role, grant/revoke)
│           ├── booster-roles.commands.ts      # Định nghĩa & handler /role, /role-grant
│           └── booster-roles.job.ts           # Cron job đồng bộ & dọn dẹp role
├── scripts/
│   └── register-commands.ts                   # Tự đọc từ Command Registry để đăng ký lên Discord
├── drizzle.config.ts                          # Cấu hình Drizzle Kit (dialect: turso)
├── .env.example
├── package.json
├── tsconfig.json
└── vercel.json
```

---

## 8. Environment Variables

| Biến môi trường      | Bắt buộc  | Mô tả                                                                         |
| :------------------- | :-------- | :---------------------------------------------------------------------------- |
| `DISCORD_APP_ID`     | Có        | Application ID trong Discord Developer Portal.                                |
| `DISCORD_PUBLIC_KEY` | Có        | Public Key dùng để xác thực chữ ký Ed25519 webhook.                           |
| `DISCORD_BOT_TOKEN`  | Có        | Bot Token dùng gọi Discord REST API v10.                                      |
| `TURSO_DATABASE_URL` | Có        | URL kết nối Turso (`libsql://...` ở production; `file:local.db` ở local dev). |
| `TURSO_AUTH_TOKEN`   | Có (Prod) | Auth token của Turso Database (tự động cấp qua Vercel Marketplace).           |
| `ROLE_GRACE_DAYS`    | Không     | Số ngày giữ role trống sau khi hết Boost trước khi tự xóa hẳn (mặc định `7`). |
| `ERROR_WEBHOOK_URL`  | Không     | Discord Webhook URL nhận cảnh báo khi có lỗi hệ thống runtime.                |

---

## 9. Resource Quotas, Limits & Risk Mitigation

### 9.1 Giới hạn hạ tầng Free Tier

| Nền tảng          | Hạng mục                 | Giới hạn Free Tier                  | Mức tiêu thụ ước tính của Bot              |
| :---------------- | :----------------------- | :---------------------------------- | :----------------------------------------- |
| **Vercel Hobby**  | Invocations              | `1,000,000` / tháng                 | Rất thấp (vài trăm – vài nghìn/tháng)      |
| **Vercel Hobby**  | Active CPU               | `4 giờ` / tháng                     | Rất thấp (không tính lúc chờ `fetch` API)  |
| **Vercel Hobby**  | Provisioned Memory       | `360 GB-hours` / tháng              | ~1–5 GB-hours / tháng                      |
| **Vercel Hobby**  | Function Max Duration    | `300 giây` (5 phút)                 | Lệnh `/role` ~1–3s; Cron ~2–15s            |
| **Vercel Hobby**  | Schedules                | `5,000` runs / tháng (min 15p)      | `~744` runs / tháng (chạy mỗi 1h)          |
| **Turso Starter** | Storage / Reads / Writes | `5 GB` / `500M` / `10M`             | `< 1 MB` / `< 100K` / `< 10K`              |
| **Discord API**   | Interaction Ack / Roles  | Ack `< 3s` · Max `250 roles/server` | Ack `< 200ms` (Type 5) · Tự dọn sau 7 ngày |

### 9.2 Risk Register (Quản trị rủi ro)

| Rủi ro                                                      | Mức độ     | Biện pháp giảm thiểu                                                                                             |
| :---------------------------------------------------------- | :--------- | :--------------------------------------------------------------------------------------------------------------- |
| **Lỗi `The application did not respond` (> 3s)**            | Cao        | Luôn trả về Type `5` (Defer Ephemeral) ngay sau khi verify chữ ký; dồn toàn bộ DB + REST call vào `waitUntil()`. |
| **Lỗi `50013 Missing Permissions` khi sửa/xếp vị trí role** | Cao        | Bắt HTTP `403` từ Discord API và hướng dẫn Admin kéo role của Bot lên trên cùng vùng Booster Role.               |
| **Admin xóa nhầm role của Booster bằng tay**                | Trung bình | Khi Discord trả `404 Unknown Role`, tự xóa `role_id` cũ trong DB và tự tạo lại role mới sạch sẽ.                 |
| **Đụng giới hạn 250 Roles / Server**                        | Trung bình | Cron tự động xóa các role trống quá `ROLE_GRACE_DAYS` (7 ngày) để giải phóng slot.                               |
| **Discord Rate Limit (`429`) khi Cron quét nhiều user**     | Thấp       | Xử lý tuần tự theo lô nhỏ, tôn trọng header `Retry-After` nếu gặp `429`.                                         |

---

## 10. Implementation Roadmap & Verification Plan

### Phase 1: Foundation & Infrastructure

- Khởi tạo repo Bun + Hono + TypeScript.
- Thiết lập Turso Database (qua Vercel Marketplace) và chạy `scripts/init-db.ts` tạo bảng `custom_roles`.
- Tạo wrapper `discord-rest.ts` và hệ thống verify Ed25519.

### Phase 2: Core Commands (`/role` & `/role-grant`)

- Hoàn thiện `scripts/register-commands.ts` để đăng ký `/role` và `/role-grant` (kèm `contexts: [0]` và `default_member_permissions`).
- Triển khai luồng tạo/cập nhật role (tên, `colors` 1 & 2 màu, `icon` base64), tự động xếp vị trí ngay trên `@Server Booster` mặc định (`premium_subscriber`), và kiểm tra đủ 4 lớp quyền.
- Triển khai `/role-grant` cho phép Admin cấp/thu hồi quyền vĩnh viễn hoặc gắn role có sẵn.

### Phase 3: Lifecycle Automation (Vercel Schedule)

- Triển khai `api/schedules/sync-roles.ts` với `handleSchedule` từ `@vercel/schedules`.
- Cấu hình `vercel.json` chạy mỗi giờ (`0 * * * *`) và test toàn bộ logic Detach / Re-attach / Grace Period Delete.

### Phase 4: End-to-End Verification Checklist

1. **Ping Verification:** Lưu URL `/api/interactions` vào Discord Developer Portal thành công (trả Type `1` PONG).
2. **Non-Booster Guard:** Tài khoản thường gọi `/role` → bị từ chối với thông báo Ephemeral.
3. **Create & Customize:** Tài khoản Booster gọi `/role` lần đầu với tên + 1 màu → role được tạo ngay trên `@Server Booster` (hiển thị đúng màu riêng) và gắn cho Booster.
4. **Gradient & Icon Gates:** Test thêm `color2` trên server có/không có `ENHANCED_ROLE_COLORS`; test `icon` PNG/JPEG `<= 256 KB` và từ chối file `> 256 KB`.
5. **Permanent Grant:** Admin chạy `/role-grant` cho tài khoản không boost → tài khoản đó sửa được role bằng `/role` và không bị Cron tháo.
6. **Lifecycle Simulation:** Giả lập `unboosted_at` quá 7 ngày trong DB → chạy Cron → xác nhận role bị xóa trên Discord và record biến mất khỏi Turso.
