import {
  ButtonStyle,
  ComponentType,
  SelectMenuDefaultValueType,
  SeparatorSpacingSize,
  type APIComponentInContainer,
  type APIGuildMember,
} from "discord-api-types/v10";
import {
  COLOR_INFO,
  containerCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import type { GuildRoleWithColors } from "../../core/discord/rest.js";
import type { CustomRoleRecord, CustomRoleType, RoleListFilter } from "./booster-roles.repo.js";
import {
  ADMIN_PANEL_PREFIX,
  assertAdmin,
  formatItemStatus,
  LIST_COMPONENT_PREFIX,
  LIST_PAGE_SIZE,
  ROLE_TYPE_LABELS,
  type InteractiveButtonStyle,
} from "./booster-roles.shared.js";

const DIVIDER_LINE: APIComponentInContainer = {
  type: ComponentType.Separator,
  divider: true,
  spacing: SeparatorSpacingSize.Small,
};

const SUBTLE_DIVIDER: APIComponentInContainer = {
  type: ComponentType.Separator,
  divider: false,
  spacing: SeparatorSpacingSize.Small,
};

function panelSection(
  title: string,
  description: string,
  buttonLabel: string,
  buttonStyle: InteractiveButtonStyle,
  customId: string,
): APIComponentInContainer {
  return {
    type: ComponentType.Section,
    components: [
      {
        type: ComponentType.TextDisplay,
        content: `**${title}**\n-# ${description}`,
      },
    ],
    accessory: {
      type: ComponentType.Button,
      style: buttonStyle,
      label: buttonLabel,
      custom_id: customId,
    },
  };
}

function panelHeaderSection(
  title: string,
  subtitle: string,
  backLabel = "Quay lại",
  backCustomId = `${ADMIN_PANEL_PREFIX}home`,
): APIComponentInContainer {
  return {
    type: ComponentType.Section,
    components: [
      {
        type: ComponentType.TextDisplay,
        content: `### ${title}\n-# ${subtitle}`,
      },
    ],
    accessory: {
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label: backLabel,
      custom_id: backCustomId,
    },
  };
}

/**
 * Builds the action row shown at the bottom of admin operation results.
 */
export function adminResultActionsRow(
  repeatLabel: string,
  repeatAction: string,
  repeatStyle: InteractiveButtonStyle = ButtonStyle.Primary,
): APIComponentInContainer {
  return {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: repeatStyle,
        label: repeatLabel,
        custom_id: `${ADMIN_PANEL_PREFIX}${repeatAction}`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Danh sách",
        custom_id: `${ADMIN_PANEL_PREFIX}list`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại",
        custom_id: `${ADMIN_PANEL_PREFIX}home`,
      },
    ],
  };
}

/**
 * Builds the main /role-admin control panel using Components V2 sections with button accessories.
 */
export function getRoleAdminPanel(invokerPermissions: string | undefined): InteractionReplyPayload {
  assertAdmin(invokerPermissions);

  return containerCard(COLOR_INFO, [
    {
      type: ComponentType.TextDisplay,
      content:
        "### Bảng quản trị vai trò riêng\n-# Chọn thao tác bên dưới để quản lý vai trò Booster và Vĩnh viễn.",
    },
    DIVIDER_LINE,
    panelSection(
      "Thêm vai trò vĩnh viễn",
      "Cho phép thành viên giữ vai trò riêng không phụ thuộc Boost",
      "Thêm vai trò",
      ButtonStyle.Success,
      `${ADMIN_PANEL_PREFIX}grant_open`,
    ),
    SUBTLE_DIVIDER,
    panelSection(
      "Gỡ vai trò vĩnh viễn",
      "Thu hồi vai trò riêng vĩnh viễn và dọn dẹp nếu hết Boost",
      "Gỡ vai trò",
      ButtonStyle.Danger,
      `${ADMIN_PANEL_PREFIX}revoke_open`,
    ),
    SUBTLE_DIVIDER,
    panelSection(
      "Danh sách vai trò riêng",
      "Xem toàn bộ thành viên Booster và Vĩnh viễn kèm trạng thái",
      "Danh sách",
      ButtonStyle.Primary,
      `${ADMIN_PANEL_PREFIX}list`,
    ),
    SUBTLE_DIVIDER,
    panelSection(
      "Đồng bộ và Dọn dẹp",
      "Kiểm tra ngay thành viên hết Boost để tháo hoặc xóa vai trò",
      "Đồng bộ",
      ButtonStyle.Secondary,
      `${ADMIN_PANEL_PREFIX}sync`,
    ),
  ]);
}

