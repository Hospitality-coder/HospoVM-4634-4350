import { getTableColumns } from "drizzle-orm";
import { profiles } from "../database/schema";

// Keep the legacy column in the schema, but do not fetch it with staff profiles.
export const { phone: _legacyPhone, ...profileColumns } = getTableColumns(profiles);
