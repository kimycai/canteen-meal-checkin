import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app.js";

async function withServer(app, run) {
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("Express adapter forwards method, path, query, headers and JSON body", async () => {
  let captured;
  const worker = {
    async fetch(request) {
      captured = {
        method: request.method,
        pathname: new URL(request.url).pathname,
        search: new URL(request.url).search,
        contentType: request.headers.get("content-type"),
        body: request.method === "POST" ? await request.json() : null
      };
      return Response.json({ ok: true });
    }
  };
  const app = createApp({ worker, env: { DB: {} } });

  await withServer(app, async base => {
    const response = await fetch(base + "/adapter-test?source=test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ meal: "lunch" })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  });

  assert.deepEqual(captured, {
    method: "POST",
    pathname: "/adapter-test",
    search: "?source=test",
    contentType: "application/json",
    body: { meal: "lunch" }
  });
});

test("Express adapter preserves status, response headers and session cookies", async () => {
  const worker = {
    async fetch() {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "set-cookie": "meal_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
        }
      });
    }
  };
  const app = createApp({ worker, env: { DB: {} } });

  await withServer(app, async base => {
    const response = await fetch(base + "/adapter-response-test");
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("set-cookie") || "", /meal_session=/);
    assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
  });
});

test("Express adapter returns a JSON 500 if the legacy handler throws", async () => {
  const worker = { async fetch() { throw new Error("test failure"); } };
  const app = createApp({ worker, env: { DB: {} } });

  await withServer(app, async base => {
    const response = await fetch(base + "/health");
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { ok: false, error: "服务器内部错误" });
  });
});


test("Express serves the Vue SPA routes and static assets while preserving API fallback", async () => {
  const frontendDist = mkdtempSync(join(tmpdir(), "canteen-frontend-"));
  mkdirSync(join(frontendDist, "assets"));
  writeFileSync(join(frontendDist, "index.html"), "<!doctype html><html><body><div id=\"app\"></div></body></html>");
  writeFileSync(join(frontendDist, "assets", "app-test.js"), "window.__frontend_test__ = true;");
  const worker = {
    async fetch(request) {
      return Response.json({ fallback: new URL(request.url).pathname }, { status: 404 });
    }
  };
  const app = createApp({ worker, env: { DB: {} }, frontendDist });

  try {
    await withServer(app, async base => {
      for (const path of ["/", "/view", "/admin"]) {
        const response = await fetch(base + path);
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type") || "", /text\\/html/);
        assert.match(await response.text(), /id="app"/);
        assert.equal(response.headers.get("cache-control"), "no-cache");
      }

      const asset = await fetch(base + "/assets/app-test.js");
      assert.equal(asset.status, 200);
      assert.match(await asset.text(), /__frontend_test__/);

      const legacy = await fetch(base + "/legacy-endpoint");
      assert.equal(legacy.status, 404);
      assert.deepEqual(await legacy.json(), { fallback: "/legacy-endpoint" });
    });
  } finally {
    rmSync(frontendDist, { recursive: true, force: true });
  }
});
