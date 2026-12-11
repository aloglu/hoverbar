import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import esbuild from "esbuild";
import { Resvg } from "@resvg/resvg-js";
import { generateCrxKeyPem, packCrx3 } from "./crx3.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const MANIFESTS = path.join(ROOT, "manifests");
const DIST = path.join(ROOT, "dist");
const OPTIONS_HTML = path.join(SRC, "options/index.html");
const NEWTAB_HTML = path.join(SRC, "newtab/index.html");
const ICON_SVG = path.join(SRC, "icons/hoverbar.svg");
const PACKAGE_JSON = path.join(ROOT, "package.json");

const CHROME_ICON_SIZES = [16, 32, 48, 128];

const args = new Set(process.argv.slice(2));
const watchMode = args.has("--watch");
const packageMode = args.has("--package");
const signCrxMode = args.has("--sign-crx");
const targetArg = [...args].find((arg) => arg.startsWith("--target="))?.split("=")[1] || "all";
const targets = targetArg === "all" ? ["firefox", "chrome"] : [targetArg];

for (const target of targets) {
  if (!["firefox", "chrome"].includes(target)) {
    console.error(`Unknown target "${target}". Use firefox, chrome, or all.`);
    process.exit(1);
  }
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

function mergeManifests(base, override) {
  const result = structuredClone(base);

  for (const [key, value] of Object.entries(override)) {
    if (key === "permissions" && Array.isArray(value)) {
      result.permissions = [...new Set([...(result.permissions ?? []), ...value])];
    } else if (key === "action" && value && typeof value === "object") {
      result.action = { ...(result.action ?? {}), ...value };
    } else {
      result[key] = value;
    }
  }

  return result;
}

async function renderPngIcon(svgSource, size, outPath) {
  const resvg = new Resvg(svgSource, {
    fitTo: { mode: "width", value: size }
  });
  const pngBuffer = resvg.render().asPng();
  await fs.writeFile(outPath, pngBuffer);
}

async function copyStaticAssets(target, outDir) {
  const [baseManifest, targetManifest, pkg] = await Promise.all([
    readJson(path.join(MANIFESTS, "base.json")),
    readJson(path.join(MANIFESTS, `${target}.json`)),
    readJson(PACKAGE_JSON)
  ]);

  const manifest = mergeManifests(baseManifest, targetManifest);
  manifest.version = pkg.version;

  await fs.mkdir(path.join(outDir, "icons"), { recursive: true });
  await fs.writeFile(
    path.join(outDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );

  const optionsHtml = await fs.readFile(OPTIONS_HTML, "utf8");
  const withView = (view) => optionsHtml.replace(/<html\b([^>]*)>/, `<html$1 data-view="${view}">`);

  await Promise.all([
    fs.copyFile(NEWTAB_HTML, path.join(outDir, "newtab.html")),
    fs.writeFile(path.join(outDir, "popup.html"), withView("popup"), "utf8"),
    fs.writeFile(path.join(outDir, "options.html"), withView("options"), "utf8")
  ]);

  if (target === "firefox") {
    await fs.copyFile(ICON_SVG, path.join(outDir, "icons/hoverbar.svg"));
  } else {
    const svgSource = await fs.readFile(ICON_SVG, "utf8");
    await Promise.all(
      CHROME_ICON_SIZES.map((size) =>
        renderPngIcon(svgSource, size, path.join(outDir, `icons/icon-${size}.png`))
      )
    );
  }
}

async function zipDirectory(sourceDir, outFile) {
  await fs.rm(outFile, { force: true });
  const script = [
    "import os, sys, zipfile",
    "src, dst = sys.argv[1], sys.argv[2]",
    "with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zf:",
    "    for root, _, files in os.walk(src):",
    "        for name in sorted(files):",
    "            full = os.path.join(root, name)",
    "            rel = os.path.relpath(full, src)",
    "            zf.write(full, rel)"
  ].join("\n");

  await execFileAsync("python3", ["-c", script, sourceDir, outFile]);
}

function createBuildOptions(target, outDir) {
  return {
    entryPoints: {
      background: path.join(SRC, "background/index.js"),
      "content-script": path.join(SRC, "content/index.js"),
      newtab: path.join(SRC, "newtab/index.js"),
      options: path.join(SRC, "options/index.js"),
      overlay: path.join(SRC, "content/overlay.css"),
      "newtab-css": path.join(SRC, "newtab/newtab.css"),
      "options-css": path.join(SRC, "options/options.css")
    },
    entryNames: "[name]",
    bundle: true,
    outdir: outDir,
    format: "iife",
    target: target === "firefox" ? ["firefox121"] : ["chrome116"],
    define: {
      __HOVERBAR_TARGET__: JSON.stringify(target)
    },
    logLevel: "info",
    plugins: [
      {
        name: "hoverbar-assets",
        setup(build) {
          build.onResolve({ filter: /[\\/]options[\\/]index\.js$/ }, (args) => {
            if (args.kind === "entry-point") {
              return {
                path: args.path,
                watchFiles: [
                  OPTIONS_HTML,
                  NEWTAB_HTML,
                  ICON_SVG,
                  PACKAGE_JSON,
                  path.join(MANIFESTS, "base.json"),
                  path.join(MANIFESTS, `${target}.json`)
                ]
              };
            }
          });

          build.onEnd(async (result) => {
            if (result.errors.length > 0) {
              return;
            }
            // Rename CSS outputs cleanly without colliding with JS entry names
            await Promise.all([
              fs.rename(path.join(outDir, "newtab-css.css"), path.join(outDir, "newtab.css")).catch(() => {}),
              fs.rename(path.join(outDir, "options-css.css"), path.join(outDir, "options.css")).catch(() => {})
            ]);
            await copyStaticAssets(target, outDir);
            console.log(`[hoverbar] built ${target} -> ${path.relative(ROOT, outDir)}`);
          });
        }
      }
    ]
  };
}

async function run() {
  await fs.mkdir(DIST, { recursive: true });

  if (watchMode) {
    const contexts = [];
    for (const target of targets) {
      const outDir = path.join(DIST, target);
      await fs.mkdir(outDir, { recursive: true });
      const ctx = await esbuild.context(createBuildOptions(target, outDir));
      await ctx.watch();
      contexts.push(ctx);
      console.log(`[hoverbar] watching ${target}...`);
    }
    return;
  }

  for (const target of targets) {
    const outDir = path.join(DIST, target);
    await fs.rm(outDir, { recursive: true, force: true });
    await fs.mkdir(outDir, { recursive: true });
    await esbuild.build(createBuildOptions(target, outDir));

    if (packageMode) {
      const ext = target === "firefox" ? "xpi" : "zip";
      const archivePath = path.join(DIST, `hoverbar-${target}.${ext}`);
      await zipDirectory(outDir, archivePath);
      console.log(`[hoverbar] packaged ${path.relative(ROOT, archivePath)}`);

      if (target === "chrome") {
        await maybeSignCrx(archivePath);
      }
    }
  }
}

async function maybeSignCrx(zipPath) {
  const keyPath = process.env.CRX_KEY_PATH
    ? path.resolve(ROOT, process.env.CRX_KEY_PATH)
    : path.join(ROOT, "hoverbar.pem");

  let privateKeyPem = null;
  try {
    privateKeyPem = await fs.readFile(keyPath, "utf8");
  } catch {
    if (!signCrxMode) {
      return;
    }
    privateKeyPem = generateCrxKeyPem();
    await fs.writeFile(keyPath, privateKeyPem, { mode: 0o600 });
    console.log(`[hoverbar] generated new CRX signing key -> ${path.relative(ROOT, keyPath)} (keep private!)`);
  }

  const zipBuffer = await fs.readFile(zipPath);
  const { crxBuffer, extensionId } = packCrx3(zipBuffer, privateKeyPem);
  const crxPath = path.join(DIST, "hoverbar-chrome.crx");
  await fs.writeFile(crxPath, crxBuffer);
  console.log(`[hoverbar] signed ${path.relative(ROOT, crxPath)} (id: ${extensionId})`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
