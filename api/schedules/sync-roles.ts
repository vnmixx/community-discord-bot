import { handleSchedule } from "@vercel/schedules";
import { createLogger } from "../../src/core/logger/logger.ts";
import { runCustomRolesSync } from "../../src/modules/booster-roles/booster-roles.job.ts";

const log = createLogger("schedule");

export const POST = handleSchedule(async (metadata) => {
  log.info("Starting scheduled role sync", {
    name: metadata.name,
    executionId: metadata.executionId,
    scheduledAt: metadata.scheduledAt.toISOString(),
  });
  const summary = await runCustomRolesSync();
  log.info("Completed scheduled role sync", { name: metadata.name, ...summary });
});
