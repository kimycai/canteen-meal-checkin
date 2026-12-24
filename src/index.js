export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "canteen-meal-checkin",
        status: "bootstrap",
        date: new Intl.DateTimeFormat("en-CA", {
          timeZone: env.APP_TIMEZONE || "Asia/Shanghai",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).format(new Date())
      });
    }

    return new Response("系统正在初始化，请稍后再试。", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
};
