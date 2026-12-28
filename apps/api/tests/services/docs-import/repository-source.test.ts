import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test, vi } from "vitest";
import { gzipped, githubTar } from "../../support/tar-archive";

const createInstallationAccessToken = vi.hoisted(() => vi.fn(async () => ({ token: "secret-token" })));
vi.mock("../../../src/services/github-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/services/github-app")>()),
  createInstallationAccessToken,
}));

const { repositoryArchiveSource } = await import("../../../src/services/docs-import/repository-source");

const installed = { id: "repo-1", fullName: "Acme/Docs", externalId: "42", installationExternalId: "7" };

function fakeFetch(...responses: Response[]) {
  const requests: { url: string; authorization: string | null }[] = [];
  const fetcher = async (url: unknown, init?: RequestInit) => {
    requests.push({ url: String(url), authorization: new Headers(init?.headers).get("authorization") });
    const response = responses.shift();
    if (!response) throw new Error("Unexpected request.");
    return response;
  };
  return { requests, fetcher: fetcher as typeof fetch };
}

const archive = () => new Response(gzipped(githubTar({ "a.md": "x" })));
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

describe("repositoryArchiveSource", () => {
  test("reads a public repository without a token", async () => {
    const { requests, fetcher } = fakeFetch(archive());
    const { close } = await repositoryArchiveSource({} as never, fetcher)({ repository: "acme/docs", ref: null, installed: null });
    close();
    expect(requests).toEqual([{ url: "https://codeload.github.com/acme/docs/tar.gz/HEAD", authorization: null }]);
  });

  test("keeps the installation token on the first host only", async () => {
    const { requests, fetcher } = fakeFetch(redirect("https://codeload.github.com/Acme/Docs/legacy.tar.gz/x?token=y"), archive());
    const { close } = await repositoryArchiveSource({} as never, fetcher)({ repository: "acme/docs", ref: "v 1/..", installed });
    close();
    expect(requests).toEqual([
      { url: "https://api.github.com/repos/Acme/Docs/tarball/v%201%2F..", authorization: "Bearer secret-token" },
      { url: "https://codeload.github.com/Acme/Docs/legacy.tar.gz/x?token=y", authorization: null },
    ]);
  });

  test.each(["http://codeload.github.com/x", "https://169.254.169.254/latest", "https://github.com.evil.test/x"])(
    "does not follow a redirect to %s",
    async (location) => {
      const { requests, fetcher } = fakeFetch(redirect(location), archive());
      await expect(
        repositoryArchiveSource({} as never, fetcher)({ repository: "acme/docs", ref: null, installed: null }),
      ).rejects.toMatchObject({ code: "import_failed" });
      expect(requests).toHaveLength(1);
    },
  );

  test.each([
    [404, "repository_not_found"],
    [429, "github_rate_limited"],
    [502, "import_failed"],
  ])("answers %i as %s", async (status, code) => {
    const { fetcher } = fakeFetch(new Response("x", { status }));
    await expect(
      repositoryArchiveSource({} as never, fetcher)({ repository: "acme/docs", ref: null, installed: null }),
    ).rejects.toMatchObject({ code });
  });

  test("a download that is too slow says so", async () => {
    const server = createServer((_, response) => {
      response.writeHead(200);
      response.write(new Uint8Array(gzipped(githubTar({ "a.md": "x" }))).slice(0, 20));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { port } = server.address() as AddressInfo;
      const fetcher = ((_: unknown, init?: RequestInit) => fetch(`http://127.0.0.1:${port}`, init)) as typeof fetch;
      const { stream } = await repositoryArchiveSource({} as never, fetcher)({ repository: "acme/docs", ref: null, installed: null });
      const read = expect(new Response(stream).arrayBuffer()).rejects.toMatchObject({
        name: "DocsImportError",
        message: "GitHub sent the repository too slowly. Try again in a few minutes.",
      });
      vi.advanceTimersByTime(120_000);
      await read;
    } finally {
      vi.useRealTimers();
      server.closeAllConnections();
      server.close();
    }
  });
});
