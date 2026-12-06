import {
  ButtonStyle,
  ComponentType,
  SeparatorSpacingSize,
  TextInputStyle,
  type APIComponentInContainer,
  type APIModalInteractionResponseCallbackData,
} from "discord-api-types/v10";
import {
  COLOR_INFO,
  containerCard,
  type InteractionReplyPayload,
} from "../../core/discord/responses.js";
import type { GuildRoleWithColors } from "../../core/discord/rest.js";
import { formatHexColor } from "../../core/utils/validators.js";
import type { CustomRoleType } from "./booster-roles.repo.js";
import {
  getRoleIconUrl,
  ROLE_EDIT_MODAL_ID,
  ROLE_PANEL_PREFIX,
  ROLE_TYPE_LABELS,
  type ClearTarget,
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

function memberSection(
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

/**
 * Builds the navigation action row shown on member role result cards.
 */
export function memberResultActionsRow(): APIComponentInContainer {
  return {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Primary,
        label: "Chỉnh sửa tiếp",
        custom_id: `${ROLE_PANEL_PREFIX}edit_open`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Xóa thuộc tính",
        custom_id: `${ROLE_PANEL_PREFIX}clear_open`,
      },
      {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại",
        custom_id: `${ROLE_PANEL_PREFIX}home`,
      },
    ],
  };
}

/**
 * Builds the main /role panel for a member, adapting to whether they have created a role yet.
 */
export function buildMemberPanelCard(input: {
  role?: GuildRoleWithColors;
  roleType: CustomRoleType;
}): InteractionReplyPayload {
  const { role, roleType } = input;
  const typeLabel = ROLE_TYPE_LABELS[roleType];

  if (!role) {
    return containerCard(COLOR_INFO, [
      {
        type: ComponentType.TextDisplay,
        content: [
          "### Chưa có vai trò riêng",
          `-# Loại: ${typeLabel}`,
          "Bạn chưa tạo vai trò riêng trên máy chủ. Bấm nút bên dưới để tạo mới.",
        ].join("\n"),
      },
      DIVIDER_LINE,
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Success,
            label: "Tạo vai trò riêng",
            custom_id: `${ROLE_PANEL_PREFIX}edit_open`,
          },
        ],
      },
    ]);
  }

  const primary = role.colors?.primary_color ?? role.color;
  const secondary = role.colors?.secondary_color ?? null;
  const colorText =
    primary === 0
      ? "Mặc định"
      : secondary !== null
        ? `${formatHexColor(primary)} → ${formatHexColor(secondary)}, 2 màu`
        : formatHexColor(primary);

  const infoContent = [
    "### Vai trò riêng của bạn",
    `-# Loại: ${typeLabel}`,
    `• **Vai trò:** <@&${role.id}>`,
    `• **Màu sắc:** ${colorText}`,
  ].join("\n");

  const thumbnailUrl = getRoleIconUrl(role);
  const headerBlock: APIComponentInContainer = thumbnailUrl
    ? {
        type: ComponentType.Section,
        components: [{ type: ComponentType.TextDisplay, content: infoContent }],
        accessory: {
          type: ComponentType.Thumbnail,
          media: { url: thumbnailUrl },
        },
      }
    : {
        type: ComponentType.TextDisplay,
        content: infoContent,
      };

  return containerCard(COLOR_INFO, [
    headerBlock,
    DIVIDER_LINE,
    memberSection(
      "Chỉnh sửa vai trò",
      "Đổi tên, mã màu hoặc ảnh biểu tượng của vai trò",
      "Chỉnh sửa",
      ButtonStyle.Primary,
      `${ROLE_PANEL_PREFIX}edit_open`,
    ),
    SUBTLE_DIVIDER,
    memberSection(
      "Xóa thuộc tính",
      "Đưa màu sắc hoặc ảnh biểu tượng về mặc định",
      "Xóa thuộc tính",
      ButtonStyle.Secondary,
      `${ROLE_PANEL_PREFIX}clear_open`,
    ),
  ]);
}

/**
 * Builds the flat clear-attributes selection card matching the admin panel layout.
 */
