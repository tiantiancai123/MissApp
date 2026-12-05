export function releaseGaps(env) {
  const required = [
    "EXPO_PUBLIC_LEGAL_OPERATOR",
    "EXPO_PUBLIC_PRIVACY_EMAIL",
    "EXPO_PUBLIC_DATA_REGION",
    "EXPO_PUBLIC_PRIVACY_POLICY_URL",
    "EXPO_PUBLIC_TERMS_URL",
  ];
  const gaps = required
    .filter((k) => !env[k]?.trim() || /[【】]/.test(env[k]))
    .map((k) => `${k} 未填写`);
  if (
    env.EXPO_PUBLIC_PRIVACY_EMAIL &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.EXPO_PUBLIC_PRIVACY_EMAIL)
  )
    gaps.push("隐私联系邮箱格式无效");
  for (const key of ["EXPO_PUBLIC_PRIVACY_POLICY_URL", "EXPO_PUBLIC_TERMS_URL"])
    if (env[key] && !/^https:\/\//.test(env[key]))
      gaps.push(`${key} 需要公开 HTTPS 页面`);
  for (const key of [
    "MISS_BACKEND_VERIFIED",
    "MISS_ANDROID_PRIVACY_AUDIT",
    "MISS_DATA_PROCESSING_REVIEW",
    "MISS_PRIVATE_IMAGES_VERIFIED",
    "MISS_EMAIL_RECOVERY_VERIFIED",
    "MISS_SOLO_DEVICE_VERIFIED",
  ])
    if (env[key] !== "true") gaps.push(`${key} 尚未完成实际验证`);
  return gaps;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const gaps = releaseGaps(process.env);
  if (gaps.length) {
    console.error("Release blocked:\n" + gaps.map((g) => `- ${g}`).join("\n"));
    process.exitCode = 1;
  } else
    console.log(
      "Release configuration checklist passed; retain device and policy review evidence.",
    );
}