/**
 * Builds the interactive grant-permanent-role view using User and Role select menus.
 */
export function buildGrantPanelCard(
  invokerPermissions: string | undefined,
  userId?: string,
  roleId?: string,
): InteractionReplyPayload {
  assertAdmin(invokerPermissions);

  const safeUser = userId ?? "none";
  const safeRole = roleId ?? "none";

  return containerCard(COLOR_INFO, [
    panelHeaderSection(
      "Thêm vai trò vĩnh viễn",
      "Thành viên được cấp có thể dùng /role edit không cần Boost.",
    ),
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: [
        `• **Thành viên:** ${userId ? `<@${userId}>` : "_Chưa chọn_"}`,
        `• **Vai trò liên kết:** ${roleId ? `<@&${roleId}>` : "_Để thành viên tự tạo mới_"}`,
      ].join("\n"),
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.UserSelect,
          custom_id: `${ADMIN_PANEL_PREFIX}grant_user:${safeRole}`,
          placeholder: "Chọn thành viên cần thêm...",
          min_values: 1,
          max_values: 1,
          ...(userId
            ? { default_values: [{ id: userId, type: SelectMenuDefaultValueType.User }] }
            : {}),
        },
      ],
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.RoleSelect,
          custom_id: `${ADMIN_PANEL_PREFIX}grant_role:${safeUser}`,
          placeholder: "Chọn vai trò có sẵn, bỏ trống nếu để tự tạo...",
          min_values: 0,
          max_values: 1,
          ...(roleId
            ? { default_values: [{ id: roleId, type: SelectMenuDefaultValueType.Role }] }
            : {}),
        },
      ],
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Success,
          label: "Xác nhận thêm",
          custom_id: `${ADMIN_PANEL_PREFIX}grant_confirm:${safeUser}:${safeRole}`,
          disabled: !userId,
        },
        ...(roleId
          ? [
              {
                type: ComponentType.Button as const,
                style: ButtonStyle.Secondary as const,
                label: "Bỏ chọn vai trò",
                custom_id: `${ADMIN_PANEL_PREFIX}grant_clear_role:${safeUser}`,
              },
            ]
          : []),
      ],
    },
  ]);
}

/**
 * Builds the interactive revoke-permanent-role view using a User select menu.
 */
export function buildRevokePanelCard(
  invokerPermissions: string | undefined,
  userId?: string,
): InteractionReplyPayload {
  assertAdmin(invokerPermissions);

  const safeUser = userId ?? "none";

  return containerCard(COLOR_INFO, [
    panelHeaderSection(
      "Gỡ vai trò vĩnh viễn",
      "Nếu thành viên không còn Boost, vai trò sẽ bị tháo và dọn sau thời gian chờ.",
    ),
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content: `• **Thành viên cần gỡ:** ${userId ? `<@${userId}>` : "_Chưa chọn_"}`,
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.UserSelect,
          custom_id: `${ADMIN_PANEL_PREFIX}revoke_user`,
          placeholder: "Chọn thành viên cần gỡ...",
          min_values: 1,
          max_values: 1,
          ...(userId
            ? { default_values: [{ id: userId, type: SelectMenuDefaultValueType.User }] }
            : {}),
        },
      ],
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Danger,
          label: "Xác nhận gỡ",
          custom_id: `${ADMIN_PANEL_PREFIX}revoke_confirm:${safeUser}`,
          disabled: !userId,
        },
      ],
    },
  ]);
}

