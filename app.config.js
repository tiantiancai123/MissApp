// Expo SDK 48: explicitly embed only public legal metadata into the app manifest.
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    legal: {
      operator: process.env.EXPO_PUBLIC_LEGAL_OPERATOR || "",
      contact: process.env.EXPO_PUBLIC_PRIVACY_EMAIL || "",
      region: process.env.EXPO_PUBLIC_DATA_REGION || "",
    },
  },
});
