import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inspectHostingBuild } from "./prepareHosting.mjs";

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hosting-hygiene-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ["index.html", "agenda.html", "sw.js", "firebase-messaging-sw.js"]) fs.writeFileSync(path.join(dir, file), "synthetic");
  fs.writeFileSync(path.join(dir, "version.json"), JSON.stringify({ buildId: "expected" }));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "assets/index-demo.js"), "synthetic");
  return dir;
}
test("root and nested DS_Store are removed and never enter stable deployable manifest", t => {
  const dir = fixture(t);
  for (const file of [".DS_Store", "assets/.DS_Store"]) fs.writeFileSync(path.join(dir, file), "Finder");
  const manifest = inspectHostingBuild(dir, "expected", []);
  assert.equal(manifest.some(entry => entry.file.includes("DS_Store")), false);
  assert.equal(fs.existsSync(path.join(dir, ".DS_Store")), false);
  assert.deepEqual(inspectHostingBuild(dir, "expected", []), manifest);
});
test("release verification ignores Finder metadata without mutating a reviewed asset directory", t => {
  const dir = fixture(t);
  const finder = path.join(dir, "assets/.DS_Store");
  fs.writeFileSync(finder, "Finder");
  const files = inspectHostingBuild(dir, "expected", [], undefined, { removeFinderMetadata: false });
  assert.equal(files.some(entry => entry.file.includes("DS_Store")), false);
  assert.equal(fs.readFileSync(finder, "utf8"), "Finder");
});
test("unexpected temporary or harness files fail closed", t => {
  const dir = fixture(t);
  for (const file of ["upload.tmp", "test.html", "assets/.hidden"]) {
    fs.writeFileSync(path.join(dir, file), "unexpected");
    assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected|artifact/);
    fs.unlinkSync(path.join(dir, file));
  }
});
test("only the declared, byte-verified Inter asset may enter the manifest", t => {
  const dir = fixture(t);
  const file = "assets/inter-latin-wght-normal-Dx4kXJAl.woff2";
  const css = path.join(dir, "assets/index-demo.css");
  fs.copyFileSync(new URL("../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", import.meta.url), path.join(dir, file));
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected|undeclared/);
  fs.writeFileSync(css, `@font-face{src:url(/${file}) format("woff2")}`);
  assert.deepEqual(inspectHostingBuild(dir, "expected", []).find(entry => entry.file === file), {
    file, sha256: "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62",
  });
  fs.appendFileSync(path.join(dir, file), "changed");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /hash/);
  fs.unlinkSync(path.join(dir, file));
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Missing/);
  const other = file.replace("Dx4kXJAl", "different");
  fs.writeFileSync(css, `@font-face{src:url(/${other}) format("woff2")}`);
  fs.writeFileSync(path.join(dir, other), "unexpected");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected/);
});
test("code-split chunks enter the manifest only when a reviewed script names them", t => {
  const dir = fixture(t);
  const write = (file, body) => fs.writeFileSync(path.join(dir, "assets", file), body);
  write("index-demo.js", 'import("./ManagerRoot-a1B2c3D4.js")');
  write("ManagerRoot-a1B2c3D4.js", 'import "./shared-e5F6g7H8.js"');
  write("shared-e5F6g7H8.js", "synthetic");
  const files = inspectHostingBuild(dir, "expected", []).map(entry => entry.file);
  assert.ok(files.includes("assets/ManagerRoot-a1B2c3D4.js") && files.includes("assets/shared-e5F6g7H8.js"));
  write("stray-a1B2c3D4.js", "synthetic");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/stray-a1B2c3D4\.js/);
  fs.unlinkSync(path.join(dir, "assets/stray-a1B2c3D4.js"));
  // A chunk named only by an unreviewed script stays outside the manifest too.
  write("orphan-a1B2c3D4.js", 'import "./leaf-e5F6g7H8.js"');
  write("leaf-e5F6g7H8.js", "synthetic");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file/);
  for (const file of ["orphan-a1B2c3D4.js", "leaf-e5F6g7H8.js"]) fs.unlinkSync(path.join(dir, "assets", file));
  write("ManagerRoot-a1B2c3D4.css", "synthetic");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/ManagerRoot-a1B2c3D4\.css/);
});
test("lazy entry stylesheets enter the manifest only when a reviewed script names them", t => {
  const dir = fixture(t);
  const style = "assets/ManagerRoot-demo.css";
  fs.writeFileSync(path.join(dir, style), "body{}");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/ManagerRoot-demo.css/);
  fs.writeFileSync(path.join(dir, "assets/index-demo.js"), `import("./ManagerRoot-demo.js");const css=["${style}"];`);
  fs.writeFileSync(path.join(dir, "assets/ManagerRoot-demo.js"), "synthetic");
  assert.ok(inspectHostingBuild(dir, "expected", []).some(entry => entry.file === style));
});
test("pictures enter the manifest only when a reviewed script names them", t => {
  const dir = fixture(t);
  const pictures = ["assets/night-1672-vdw7jUK2.avif", "assets/night-1672-BbEwWqUN.webp"];
  for (const picture of pictures) fs.writeFileSync(path.join(dir, picture), "synthetic");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/night-1672-/);
  fs.writeFileSync(path.join(dir, "assets/index-demo.js"), `const night=[${pictures.map(name => `"/${name}"`)}];`);
  const files = inspectHostingBuild(dir, "expected", []).map(entry => entry.file);
  assert.ok(pictures.every(name => files.includes(name)));
  // One named only by an unreviewed script, and any other kind of image, stay outside.
  fs.writeFileSync(path.join(dir, "assets/stray-a1B2c3D4.webp"), "synthetic");
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/stray-a1B2c3D4\.webp/);
  fs.renameSync(path.join(dir, "assets/stray-a1B2c3D4.webp"), path.join(dir, "assets/screenshot-a1B2c3D4.png"));
  fs.appendFileSync(path.join(dir, "assets/index-demo.js"), '"/assets/screenshot-a1B2c3D4.png"');
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Unexpected Hosting file: assets\/screenshot-a1B2c3D4\.png/);
});
test("wrong build SHA, missing public assets and symlinks fail closed", t => {
  const dir = fixture(t);
  assert.throws(() => inspectHostingBuild(dir, "other", []), /build ID/);
  assert.throws(() => inspectHostingBuild(dir, "expected", ["icon.png"]), /Missing/);
  fs.symlinkSync(path.join(dir, "index.html"), path.join(dir, "linked.html"));
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Symlink/);
});

