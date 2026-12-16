"""Serve the built dashboard and the API from one process, for cloud hosting.

Locally the Vite dev server proxies /api to the backend. Here one Starlette app does both:
  /api/*  -> the unchanged FastAPI app (api.main:app), with the /api prefix removed
  /*      -> the static files from `npm run build` (frontend/dist)

The backend only accepts loopback Host headers (a DNS-rebinding guard for local use). This
wrapper keeps that code unchanged: it checks the public host itself (ALLOWED_HOSTS) and then
hands the request to the backend with Host set to localhost.

Run from backend/:  python ../deploy/serve.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import uvicorn
from starlette.applications import Starlette
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles

from api.main import app as api_app  # noqa: E402

DIST = Path(os.environ.get("FRONTEND_DIST", ROOT / "frontend" / "dist"))
ALLOWED = [h.strip() for h in os.environ.get("ALLOWED_HOSTS", "localhost,127.0.0.1,*.hf.space").split(",") if h.strip()]


class LocalHost:
    """Present every request to the backend as a localhost request (the public host was checked already)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            headers = [(k, v) for k, v in scope["headers"] if k != b"host"]
            headers.append((b"host", b"localhost"))
            scope = dict(scope, headers=headers)
        await self.app(scope, receive, send)


app = Starlette(
    routes=[
        Mount("/api", app=LocalHost(api_app)),
        Mount("/", app=StaticFiles(directory=DIST, html=True)),
    ],
    lifespan=lambda _: api_app.router.lifespan_context(api_app),
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED)

if __name__ == "__main__":
    uvicorn.run(app, host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "7860")), proxy_headers=True, forwarded_allow_ips="*")