function buildListFilterRow(filter: RoleListFilter): APIComponentInContainer {
  const buttons: { label: string; value: RoleListFilter }[] = [
    { label: "Tất cả", value: "all" },
    { label: "Booster", value: "booster" },
    { label: "Vĩnh viễn", value: "permanent" },
  ];

  return {
    type: ComponentType.ActionRow,
    components: buttons.map((btn) => ({
      type: ComponentType.Button,
      style: filter === btn.value ? ButtonStyle.Primary : ButtonStyle.Secondary,
      label: btn.label,
      custom_id: `${LIST_COMPONENT_PREFIX}${btn.value}:1:filter`,
    })),
  };
}

function buildListNavRow(
  filter: RoleListFilter,
  page: number,
  totalPages: number,
): APIComponentInContainer {
  return {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Trước",
        custom_id: `${LIST_COMPONENT_PREFIX}${filter}:${Math.max(1, page - 1)}:prev`,
        disabled: page <= 1,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: `Trang ${page}/${totalPages}`,
        custom_id: `${LIST_COMPONENT_PREFIX}noop`,
        disabled: true,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Sau",
        custom_id: `${LIST_COMPONENT_PREFIX}${filter}:${Math.min(totalPages, page + 1)}:next`,
        disabled: page >= totalPages,
      },
    ],
  };
}

export interface ListCardRenderInput {
  filter: RoleListFilter;
  page: number;
  totalPages: number;
  total: number;
  items: CustomRoleRecord[];
  guildRoleMap: Map<string, GuildRoleWithColors>;
  guildMembers: (APIGuildMember | null)[];
  now: number;
  graceMs: number;
}

/**
 * Renders the paginated custom roles list with filter buttons and member selector.
 */
export function buildListRolesCard(input: ListCardRenderInput): InteractionReplyPayload {
  const listTitle =
    input.filter === "all"
      ? "Danh sách vai trò riêng"
      : `Danh sách vai trò riêng — ${ROLE_TYPE_LABELS[input.filter]}`;

  const header = panelHeaderSection(
    listTitle,
    `Trang ${input.page}/${input.totalPages} • Tổng: ${input.total} vai trò`,
  );
  const filterRow = buildListFilterRow(input.filter);
  const navRow = buildListNavRow(input.filter, input.page, input.totalPages);

  if (input.items.length === 0) {
    return containerCard(COLOR_INFO, [
      header,
      filterRow,
      DIVIDER_LINE,
      {
        type: ComponentType.TextDisplay,
        content: "_Chưa có dữ liệu vai trò riêng nào khớp với bộ lọc hiện tại._",
      },
      DIVIDER_LINE,
      navRow,
    ]);
  }

  const itemBlocks: APIComponentInContainer[] = [];
  const selectOptions = input.items.map((record, index) => {
    if (index > 0) {
      itemBlocks.push(SUBTLE_DIVIDER);
    }
    const order = (input.page - 1) * LIST_PAGE_SIZE + index + 1;
    const typeLabel = ROLE_TYPE_LABELS[record.type];
    const roleMention = record.roleId ? `<@&${record.roleId}>` : "_Chưa tạo_";
    const statusText = formatItemStatus(record, input.guildRoleMap, input.now, input.graceMs);

    itemBlocks.push({
      type: ComponentType.TextDisplay,
      content: `**${order}.** <@${record.userId}> — ${roleMention}\n-# ${typeLabel} · ${statusText}`,
    });

    const member = input.guildMembers[index];
    const displayName =
      member?.nick ??
      member?.user.global_name ??
      member?.user.username ??
      "Thành viên đã rời máy chủ";
    const liveRoleName = record.roleId ? input.guildRoleMap.get(record.roleId)?.name : undefined;

    return {
      label: `${order}. ${displayName}`.slice(0, 100),
      value: record.userId,
      description: `${typeLabel} • ${liveRoleName ?? "Chưa tạo vai trò"}`.slice(0, 100),
    };
  });

  const memberSelectRow: APIComponentInContainer = {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.StringSelect,
        custom_id: `${LIST_COMPONENT_PREFIX}${input.filter}:${input.page}:select`,
        placeholder: "Chọn thành viên để xem chi tiết hoặc chỉnh sửa...",
        min_values: 1,
        max_values: 1,
        options: selectOptions,
      },
    ],
  };

  return containerCard(COLOR_INFO, [
    header,
    filterRow,
    DIVIDER_LINE,
    ...itemBlocks,
    DIVIDER_LINE,
    memberSelectRow,
    navRow,
  ]);
}

