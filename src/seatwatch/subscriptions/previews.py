"""Public, content-addressed link images on the bot's HTTP listener."""

import asyncio
import json
import logging
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from ..website.card import render_card

logger = logging.getLogger(__name__)
_ADDRESS = re.compile(
    r"(semester|course)/((?:fall|spring|summer)-[0-9]{4})/(?:([a-z0-9]+(?:-[a-z0-9]+)*)/)?([A-Za-z0-9_-]{8})\.png"
)
_DRAW = Lock()


def _load(path: Path, identity: dict) -> bytes | None:
    try:
        state = json.loads(path.read_bytes())
    except FileNotFoundError:
        return None
    if not isinstance(state, dict) or any(
        state.get(k) != v for k, v in identity.items()
    ):
        return None
    image = path.with_suffix(".png")
    if image.exists():
        return image.read_bytes()
    # Hold the lock in the thread so a disconnected client cannot release it early.
    with _DRAW:
        if image.exists():
            return image.read_bytes()
        if not path.exists():
            return None
        png = render_card(state)
        with NamedTemporaryFile(dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            try:
                output.write(png)
                output.close()
                os.replace(temporary, image)
            finally:
                temporary.unlink(missing_ok=True)
        return png


def preview_route(root: Path) -> Route:
    async def preview(request: Request) -> Response:
        address = request.path_params["address"]
        match = _ADDRESS.fullmatch(address)
        no_store = {"Cache-Control": "no-store"}
        if match:
            kind, term, slug, digest = match.groups()
            if (kind == "course") == bool(slug):
                identity = dict(kind=kind, semesterSlug=term, slug=slug, hash=digest)
                try:
                    png = await asyncio.to_thread(
                        _load, root / kind / f"{digest}.json", identity
                    )
                except Exception:
                    logger.exception("Preview failed address=%s", address)
                    return Response(status_code=500, headers=no_store)
                if png is not None:
                    return Response(
                        png,
                        media_type="image/png",
                        headers={
                            "Cache-Control": "public, max-age=31536000, immutable"
                        },
                    )
        return Response(status_code=404, headers=no_store)

    return Route("/preview/{address:path}", preview, methods=["GET"])
