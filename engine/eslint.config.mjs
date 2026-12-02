import { config } from "@remotion/eslint-config-flat";

export default [
  ...config,
  {
    // The control panel is a normal web app, not a video composition: native
    // <video>/<img> tags are correct there (thumbnails, downloads).
    files: ["panel/**"],
    rules: { "@remotion/warn-native-media-tag": "off" },
  },
];
