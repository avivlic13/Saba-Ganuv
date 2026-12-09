"""Offline unit checks for the press tracker (backend/step_validator.py). No API key needed.

Boxes are taken from real model output on the simulated TV in sim_tv_loop.py
(highlight on YouTube, target Spotify one row down and one column left).

Run (from clearguide-ai/):
    .venv/bin/python tests/test_step_validator.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from step_validator import NavTracker  # noqa: E402

YOUTUBE = [393, 275, 536, 497]
SPOTIFY = [546, 69, 665, 267]


def step(press, result, focus=None, target=SPOTIFY, target_type="tv_ui_element"):
    return {"target_type": target_type, "target_label": "Spotify", "focus_bbox_norm": focus,
            "target_bbox_norm": target, "next_press": press, "previous_press_result": result}


def test_first_look_keeps_useful_arrow():
    assert NavTracker().check(step("down", "first_step", YOUTUBE)) == ("down", None)


def test_first_look_fixes_wrong_arrow():
    press, note = NavTracker().check(step("right", "first_step", YOUTUBE))
    assert press in ("down", "left") and note


def test_model_claims_arrival_too_early():
    n = NavTracker()
    n.check(step("down", "first_step", YOUTUBE))
    n.mark_user_acted("screen_changed")
    # model copies the target box as the highlight box and says OK after one press
    press, note = n.check(step("ok", "moved_as_expected", SPOTIFY))
    assert press == "left" and note


def test_reaches_ok_by_count():
    n = NavTracker()
    n.check(step("down", "first_step", YOUTUBE))
    n.mark_user_acted("screen_changed")
    n.check(step("left", "moved_as_expected"))
    n.mark_user_acted("screen_changed")
    assert n.check(step("ok", "moved_as_expected")) == ("ok", None)


def test_phone_signal_beats_model_did_not_move():
    n = NavTracker()
    n.check(step("down", "first_step", YOUTUBE))
    n.mark_user_acted("screen_changed")  # phone saw the screen change
    n.check(step("left", "did_not_move"))  # model wrongly says nothing moved
    assert n.effective_result == "moved_as_expected"


def test_no_change_repeats_same_press():
    n = NavTracker()
    n.check(step("left", "first_step", YOUTUBE))
    n.mark_user_acted("no_change")
    assert n.check(step("down", "moved_as_expected"))[0] == "left"


def test_same_turn_recall_does_not_count_twice():
    n = NavTracker()
    n.check(step("down", "first_step", YOUTUBE))
    n.mark_user_acted("screen_changed")
    first = n.check(step("left", "moved_as_expected"))
    again = n.check(step("down", "moved_as_expected"))  # second call, no new user action
    assert first[0] == again[0] == "left"


def test_goal_done_before_ok_becomes_ok():
    n = NavTracker()
    n.check(step("down", "first_step", YOUTUBE))
    n.mark_user_acted("screen_changed")
    n.check(step("left", "moved_as_expected"))
    n.mark_user_acted("screen_changed")
    press, note = n.check({"target_type": "none", "next_press": "none",
                           "previous_press_result": "moved_as_expected"})
    assert press == "ok" and note


if __name__ == "__main__":
    tests = [(k, v) for k, v in globals().items() if k.startswith("test_")]
    for name, fn in tests:
        fn()
        print("pass ", name)
    print(f"{len(tests)} passed")
