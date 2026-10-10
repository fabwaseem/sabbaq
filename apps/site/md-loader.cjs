/** Inlines a markdown file as an ES module string so the server never reads it from disk. */
module.exports = function markdownRaw(source) {
  return `export default ${JSON.stringify(String(source))};\n`;
};
