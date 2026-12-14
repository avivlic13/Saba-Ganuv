"""Appliance profiles: everything Ezra needs to know about ONE kind of home appliance.

Ezra is built as a general base (prompts.py: the rules that hold for every appliance) plus
one profile per appliance. The user never picks one: there is one button, and the AI says
what the camera shows (the "appliance" field of every answer); turn_mode.py then switches
to the matching profile on its own.
  general  start + fallback for anything without a profile   (appliances/general.py)
  tv       TV + remote, highlight-based menus, press counting (appliances/tv.py)
  ac       air conditioner remote or wall panel               (appliances/ac.py)
Adding an appliance = a file here with the same fields as ac.py, registered below, plus
its id in the "appliance" list of appliances/controls.py CONTROL_TURN and DETECT below.

A profile is a plain dict with:
  id            short id, e.g. "tv"
  name          {lang: name shown/spoken to the user}
  presses       the controls the user can press (the model may only choose from these)
  loop          English instructions for the guidance loop on this appliance (how to look,
                how to choose the next press). Appended to prompts.CORE_RULES.
  context       English hints about common menus/devices ("trust the screen over these")
  phrases       {lang: {press or lead-in id: fixed sentence the APP says}}
  press_words   {lang: {press: short name of the control}}  (used for "press X 3 times")
  locate_words  {press: English description of the control, to find it in a photo}
  turn          (control profiles) the JSON format for turn mode
  tracks_presses  True only for the TV: NavTracker counts arrow presses
"""
from . import ac, general, tv

APPLIANCES = {p["id"]: p for p in (general.PROFILE, tv.PROFILE, ac.PROFILE)}
DEFAULT = "general"
# Names the model may report in "appliance"; "other" stays on the general profile.
DETECT = {"tv": "tv", "ac": "ac", "other": "general"}

# Added to every turn-mode instruction, so whichever profile is active the model keeps
# saying what it sees.
DETECT_RULE = """
WHAT IS IN THE PICTURE: every answer also has "appliance": "tv" for a television, a TV
screen, a TV remote or a set-top box remote; "ac" for an air conditioner, its remote (small
display with a temperature, snowflake or sun icons) or its wall control panel; "other" for
any other device; "unclear" if you cannot tell. Judge from the image AND what the user says.
Every answer also has "thanks": true only when the user THEMSELF just thanked you or said
goodbye (in any words or language: "תודה", "thank you", "спасибо", "شكرا", "bye" ...),
otherwise false.
"""


def get(appliance_id: str = DEFAULT) -> dict:
    return APPLIANCES.get(appliance_id) or APPLIANCES[DEFAULT]
