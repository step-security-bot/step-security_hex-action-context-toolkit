import { createHash } from "node:crypto";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import * as core from "@actions/core";
import * as exec from "@actions/exec";
import { ensureHexCli } from "../cli";

vi.mock("@actions/core", () => ({ info: vi.fn(), addPath: vi.fn() }));
vi.mock("@actions/exec", () => ({ exec: vi.fn(), getExecOutput: vi.fn() }));

const archiveContents = "archive-bytes";
const archiveSha256 = createHash("sha256")
  .update(archiveContents)
  .digest("hex");
let runnerTemp: string;

function mockDownloads(checksumFile: string) {
  vi.mocked(exec.exec).mockImplementation(async (command, args = []) => {
    if (command === "curl") {
      const url = args[args.indexOf("-o") - 1] ?? "";
      const path = args[args.indexOf("-o") + 1] ?? "";
      await writeFile(
        path,
        url.endsWith(".sha256") ? checksumFile : archiveContents,
      );
    }
    return 0;
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  runnerTemp = await mkdtemp(join(tmpdir(), "hex-cli-test-"));
  vi.stubEnv("RUNNER_TEMP", runnerTemp);
  vi.mocked(exec.getExecOutput).mockResolvedValue({
    exitCode: 1,
    stdout: "",
    stderr: "",
  });
});

test("skips installation when hex is already on PATH", async () => {
  vi.mocked(exec.getExecOutput).mockResolvedValue({
    exitCode: 0,
    stdout: "",
    stderr: "",
  });

  await ensureHexCli();

  expect(exec.exec).not.toHaveBeenCalled();
});

test("extracts the archive when the checksum matches", async () => {
  mockDownloads(`${archiveSha256.toUpperCase()}  hex-archive.tar.xz\n`);

  await ensureHexCli();

  const commands = vi.mocked(exec.exec).mock.calls.map(([command]) => command);
  expect(commands).toEqual(["curl", "curl", "tar"]);
  expect(core.addPath).toHaveBeenCalledWith(join(runnerTemp, "hex-cli"));
  expect(await readdir(runnerTemp)).toEqual(["hex-cli"]);
});

test("refuses to extract when the checksum does not match", async () => {
  mockDownloads(`${"0".repeat(64)}  hex-archive.tar.xz\n`);

  await expect(ensureHexCli()).rejects.toThrow(/Checksum mismatch/);

  const commands = vi.mocked(exec.exec).mock.calls.map(([command]) => command);
  expect(commands).not.toContain("tar");
  expect(core.addPath).not.toHaveBeenCalled();
  expect(await readdir(runnerTemp)).toEqual([]);
});
