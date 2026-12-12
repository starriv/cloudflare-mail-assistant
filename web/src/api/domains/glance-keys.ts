export const glanceKeys = {
  all: ["glance"] as const,
  detail: () => [...glanceKeys.all, "detail"] as const,
  refresh: () => [...glanceKeys.all, "refresh"] as const,
};
