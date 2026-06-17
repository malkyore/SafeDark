// web-ext configuration.
//
// Keep manual test fixtures (and this config file itself) out of the lint scan
// and the built/signed .xpi — only the actual extension files should ship to AMO.
// Applies to `web-ext lint`, `web-ext build`, and `web-ext sign`.
module.exports = {
  ignoreFiles: ["test/**", "web-ext-config.cjs", "*.md", ".amo-upload-uuid"],
};
