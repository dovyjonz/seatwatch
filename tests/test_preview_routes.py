import asyncio
import json
from unittest.mock import Mock

import httpx
import pytest

from seatwatch.config import get_settings
from seatwatch.subscriptions import previews
from seatwatch.subscriptions.runtime import WebhookConfig, create_web_app


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["course", "semester"])
async def test_preview_images(tmp_path, monkeypatch, kind):
    monkeypatch.setattr(get_settings().directories, "data_storage", str(tmp_path))
    app = create_web_app(Mock(), WebhookConfig("https://example.test/webhook", "test"))
    root = tmp_path / "previews" / kind
    root.mkdir(parents=True)
    state = dict(kind=kind, semesterSlug="fall-2026", hash="ABcd1234")
    if kind == "course":
        state["slug"] = "cs-101"
    path = root / "ABcd1234.json"
    path.write_text(json.dumps(state))
    url = (
        f"/preview/{kind}/fall-2026/"
        + ("cs-101/" if kind == "course" else "")
        + "ABcd1234.png"
    )
    draw = Mock(side_effect=ValueError("failed"))
    monkeypatch.setattr(previews, "render_card", draw)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://example.test"
    ) as client:
        result = await client.get(url)
        assert result.status_code == 500
        assert result.headers["cache-control"] == "no-store"
        assert list(root.iterdir()) == [path]
        draw.reset_mock(side_effect=True)
        draw.return_value = b"png"
        responses = await asyncio.gather(*(client.get(url) for _ in range(20)))
        for response in responses:
            assert response.status_code == 200
            assert response.content == b"png"
            assert response.headers["content-type"] == "image/png"
            assert (
                response.headers["cache-control"]
                == "public, max-age=31536000, immutable"
            )
        assert path.with_suffix(".png").read_bytes() == b"png"
        assert (await client.head(url)).status_code == 200
        assert (await client.get(url)).content == b"png"
        draw.assert_called_once_with(state)
        for bad in [
            url.replace("fall", "spring"),
            url.replace("ABcd", "xxxx"),
            url.replace("ABcd", "!"),
            "/preview/course/fall-2026/cs-102/ABcd1234.png",
            url + "x",
        ]:
            result = await client.get(bad)
            assert result.status_code == 404
            assert result.headers["cache-control"] == "no-store"
