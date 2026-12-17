// Vercel serverless adapter for the original Gimmick Express routes.
const GIMKIT = "https://www.gimkit.com";
const GIMKIT_NO_WWW = "https://gimkit.com";

function setUpstreamHeaders(res, upstream) {
  const contentType = upstream.headers.get("content-type");
  if (contentType) res.setHeader("content-type", contentType);

  // Re-scope upstream cookies to this deployment's host so the browser can
  // send them back to this proxy. They are still forwarded only to Gimkit.
  let cookies = [];
  if (typeof upstream.headers.getSetCookie === "function") {
    cookies = upstream.headers.getSetCookie();
  } else {
    const one = upstream.headers.get("set-cookie");
    if (one) cookies = [one];
  }
  if (cookies.length) {
    res.setHeader("set-cookie", cookies.map(cookie =>
      cookie.replace(/;\s*domain=[^;]*/ig, "")
    ));
  }
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string" || Buffer.isBuffer(req.body)) return req.body;
    return JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function proxyStatic(req, res, path) {
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : await readBody(req);
  const headers = {
    accept: req.headers.accept || "*/*",
    "accept-language": req.headers["accept-language"] || "en-US,en;q=0.9",
    "cache-control": "no-cache",
    cookie: req.headers.cookie || "",
    origin: GIMKIT,
    referer: GIMKIT + "/",
    "user-agent": req.headers["user-agent"] || "Mozilla/5.0"
  };
  if (body) headers["content-type"] = req.headers["content-type"] || "application/json";

  const upstream = await fetch(GIMKIT + path + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""), {
    method: req.method,
    headers,
    body,
    redirect: "manual"
  });
  setUpstreamHeaders(res, upstream);
  res.statusCode = upstream.status;
  const data = Buffer.from(await upstream.arrayBuffer());
  res.end(data);
}

async function proxyContent(req, res, path, host = GIMKIT_NO_WWW) {
  const upstream = await fetch(host + path, {
    method: req.method,
    headers: { cookie: req.headers.cookie || "", "user-agent": req.headers["user-agent"] || "Mozilla/5.0" },
    redirect: "follow"
  });
  setUpstreamHeaders(res, upstream);
  res.statusCode = upstream.status;
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

async function handleLogin(req, res, path) {
  if (path.endsWith("/post")) {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    if (!body.email || !body.password) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ error: "email and password are required" }));
    }

    const checkResponse = await fetch(GIMKIT + "/api/users/register/email-info", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: body.email })
    });
    const check = await checkResponse.json();
    if (!check.accountExists) return res.end(JSON.stringify({ error: "email does not exist" }));
    if (check.noPassword) return res.end(JSON.stringify({ error: "This account uses Google sign-in. Add a password in Gimkit settings first." }));

    const loginResponse = await fetch(GIMKIT + "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: body.email, password: body.password, googleToken: "" })
    });
    const result = await loginResponse.json();
    if (result.message) return res.end(JSON.stringify({ error: result.message.text }));
    if (!result.user?._id) return res.end(JSON.stringify({ error: "unknown error" }));

    setUpstreamHeaders(res, loginResponse);
    return res.end(JSON.stringify({ success: true }));
  }

  if (path.endsWith("/whoami")) {
    const auth = await fetch(GIMKIT + "/pages/general", {
      headers: { cookie: req.headers.cookie || "" }
    });
    const data = await auth.json();
    return res.end(JSON.stringify({ email: data.userData?.email || null }));
  }

  if (path.endsWith("/logout")) {
    res.setHeader("set-cookie", "connect.sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax");
    return res.end(JSON.stringify({ success: true }));
  }

  const fs = await import("node:fs/promises");
  const html = await fs.readFile(new URL("../public/login.html", import.meta.url));
  res.setHeader("content-type", "text/html; charset=utf-8");
  return res.end(html);
}

export default async function handler(req, res) {
  try {
    // The rewrite maps /anything to /api/anything.
    const parsed = new URL(req.url, "https://vercel.invalid");
    let path = parsed.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    if (!path.startsWith("/")) path = "/" + path;

    if (path === "/") {
      res.statusCode = 302;
      res.setHeader("location", "/join");
      return res.end();
    }
    if (path.startsWith("/login")) return await handleLogin(req, res, path);

    if (/\.(png|jpg|jpeg|svg|webm|ico|gif|ttf|otf|atlas|mp3|mp4|m4a)$/i.test(path)) {
      return await proxyContent(req, res, path);
    }

    if (path === "/join") {
      const upstream = await fetch(GIMKIT + "/join", { headers: { cookie: req.headers.cookie || "" } });
      let html = await upstream.text();

      const cheatResponse = await fetch("https://raw.githubusercontent.com/TheLazySquid/GimkitCheat/main/build/bundle.js");
      if (!cheatResponse.ok) throw new Error("Could not retrieve the current cheat bundle (" + cheatResponse.status + ").");
      const bundle = await cheatResponse.text();

      html = html.replace("<head>", `<head><script>${bundle}</script><meta name="robots" content="noindex, nofollow">`);
      html = html.replace(
        'content="https://www.gimkit.com">',
        `content="https://www.gimkit.com"><script>document.querySelector('meta[property=\"cdn-map-assets-url\"]').content = location.origin</script>`
      );
      setUpstreamHeaders(res, upstream);
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res.end(html);
    }

    return await proxyStatic(req, res, path);
  } catch (error) {
    console.error("Gimmick function error:", error);
    res.statusCode = 502;
    res.setHeader("content-type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({
      error: "The upstream Gimkit request failed.",
      detail: process.env.NODE_ENV === "development" ? String(error.message || error) : undefined
    }));
  }
}
