import json
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image

from seatwatch.website.card import render_card
from seatwatch.website.card_chart import chart

STATES = sorted(
    (Path(__file__).parents[1] / "fixtures/preview_cards").glob("*.state.json")
)


@pytest.mark.parametrize("path", STATES, ids=lambda p: p.name)
def test_card(path):
    state = json.loads(path.read_text())
    expected = json.loads(
        path.with_name(path.name.replace(".state.", ".chart.")).read_text()
    )
    actual = chart(state)
    if expected is None:
        assert actual is None
    else:
        assert actual is not None
        for point, reference in zip(
            actual.pop("points"), expected.pop("points"), strict=True
        ):
            assert point.pop("capacityChanges") == reference.pop("capacityChanges")
            assert point == pytest.approx(reference, abs=0.01)
        assert actual == expected
    assert Image.open(BytesIO(render_card(state))).size == (1200, 630)


def test_semester_before_registration_slots_are_published():
    from seatwatch.website.preview import build_semester_preview_state

    state = build_semester_preview_state(
        summary={"semester": "Spring 2027"}, departments={}, milestones=[]
    )
    assert Image.open(BytesIO(render_card(state))).size == (1200, 630)
