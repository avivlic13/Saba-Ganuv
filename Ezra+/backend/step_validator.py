"""Server-side navigation tracker: keeps the model's single presses honest.

Testing showed the model's bounding boxes are good when it first looks at a screen, but on
later steps it often ASSUMES its press worked (reporting the target as highlighted after one
press when two were needed) or picks the wrong arrow. So the server keeps its own count:

  1. At the start of a subtask (or after something unexpected) it measures how many rows and
     columns the target is from the highlight, using the model's boxes.
  2. Each time the model confirms the highlight moved, the server subtracts that press.
  3. The next press is chosen from what is left: an arrow toward the target, or OK at zero.

The model still does the looking (did the highlight move? what screen is this?) and the
talking; the server does the counting.
"""
from typing import Optional, Tuple

ARROWS = {"up", "down", "left", "right"}
# Effect of a press on (rows, cols) still to go. rows>0 means the target is further down.
MOVE = {"down": (-1, 0), "up": (1, 0), "right": (0, -1), "left": (0, 1)}

PHRASES = {
    "up": "Press up.",
    "down": "Press down.",
    "left": "Press left.",
    "right": "Press right.",
    "ok": "Press OK, the round button in the middle.",
    "back": "Press back, the curved arrow.",
    "home": "Press home, the little house.",
}


def _box(b) -> Optional[Tuple[float, float, float, float]]:
    if not isinstance(b, (list, tuple)) or len(b) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = (float(v) for v in b)
    except (TypeError, ValueError):
        return None
    if xmax <= xmin or ymax <= ymin:
        return None
    return ymin, xmin, ymax, xmax


def measure(step: dict) -> Optional[Tuple[int, int]]:
    """Rows/columns from the highlight to the target, from the model's boxes."""
    f, t = _box(step.get("focus_bbox_norm")), _box(step.get("target_bbox_norm"))
    if not f or not t:
        return None
    fh, fw = f[2] - f[0], f[3] - f[1]
    dy = (t[0] + t[2]) / 2 - (f[0] + f[2]) / 2
    dx = (t[1] + t[3]) / 2 - (f[1] + f[3]) / 2
    # Item spacing is roughly the item size plus a small gap.
    return round(dy / (fh * 1.1)), round(dx / (fw * 1.1))


def _directions(rows: int, cols: int) -> dict:
    d = {}
    if rows:
        d["down" if rows > 0 else "up"] = abs(rows)
    if cols:
        d["right" if cols > 0 else "left"] = abs(cols)
    return d


class NavTracker:
    def __init__(self):
        self.target: Optional[str] = None
        self.remaining: Optional[Tuple[int, int]] = None
        self.last_press: Optional[str] = None
        self.user_acted = False  # set when the screen changed or the user spoke since last check
        # What the phone observed since the last check: "screen_changed", "no_change" or
        # "speech". The phone's pixel-change detection is objective; the model's own
        # "did it move?" judgement turned out unreliable, so the phone's signal wins.
        self.event: Optional[str] = None
        self.effective_result: Optional[str] = None

    def mark_user_acted(self, event: str = "speech"):
        self.user_acted = True
        self.event = event

    def _reset(self):
        self.target = None
        self.remaining = None
        self.last_press = None

    def check(self, step: dict) -> Tuple[str, Optional[str]]:
        """Return (press_to_say, correction_note); note is None when the model's press is kept."""
        press = str(step.get("next_press") or "none").lower()
        self.effective_result = step.get("previous_press_result")
        # Goal declared done right after an arrow: the item is only highlighted, not opened.
        if (step.get("target_type") == "none" and self.last_press in MOVE
                and self.remaining is not None and self.user_acted):
            my, mx = MOVE[self.last_press]
            if (self.remaining[0] + my, self.remaining[1] + mx) == (0, 0):
                self.user_acted = False
                self.remaining = (0, 0)
                self.last_press = "ok"
                self.effective_result = "moved_as_expected"
                return "ok", "the item is highlighted but not opened yet, so press OK first"
        # "none" with a TV target (not "goal done") gets checked too: the model sometimes
        # reports no press when the highlight is already on the target and OK is due.
        if step.get("target_type") != "tv_ui_element" or press not in ARROWS | {"ok", "none"}:
            self._reset()
            return press, None

        target = (step.get("target_label") or "").strip().lower()
        result = step.get("previous_press_result")
        if self.user_acted and self.event == "screen_changed" and result == "did_not_move":
            result = "moved_as_expected"  # the phone saw the screen change
        elif self.user_acted and self.event == "no_change" and result == "moved_as_expected":
            result = "did_not_move"  # the phone saw nothing change
        self.effective_result = result
        same_subtask = target == self.target and self.remaining is not None

        acted, self.user_acted = self.user_acted, False
        if same_subtask and not acted:
            # Another call in the same turn (the model re-asking or arguing): nothing has
            # happened on screen since our last answer, so the answer stays the same.
            source = "count"
        elif same_subtask and self.last_press in MOVE and result == "moved_as_expected":
            my, mx = MOVE[self.last_press]
            self.remaining = (self.remaining[0] + my, self.remaining[1] + mx)
            source = "count"
        elif same_subtask and result == "did_not_move":
            source = "count"  # press didn't register; still the same distance
        else:
            # New subtask, first look, new screen, or moved the wrong way: measure afresh.
            self.target = target
            self.remaining = measure(step)
            source = "measured"

        if self.remaining is None or (press == "none" and source == "measured"):
            self.last_press = press
            return press, None

        rows, cols = self.remaining
        needed = _directions(rows, cols)
        if not needed:
            want = "ok"
        elif result == "did_not_move" and self.last_press in needed:
            want = self.last_press  # the press didn't register: repeat the same one
        elif press in needed:
            want = press  # the model's arrow is one of the useful ones: keep its choice of order
        else:
            want = max(needed, key=needed.get)
        self.last_press = want

        if want == press:
            return press, None
        if source == "count":
            if want == "ok":
                note = (f"counting the presses so far, the highlight should now be on "
                        f"{step.get('target_label')}, so press OK")
            else:
                note = (f"counting the presses so far, {step.get('target_label')} is still "
                        f"{' and '.join(needed)} from the highlight; one press moves only one item")
        else:
            note = (f"{step.get('target_label')} is {' and '.join(needed) + ' from' if needed else 'right on'} "
                    f"the highlight")
        return want, note
