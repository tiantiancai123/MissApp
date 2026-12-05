import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source = fs.readFileSync(
  new URL("../src/privacy/documents.ts", import.meta.url),
  "utf8",
);
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const context = {
  exports: {},
  process: { env: process.env },
  require: (name) => {
    if (name === "expo-constants") return { default: { expoConfig: { extra: {} } } };
    throw new Error(`Unexpected document dependency: ${name}`);
  },
};
vm.runInNewContext(javascript, context);
const { documents, legalReady, LEGAL_VERSION } = context.exports;
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
fs.mkdirSync("public/legal", { recursive: true });
for (const [key, doc] of Object.entries(documents)) {
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Miss · ${escape(doc.title)}</title><style>body{max-width:760px;margin:40px auto;padding:24px;background:#fcf8f4;color:#4d3326;font-family:system-ui;line-height:1.9}a{color:#a95726}aside{padding:16px;background:#ffeddb;border-radius:12px}h2{font-size:20px;margin-top:28px}</style><nav><a href="privacy.html">隐私政策</a> · <a href="terms.html">用户协议</a> · <a href="permissions.html">权限与第三方清单</a></nav><h1>${escape(doc.title)}</h1><p>版本 ${LEGAL_VERSION}</p>${legalReady ? "" : "<aside>待补全运营信息的审核草稿，禁止作为正式政策上线。</aside>"}${doc.sections.map(([title, body]) => `<section><h2>${escape(title)}</h2><p>${escape(body)}</p></section>`).join("")}</html>`;
  fs.writeFileSync(`public/legal/${key}.html`, html);
}
console.log(
  legalReady
    ? "Legal pages generated."
    : "Legal draft generated. Operator/contact/data region must be supplied before release.",
);
