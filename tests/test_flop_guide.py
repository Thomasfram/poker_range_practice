"""The flop guide shown in the UI (FLOP_GUIDE_DATA in flop.js) is the reference: every example
board it lists must be classified by the engine into the category it is listed under."""
import re
from pathlib import Path

import pytest

import poker_range_practice
from poker_range_practice.flop import Card
from poker_range_practice.flop.cbet_bvb import classify_board_bvb
from poker_range_practice.flop.cbet_limp_sb import classify_board_limp_sb
from poker_range_practice.flop.cbet_vs_bb import classify_board_vs_bb
from poker_range_practice.flop.cbet_vs_sb import classify_board_vs_sb

FLOP_JS = Path(poker_range_practice.__file__).parent / "static" / "flop.js"

VS_BB = {"Drawy": "DRAWY", "Intermédiaire": "INTERMEDIAIRE", "Très Dry": "TRES_DRY"}

# guide key -> (classifier, guide label -> engine category)
GUIDE = {
    "BTN/BB": (classify_board_vs_bb, VS_BB),
    "BB/BTN": (classify_board_vs_bb, VS_BB),
    "BTN/SB": (classify_board_vs_sb, {
        "Monocolor": "monocolor",
        "Pairé haut (T+)": "high_pair",
        "A/K high drawy": "ak_drawy",
        "Q/J/T high (1 broadway)": "qjt_high",
        "Double Broadway": "double_broadway",
        "A/K high sec": "ak_dry",
        "Pairé low/mid (2-9)": "range_low_mid_pair",
        "9 / 8 high": "range_nine_eight",
        "Low board (≤7 high)": "range_low_board",
    }),
    "SB/BB": (classify_board_bvb, {
        "Bas connecté": "low_connected",
        "Monocolor": "monocolor",
        "Pairé": "paired",
        "Single BW connecté / Low sec": "broadway_conn_low_dry",
        "Single BW sec / Double BW": "broadway_dry_double",
        "Avantage nuts (A/K high sec)": "nuts_advantage",
    }),
    "SB/BB_limp": (classify_board_limp_sb, {
        "Pairé low (2-6)": "paired_low",
        "Connecté ou monocolor": "connected_or_mono",
        "Pairé mid (7-9)": "paired_mid",
        "Pairé haut (T+)": "paired_high",
        "A-high / Double Broadway": "nuts_advantage",
        "Déconnecté": "disconnected",
    }),
}

BOARD = re.compile(r"([2-9TJQKA]{3})([rs♥♠♦♣])")


def board(ranks: str, texture: str) -> list[Card]:
    """'K72' + 'r' (rainbow), 's' (two-tone) or a suit symbol (monotone)."""
    if texture == "r":
        suits = "♥♠♣"
    elif texture == "s":
        suits = "♥♠♥" if ranks[0] == ranks[1] else "♥♥♠"
    else:
        suits = texture * 3
    return [Card(rank, suit) for rank, suit in zip(ranks, suits)]


def guide_examples():
    source = FLOP_JS.read_text(encoding="utf-8")
    sections = re.split(r"FLOP_GUIDE_DATA\['([^']+)'\] = \{", source)[1:]
    for key, body in zip(sections[::2], sections[1::2]):
        if key not in GUIDE:
            continue
        for label, examples in re.findall(r"label: '([^']+)'.*?examples: '([^']+)'", body, re.S):
            for example in examples.split(" · "):
                match = BOARD.fullmatch(example)
                if match:
                    yield key, label, example, match.group(1), match.group(2)


EXAMPLES = list(guide_examples())


def test_guide_examples_are_found():
    assert len(EXAMPLES) >= 80
    assert {key for key, *_ in EXAMPLES} == set(GUIDE)


@pytest.mark.parametrize("key,label,example,ranks,texture", EXAMPLES, ids=[f"{e[0]}:{e[2]}" for e in EXAMPLES])
def test_engine_classifies_guide_example_like_the_guide(key, label, example, ranks, texture):
    classify, categories = GUIDE[key]
    assert classify(board(ranks, texture)).value == categories[label], f"{example} is listed under '{label}'"
