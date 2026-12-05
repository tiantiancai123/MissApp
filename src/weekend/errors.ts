type ServiceError = { code?: string; message?: string };

export function weekendError(error: unknown): string {
  const value = error as ServiceError | null;
  const message = typeof error === "string" ? error : value?.message || "";
  if (
    ["PGRST205", "PGRST202", "42P01", "42703", "PGRST204"].includes(
      value?.code || "",
    ) ||
    /schema cache|relation .* does not exist|column .* does not exist/i.test(
      message,
    )
  ) {
    return "周末服务尚未完成更新，暂时无法使用此功能。请稍后重试；已有数据不会因此丢失。";
  }
  if (/未知 action|unknown action/i.test(message)) {
    return "路线服务尚未完成更新，暂时无法查询。请稍后重试。";
  }
  if (/timeout|timed out|abort/i.test(message)) {
    return "查询超时，请检查网络后重试，或换一个地点。";
  }
  if (/failed to fetch|network request failed|failed to send/i.test(message)) {
    return "暂时连接不上服务，请检查网络后重试。";
  }
  return message || "暂时无法完成操作，请稍后重试。";
}
