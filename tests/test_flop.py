import pytest
from fastapi.testclient import TestClient

from poker_range_practice import create_app, _range_manager
from poker_range_practice.flop import Card, HandStrength
from poker_range_practice.flop.hand_eval import _oesd_or_gutshot, evaluate_hand

DEPTHS = [20, 50, 100]


@pytest.fixture(scope="module")
def client():
    return TestClient(create_app())


def hands(position, action, depth, sub_actions):
    return {str(h) for h in _range_manager.get_hands(position, action, f"{depth}bb", sub_actions)}


def dealt_hands(client, hero, villain, depth, scenario=None, n=60):
    out = set()
    for _ in range(n):
        res = client.post("/api/flop/hero-hand", json={
            "hero": hero, "villain": villain, "stackDepth": depth, "scenario": scenario,
        })
        assert res.status_code == 200, res.text
        out.add(res.json()["hand"])
    return out


@pytest.mark.parametrize("depth", DEPTHS)
def test_sb_raise_spot_deals_only_raising_hands(client, depth):
    assert dealt_hands(client, "SB", "BB", depth, "raise") <= hands("SB", "open", depth, ("raise",))


@pytest.mark.parametrize("depth", DEPTHS)
def test_sb_limp_spot_deals_only_limped_hands(client, depth):
    assert dealt_hands(client, "SB", "BB", depth, "limp") <= hands("SB", "open", depth, ("limp",))


@pytest.mark.parametrize("hero,villain", [("BTN", "BB"), ("BTN", "SB"), ("CO", "BB")])
@pytest.mark.parametrize("depth", DEPTHS)
def test_cbet_spot_deals_from_the_open_raise_range(client, hero, villain, depth):
    assert dealt_hands(client, hero, villain, depth) <= hands(hero, "open", depth, ("in_range", "raise"))


@pytest.mark.parametrize("hero,villain", [("CO", "BTN"), ("BB", "SB"), ("BTN", "CO"), ("SB", "BTN")])
def test_unsupported_flop_spot_is_rejected(client, hero, villain):
    res = client.post("/api/flop/hero-hand", json={"hero": hero, "villain": villain, "stackDepth": 100})
    assert res.status_code == 400


@pytest.mark.parametrize("villain", ["BTN", "CO"])
@pytest.mark.parametrize("depth", DEPTHS)
def test_bb_defense_is_a_single_raised_pot(client, villain, depth):
    callers = hands("BB", f"vs {villain}", depth, ("call",))
    openers = hands(villain, "open", depth, ("in_range", "raise"))
    for _ in range(25):
        res = client.post("/api/flop/bb-deal", json={"villain_position": villain, "stack_depth": depth})
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["bb_hand"] in callers
        assert data["villain_hand"] in openers
        cards = data["bb_cards"] + data["villain_cards"] + data["flop_cards"]
        assert len({(c["rank"], c["suit"]) for c in cards}) == 7


def cards(spec):
    return [Card(c[0], c[1]) for c in spec.split()]


def test_open_ended_draw_is_a_strong_draw():
    assert _oesd_or_gutshot(cards("J♠ T♦ 9♣ 8♥ 2♠")) == (True, False)
    assert evaluate_hand(cards("J♠ T♦"), cards("9♣ 8♥ 2♠")) == HandStrength.DRAW_STRONG


@pytest.mark.parametrize("hole,board", [
    ("A♠ K♦", "Q♣ J♥ 5♠"),   # needs a ten
    ("A♠ 4♦", "3♣ 2♥ K♠"),   # needs a five
])
def test_one_ended_straight_draw_counts_as_gutshot(hole, board):
    assert _oesd_or_gutshot(cards(hole) + cards(board)) == (False, True)
    assert evaluate_hand(cards(hole), cards(board)) == HandStrength.DRAW_MEDIUM


@pytest.mark.parametrize("board,correct,wrong", [
    ("K♥ 8♥ 7♠", 33, 25),   # intermédiaire
    ("K♥ 7♠ 2♣", 25, 33),   # très dry
])
def test_cbet_sizing_must_match_exactly(client, board, correct, wrong):
    def answer(sizing):
        res = client.post("/api/flop/check-cbet", json={
            "hero_cards": [{"rank": "A", "suit": "♠"}, {"rank": "K", "suit": "♠"}],
            "board_cards": [{"rank": c[0], "suit": c[1]} for c in board.split()],
            "hero_position": "BTN", "villain_position": "BB", "stack_depth": 50,
            "user_action": "bet", "user_sizing": sizing,
        })
        assert res.status_code == 200, res.text
        return res.json()

    assert answer(correct)["correct"] is True
    rejected = answer(wrong)
    assert rejected["correct"] is False
    assert rejected["correct_sizing"] == correct


def test_quiz_endpoints_describe_the_preflop_spot(client):
    start = client.post("/api/start", json={"position": "SB", "action": "vs BB", "stack_depth": "100bb"})
    assert start.status_code == 200
    assert start.json()["spot"] == {"kind": "limp_vs_raise", "villain": "BB"}

    client.post("/api/eval/start", json={"positions": ["BTN"], "stack_depths": ["100bb"]})
    for _ in range(20):
        hand = client.get("/api/eval/next-hand").json()
        spot = hand["spot"]
        if hand["scenario_action"] == "open":
            assert spot == {"kind": "open", "villain": None}
        elif hand["scenario_action"] in ("vs BB", "vs SB"):
            assert spot == {"kind": "vs_3bet", "villain": hand["scenario_action"][3:]}
        else:
            assert spot == {"kind": "vs_open", "villain": hand["scenario_action"][3:]}


@pytest.mark.parametrize("path", ["/", "/app.js", "/table.js", "/flop.js", "/style.css"])
def test_static_files_must_be_revalidated_by_the_browser(client, path):
    first = client.get(path)
    assert first.status_code == 200
    assert first.headers["cache-control"] == "no-cache"

    again = client.get(path, headers={"If-None-Match": first.headers["etag"]})
    assert again.status_code == 304
    assert again.headers["cache-control"] == "no-cache"

