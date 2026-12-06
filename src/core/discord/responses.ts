import {
  ComponentType,
  MessageFlags,
  SeparatorSpacingSize,
  type APIComponentInContainer,
  type APIMessageTopLevelComponent,
} from "discord-api-types/v10";

export interface InteractionReplyPayload {
  flags: number;
  components: APIMessageTopLevelComponent[];
}

const COLOR_SUCCESS = 0x22c55e;
export const COLOR_INFO = 0x3b82f6;
const COLOR_ERROR = 0xef4444;

/**
 * Wraps a list of Components V2 children inside a styled Container card.
 */
export function containerCard(
  accentColor: number,
  children: APIComponentInContainer[],
): InteractionReplyPayload {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      {
        type: ComponentType.Container,
        accent_color: accentColor,
        components: children,
      },
    ],
  };
}

export interface CardOptions {
  accentColor: number;
  title: string;
  body: string;
  thumbnailUrl?: string;
  footer?: string;
  extraComponents?: APIComponentInContainer[];
}

/**
 * Builds a Discord Components V2 container card with optional thumbnail, footer, and interactive rows.
 */
export function buildContainerCard(options: CardOptions): InteractionReplyPayload {
  const headerBlock: APIComponentInContainer = options.thumbnailUrl
    ? {
        type: ComponentType.Section,
        components: [
          {
            type: ComponentType.TextDisplay,
            content: `### ${options.title}\n${options.body}`,
          },
        ],
        accessory: {
          type: ComponentType.Thumbnail,
          media: { url: options.thumbnailUrl },
        },
      }
    : {
        type: ComponentType.TextDisplay,
        content: `### ${options.title}\n${options.body}`,
      };

  const children: APIComponentInContainer[] = [headerBlock];

  if (options.extraComponents && options.extraComponents.length > 0) {
    children.push({
      type: ComponentType.Separator,
      divider: true,
      spacing: SeparatorSpacingSize.Small,
    });
    children.push(...options.extraComponents);
  }

  if (options.footer) {
    children.push({
      type: ComponentType.Separator,
      divider: false,
      spacing: SeparatorSpacingSize.Small,
    });
    children.push({
      type: ComponentType.TextDisplay,
      content: `-# ${options.footer}`,
    });
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      {
        type: ComponentType.Container,
        accent_color: options.accentColor,
        components: children,
      },
    ],
  };
}

/**
 * Builds a green success Components V2 card.
 */
export function successCard(
  title: string,
  body: string,
  extraComponents?: APIComponentInContainer[],
  footer?: string,
  thumbnailUrl?: string,
): InteractionReplyPayload {
  return buildContainerCard({
    accentColor: COLOR_SUCCESS,
    title,
    body,
    thumbnailUrl,
    extraComponents,
    footer,
  });
}

/**
 * Builds a blue informational Components V2 card.
 */
export function infoCard(
  title: string,
  body: string,
  extraComponents?: APIComponentInContainer[],
  footer?: string,
  thumbnailUrl?: string,
): InteractionReplyPayload {
  return buildContainerCard({
    accentColor: COLOR_INFO,
    title,
    body,
    thumbnailUrl,
    extraComponents,
    footer,
  });
}

/**
 * Builds a red error Components V2 card.
 */
export function errorCard(
  title: string,
  body: string,
  extraComponents?: APIComponentInContainer[],
): InteractionReplyPayload {
  return buildContainerCard({
    accentColor: COLOR_ERROR,
    title,
    body,
    extraComponents,
  });
}