export interface MemberDetailRenderInput {
  record: CustomRoleRecord;
  isBoosting: boolean;
  hasMember: boolean;
  guildRoleMap: Map<string, GuildRoleWithColors>;
  returnFilter: RoleListFilter;
  returnPage: number;
  now: number;
  graceMs: number;
}

/**
 * Renders the member detail card with context-aware permanent grant/revoke action buttons.
 */
export function buildMemberDetailCard(input: MemberDetailRenderInput): InteractionReplyPayload {
  const { record, isBoosting, hasMember } = input;
  const roleMention = record.roleId ? `<@&${record.roleId}>` : "_Chưa tạo_";
  const statusText = formatItemStatus(record, input.guildRoleMap, input.now, input.graceMs);
  const boostStatus = hasMember ? (isBoosting ? "Đang Boost" : "Không Boost") : "Đã rời máy chủ";
  const nextType: CustomRoleType = record.type === "permanent" ? "booster" : "permanent";

  let actionButtonLabel: string;
  let actionButtonStyle: InteractiveButtonStyle;
  let hintText: string;

  if (record.type === "permanent") {
    actionButtonStyle = ButtonStyle.Danger;
    if (isBoosting) {
      actionButtonLabel = "Gỡ vĩnh viễn";
      hintText = "\n-# Thành viên đang Boost nên vẫn giữ vai trò theo diện Booster sau khi gỡ.";
    } else {
      actionButtonLabel = "Gỡ và tháo vai trò";
      hintText =
        "\n-# Thành viên không Boost nên vai trò sẽ bị tháo ngay và tự xóa sau thời gian chờ.";
    }
  } else {
    actionButtonStyle = ButtonStyle.Success;
    if (isBoosting) {
      actionButtonLabel = "Cấp vĩnh viễn";
      hintText = "\n-# Thành viên sẽ giữ vai trò kể cả khi ngừng Boost máy chủ.";
    } else {
      actionButtonLabel = "Khôi phục vĩnh viễn";
      hintText = "\n-# Cấp vĩnh viễn và gắn lại vai trò ngay cho thành viên.";
    }
  }

  return containerCard(COLOR_INFO, [
    panelHeaderSection(
      "Chi tiết vai trò thành viên",
      "Quản lý trạng thái vĩnh viễn của thành viên.",
      "Quay lại danh sách",
      `${LIST_COMPONENT_PREFIX}${input.returnFilter}:${input.returnPage}:page`,
    ),
    DIVIDER_LINE,
    {
      type: ComponentType.TextDisplay,
      content:
        [
          `• **Thành viên:** <@${record.userId}>`,
          `• **Vai trò:** ${roleMention}`,
          `• **Loại hiện tại:** ${ROLE_TYPE_LABELS[record.type]}`,
          `• **Boost máy chủ:** ${boostStatus}`,
          `• **Trạng thái:** ${statusText}`,
        ].join("\n") + hintText,
    },
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: actionButtonStyle,
          label: actionButtonLabel,
          custom_id: `${ADMIN_PANEL_PREFIX}set_type:${record.userId}:${nextType}:${input.returnFilter}:${input.returnPage}`,
        },
      ],
    },
  ]);
}