export function buildMemberClearCard(): InteractionReplyPayload {
  const clearOptions: {
    title: string;
    description: string;
    buttonLabel: string;
    style: InteractiveButtonStyle;
    target: ClearTarget;
  }[] = [
    {
      title: "Xóa màu phụ",
      description: "Chỉ giữ lại màu chính hiện tại",
      buttonLabel: "Xóa màu phụ",
      style: ButtonStyle.Secondary,
      target: "secondary_color",
    },
    {
      title: "Xóa toàn bộ màu",
      description: "Đưa màu vai trò về mặc định",
      buttonLabel: "Xóa màu",
      style: ButtonStyle.Secondary,
      target: "colors",
    },
    {
      title: "Xóa ảnh biểu tượng",
      description: "Gỡ ảnh biểu tượng khỏi vai trò",
      buttonLabel: "Xóa biểu tượng",
      style: ButtonStyle.Secondary,
      target: "icon",
    },
    {
      title: "Xóa tất cả",
      description: "Xóa cả màu sắc và ảnh biểu tượng",
      buttonLabel: "Xóa tất cả",
      style: ButtonStyle.Danger,
      target: "all",
    },
  ];

  const sectionBlocks: APIComponentInContainer[] = [];
  clearOptions.forEach((opt, index) => {
    if (index > 0) {
      sectionBlocks.push(SUBTLE_DIVIDER);
    }
    sectionBlocks.push(
      memberSection(
        opt.title,
        opt.description,
        opt.buttonLabel,
        opt.style,
        `${ROLE_PANEL_PREFIX}clear:${opt.target}`,
      ),
    );
  });

  return containerCard(COLOR_INFO, [
    {
      type: ComponentType.Section,
      components: [
        {
          type: ComponentType.TextDisplay,
          content: "### Xóa thuộc tính vai trò\n-# Chọn phần muốn đưa về mặc định.",
        },
      ],
      accessory: {
        type: ComponentType.Button,
        style: ButtonStyle.Secondary,
        label: "Quay lại",
        custom_id: `${ROLE_PANEL_PREFIX}home`,
      },
    },
    DIVIDER_LINE,
    ...sectionBlocks,
  ]);
}

/**
 * Builds the modal dialog for creating or editing a member's custom role, pre-filled with current values.
 */
export function buildMemberEditModal(
  existingRole?: GuildRoleWithColors,
): APIModalInteractionResponseCallbackData {
  const primary = existingRole ? (existingRole.colors?.primary_color ?? existingRole.color) : 0;
  const secondary = existingRole ? (existingRole.colors?.secondary_color ?? null) : null;

  return {
    custom_id: ROLE_EDIT_MODAL_ID,
    title: existingRole ? "Chỉnh sửa vai trò riêng" : "Tạo vai trò riêng",
    components: [
      {
        type: ComponentType.Label,
        label: "Tên vai trò",
        component: {
          type: ComponentType.TextInput,
          custom_id: "name",
          style: TextInputStyle.Short,
          required: false,
          max_length: 100,
          placeholder: "Nhập tên vai trò...",
          ...(existingRole?.name ? { value: existingRole.name } : {}),
        },
      },
      {
        type: ComponentType.Label,
        label: "Mã màu chính",
        component: {
          type: ComponentType.TextInput,
          custom_id: "color1",
          style: TextInputStyle.Short,
          required: false,
          max_length: 7,
          placeholder: "Ví dụ: #ff5500",
          ...(primary !== 0 ? { value: formatHexColor(primary) } : {}),
        },
      },
      {
        type: ComponentType.Label,
        label: "Mã màu phụ",
        description: "Để trống nếu chỉ dùng 1 màu",
        component: {
          type: ComponentType.TextInput,
          custom_id: "color2",
          style: TextInputStyle.Short,
          required: false,
          max_length: 7,
          placeholder: "Ví dụ: #00ff00",
          ...(secondary !== null ? { value: formatHexColor(secondary) } : {}),
        },
      },
      {
        type: ComponentType.Label,
        label: "Ảnh biểu tượng",
        description: "PNG, JPG hoặc WebP, tối đa 256KB",
        component: {
          type: ComponentType.FileUpload,
          custom_id: "icon",
          min_values: 0,
          max_values: 1,
          required: false,
        },
      },
    ],
  };
}
