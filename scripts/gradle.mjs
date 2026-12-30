import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Windows’da gradlew.bat, Linux va Mac’da ./gradlew
const windows = process.platform === "win32";
const { status } = spawnSync(windows ? "gradlew.bat" : "sh", [...(windows ? [] : ["gradlew"]), ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL("../android", import.meta.url)),
  stdio: "inherit",
  shell: windows,
});
process.exit(status ?? 1);
