// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const getTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = getTransformOptions ? await getTransformOptions(...args) : {};
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};
module.exports = config;
