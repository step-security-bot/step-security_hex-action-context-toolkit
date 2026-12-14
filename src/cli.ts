import * as core from "@actions/core";
import * as exec from "@actions/exec";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { arch, platform, tmpdir } from "node:os";
import { join } from "node:path";

const HEX_CLI_RELEASES_URL = "https://github.com/hex-inc/hex-cli/releases";
const HEX_CLI_VERSION = "1.2026.11.12";

const PLATFORMS: Record<string, string> = {
  darwin: "apple-darwin",
  linux: "unknown-linux-gnu",
};
const ARCHITECTURES: Record<string, string> = {
  arm64: "aarch64",
  x64: "x86_64",
};

function archiveName() {
  const os = PLATFORMS[platform()];
  const cpu = ARCHITECTURES[arch()];
  if (!os || !cpu) {
    throw new Error(
      `Unsupported platform for Hex CLI installation: ${platform()} ${arch()}`,
    );
  }
  return `hex-${cpu}-${os}.tar.xz`;
}

export async function ensureHexCli() {
  const { exitCode } = await exec.getExecOutput(
    "sh",
    ["-c", "command -v hex >/dev/null 2>&1"],
    {
      ignoreReturnCode: true,
      silent: true,
    },
  );

  if (exitCode === 0) {
    core.info("Hex CLI is already installed; skipping installation.");
    return;
  }

  const temporaryDirectory = process.env.RUNNER_TEMP ?? tmpdir();
  const archive = archiveName();
  const archivePath = join(temporaryDirectory, `${process.pid}-${archive}`);
  const checksumPath = `${archivePath}.sha256`;
  const installDirectory = join(temporaryDirectory, "hex-cli");
  const archiveUrl = `${HEX_CLI_RELEASES_URL}/download/v${HEX_CLI_VERSION}/${archive}`;

  core.info("Hex CLI was not found; installing it now.");

  try {
    const downloads: [string, string][] = [
      [archiveUrl, archivePath],
      [`${archiveUrl}.sha256`, checksumPath],
    ];
    for (const [url, path] of downloads) {
      await exec.exec("curl", [
        "--proto",
        "=https",
        "--tlsv1.2",
        "-fsSL",
        url,
        "-o",
        path,
      ]);
    }

    const expected = (await readFile(checksumPath, "utf8"))
      .trim()
      .split(/\s+/)[0]
      ?.toLowerCase();
    const actual = createHash("sha256")
      .update(await readFile(archivePath))
      .digest("hex");
    if (actual !== expected) {
      throw new Error(
        `Checksum mismatch for ${archive}: expected ${expected}, got ${actual}`,
      );
    }
    core.info(`Verified SHA-256 of ${archive}.`);

    await mkdir(installDirectory, { recursive: true });
    await exec.exec("tar", [
      "-xf",
      archivePath,
      "--strip-components",
      "1",
      "-C",
      installDirectory,
    ]);
  } finally {
    await rm(archivePath, { force: true });
    await rm(checksumPath, { force: true });
  }

  core.addPath(installDirectory);
}
