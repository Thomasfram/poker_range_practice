"""
Range management - load and query poker ranges from JSON configuration.
"""
import json
from pathlib import Path
from .poker_hands import parse_range_notation

_POSITION_ORDER = ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']

# SB completes and BB raises: the only "vs <later position>" spot where hero did not open-raise.
_LIMPED_SPOTS = {('SB', 'vs BB')}

# An open shove ends hero's decisions, so only these open sub-actions can face a 3bet.
_OPEN_RAISE_ACTIONS = ('in_range', 'raise')


def _prior_open_actions(position: str, action: str) -> tuple[str, ...] | None:
    """Sub-actions of hero's own `open` range that lead to this scenario.

    None when hero has not acted yet (first in, or facing an open/limp from an earlier position).
    """
    if (position, action) in _LIMPED_SPOTS:
        return ('limp',)
    if not action.startswith('vs '):
        return None
    opponent = action[3:]
    if position not in _POSITION_ORDER or opponent not in _POSITION_ORDER:
        return None
    if _POSITION_ORDER.index(opponent) > _POSITION_ORDER.index(position):
        return _OPEN_RAISE_ACTIONS
    return None


def describe_spot(position: str, action: str) -> dict:
    """Preflop action in front of hero for a scenario key, as {'kind', 'villain'}.

    kind is 'open' (folds to hero), 'vs_open' or 'vs_limp' (villain acted first),
    'vs_3bet' (hero opened, villain re-raised) or 'limp_vs_raise' (hero limped, villain raised).
    """
    if not action.startswith('vs '):
        return {'kind': 'open', 'villain': None}
    opponent = action[3:]  # e.g. "BTN", "SB limp"
    if (position, action) in _LIMPED_SPOTS:
        kind = 'limp_vs_raise'
    elif 'limp' in opponent.lower():
        kind = 'vs_limp'
    elif _prior_open_actions(position, action) is not None:
        kind = 'vs_3bet'
    else:
        kind = 'vs_open'
    return {'kind': kind, 'villain': opponent.split()[0]}


_SPOT_LABELS = {
    'vs_open':       'vs Open ({})',
    'vs_limp':       'vs Limp ({})',
    'vs_3bet':       'vs 3bet ({})',
    'limp_vs_raise': 'Limp, vs Raise ({})',
}


def _action_label(position: str, action: str) -> str:
    """Human-readable label for an action key, e.g. 'vs Open (BTN)' or 'vs 3bet (BB)'."""
    spot = describe_spot(position, action)
    if spot['kind'] == 'open':
        return action.replace('_', ' ').capitalize()
    return _SPOT_LABELS[spot['kind']].format(spot['villain'])


def _depth_value(stack_depth: str) -> int:
    digits = ''.join(ch for ch in stack_depth if ch.isdigit())
    return int(digits) if digits else 0


class RangeManager:
    """Manages loading and querying poker ranges."""
    
    def __init__(self, ranges_file="ranges.json"):
        """Initialize with path to ranges JSON file."""
        self.ranges_file = Path(ranges_file)
        self.ranges = {}
        self.load_ranges()
    
    def load_ranges(self):
        """Load ranges from JSON file."""
        if not self.ranges_file.exists():
            print(f"Warning: {self.ranges_file} not found. Creating empty ranges.")
            self.ranges = {}
            return
        
        try:
            with open(self.ranges_file, 'r') as f:
                self.ranges = json.load(f)
        except json.JSONDecodeError as e:
            print(f"Error loading ranges file: {e}")
            self.ranges = {}
    
    def get_range(self, position, action, stack_depth="standard"):
        """
        Get a range for given position, action, and stack depth.
        Returns a dictionary mapping Hand objects to action strings (e.g. "call", "3bet").
        For simple ranges, returns {"in_range": "range"} (or similar default).
        Returns None if not found.
        """
        try:
            range_data = self.ranges[position][action][stack_depth]
            
            # Case 1: Simple string range (Binary: In Range vs Fold)
            if isinstance(range_data, str):
                hands = parse_range_notation(range_data)
                # Map all hands to a default "in_range" action
                return {hand: "in_range" for hand in hands}
            
            # Case 2: Complex dict range (Multi-action: 3bet, call, etc)
            elif isinstance(range_data, dict):
                full_range = {}
                for sub_action, sub_range_str in range_data.items():
                    hands = parse_range_notation(sub_range_str)
                    for hand in hands:
                        # If a hand is in multiple sub-ranges (which shouldn't happen ideally),
                        # the last one overwrites. Future: handle mixed strategies.
                        full_range[hand] = sub_action
                return full_range
                
            else:
                print(f"Unknown range data type: {type(range_data)}")
                return None

        except KeyError:
            return None
    
    def get_available_positions(self):
        """Get list of available positions (excludes metadata keys starting with _)."""
        return [k for k in self.ranges.keys() if not k.startswith('_')]

    def get_hands(self, position, action, stack_depth, sub_actions) -> list:
        """Hands of a range whose action is one of `sub_actions`."""
        current = self.get_range(position, action, stack_depth) or {}
        return [hand for hand, act in current.items() if act in sub_actions]

    def get_hand_pool(self, position, action, stack_depth) -> list | None:
        """Hands hero can still hold when this scenario starts; None when any hand is possible."""
        prior = _prior_open_actions(position, action)
        if prior is None:
            return None
        return self.get_hands(position, 'open', stack_depth, prior) or None

    def get_eval_stack_depths(self, position: str) -> list[str]:
        """All stack depths that have at least one scenario for this position, deepest first."""
        depths: set[str] = set()
        for stack_data in self.ranges.get(position, {}).values():
            if isinstance(stack_data, dict):
                depths.update(stack_data.keys())
        return sorted(depths, key=_depth_value, reverse=True)

    def get_eval_scenarios(self, position: str, stack_depth: str) -> list[dict]:
        """All scenarios available for this position/stack depth in eval mode."""
        labels = self.ranges.get('_scenario_labels', {})
        scenarios = []
        for action, stack_data in self.ranges.get(position, {}).items():
            if not isinstance(stack_data, dict) or stack_depth not in stack_data:
                continue
            scenarios.append({
                'action':            action,
                'label':             labels.get(f'{position}/{action}', _action_label(position, action)),
                'available_actions': self.get_available_range_actions(position, action, stack_depth),
            })
        return scenarios

    def get_available_actions(self, position):
        """Get list of available actions for a position, with human-readable labels."""
        if position not in self.ranges:
            return []
        return [
            {"value": action, "label": _action_label(position, action)}
            for action in self.ranges[position].keys()
        ]
    
    def get_available_stack_depths(self, position, action):
        """Get list of available stack depths for a position/action."""
        if position not in self.ranges or action not in self.ranges[position]:
            return []
        return list(self.ranges[position][action].keys())

    def get_available_range_actions(self, position, action, stack_depth):
        """
        Get the specific actions available in a range (e.g. ['3bet', 'call', 'fold']).
        Returns a list of action strings.
        Always includes 'fold' (implicitly).
        """
        try:
            range_data = self.ranges[position][action][stack_depth]
            
            if isinstance(range_data, str):
                return ["in_range"]
            elif isinstance(range_data, dict):
                return list(range_data.keys())
            return []
        except KeyError:
            return []


if __name__ == "__main__":
    # Test range manager
    rm = RangeManager("ranges.json")
    print(f"Available positions: {rm.get_available_positions()}")
    
    if rm.get_available_positions():
        pos = rm.get_available_positions()[0]
        print(f"Actions for {pos}: {rm.get_available_actions(pos)}")