test("a build missing the agenda entry fails even with valid manager assets", t => {
  const dir = fixture(t);
  fs.unlinkSync(path.join(dir, "agenda.html"));
  assert.throws(() => inspectHostingBuild(dir, "expected", []), /Missing Hosting file: agenda.html/);
});
test("Hosting ignores Finder artifacts even if recreated after preparation", () => {
  const config = JSON.parse(fs.readFileSync(new URL("../firebase.json", import.meta.url)));
  assert.ok(config.hosting.ignore.includes(".DS_Store"));
  assert.ok(config.hosting.ignore.includes("**/.DS_Store"));
});

test("same preparation validates Sandbox and production binding, not only SHA", t => {
  const dir = fixture(t);
  const binding = { environment: "sandbox", projectId: "cleanflow-sandbox-fixture" };
  fs.writeFileSync(path.join(dir, "version.json"), JSON.stringify({ buildId: "expected", ...binding }));
  assert.ok(inspectHostingBuild(dir, "expected", [], binding).length);
  assert.throws(() => inspectHostingBuild(dir, "expected", [], { environment: "production", projectId: "clean-flow-prototipo" }), /environment\/project/);
  fs.writeFileSync(path.join(dir, "version.json"), JSON.stringify({ buildId: "expected", environment: "sandbox", projectId: "clean-flow-prototipo" }));
  assert.throws(() => inspectHostingBuild(dir, "expected", [], binding), /environment\/project/);
});
