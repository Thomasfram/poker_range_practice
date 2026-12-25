import json
from pathlib import Path

import pytest

import poker_range_practice
from poker_range_practice.poker_hands import Hand
from poker_range_practice.range_manager import RangeManager, _action_label, describe_spot

RANGES_FILE = Path(poker_range_practice.__file__).parent / "ranges.json"


@pytest.fixture(scope="module")
def manager():
    return RangeManager(str(RANGES_FILE))


@pytest.fixture(scope="module")
def raw():
    return json.loads(RANGES_FILE.read_text(encoding="utf-8"))


def test_scenario_labels_point_to_existing_ranges(raw):
    for key in raw["_scenario_labels"]:
        position, action = key.split("/", 1)
        assert action in raw[position], f"label for unknown scenario {key}"


def test_sb_first_in_is_raise_limp_or_shove(raw):
    for depth, actions in raw["SB"]["open"].items():
        assert "limp" in actions and "call" not in actions, depth


def test_bb_facing_a_limp_raises_rather_than_3bets(raw):
    for depth, actions in raw["BB"]["vs SB limp"].items():
        assert "raise" in actions and "3bet" not in actions, depth


def test_action_labels_tell_limp_open_and_3bet_apart():
    assert _action_label("SB", "vs BB") == "Limp, vs Raise (BB)"
    assert _action_label("BB", "vs SB limp") == "vs Limp (SB)"
    assert _action_label("BB", "vs SB") == "vs Open (SB)"
    assert _action_label("BTN", "vs BB") == "vs 3bet (BB)"
    assert _action_label("BTN", "vs CO") == "vs Open (CO)"


@pytest.mark.parametrize("depth", ["100bb", "50bb", "20bb", "12bb"])
def test_sb_facing_bb_raise_only_holds_limped_hands(manager, depth):
    limped = set(manager.get_hands("SB", "open", depth, ("limp",)))
    assert limped
    assert set(manager.get_hand_pool("SB", "vs BB", depth)) == limped


def test_opener_facing_3bet_never_holds_an_open_shove(manager):
    shoved = set(manager.get_hands("HJ", "open", "17bb", ("raise_allin",)))
    pool = set(manager.get_hand_pool("HJ", "vs BB", "17bb"))
    assert shoved and pool and not (pool & shoved)


def test_any_hand_is_possible_before_hero_acts(manager):
    assert manager.get_hand_pool("SB", "open", "100bb") is None
    assert manager.get_hand_pool("BB", "vs SB limp", "100bb") is None
    assert manager.get_hand_pool("BTN", "vs CO", "100bb") is None


def test_eval_stack_depths_are_sorted_numerically(manager):
    depths = manager.get_eval_stack_depths("SB")
    assert depths == sorted(depths, key=lambda d: int(d[:-2]), reverse=True)
    assert depths[0] == "100bb"


def test_no_hand_has_two_actions_in_the_same_range(raw):
    from poker_range_practice.poker_hands import parse_range_notation

    for position, scenarios in raw.items():
        if position.startswith("_"):
            continue
        for action, depths in scenarios.items():
            for depth, spec in depths.items():
                if not isinstance(spec, dict):
                    continue
                seen: dict[Hand, str] = {}
                for sub_action, notation in spec.items():
                    for hand in parse_range_notation(notation):
                        assert hand not in seen, f"{position}/{action}/{depth}: {hand} in {seen[hand]} and {sub_action}"
                        seen[hand] = sub_action


@pytest.mark.parametrize("position,action,kind,villain", [
    ("HJ", "open", "open", None),
    ("BTN", "vs CO", "vs_open", "CO"),
    ("BB", "vs SB", "vs_open", "SB"),
    ("BB", "vs SB limp", "vs_limp", "SB"),
    ("HJ", "vs BB", "vs_3bet", "BB"),
    ("CO", "vs BTN", "vs_3bet", "BTN"),
    ("SB", "vs BB", "limp_vs_raise", "BB"),
])
def test_spot_describes_the_action_in_front_of_hero(position, action, kind, villain):
    assert describe_spot(position, action) == {"kind": kind, "villain": villain}


def test_every_scenario_has_a_spot_with_a_seated_villain(raw):
    seats = {"LJ", "HJ", "CO", "BTN", "SB", "BB"}
    for position, scenarios in raw.items():
        if position.startswith("_"):
            continue
        for action in scenarios:
            spot = describe_spot(position, action)
            if spot["kind"] == "open":
                assert spot["villain"] is None
            else:
                assert spot["villain"] in seats - {position}, f"{position}/{action}"

