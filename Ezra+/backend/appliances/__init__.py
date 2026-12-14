"""Appliance profiles: everything Ezra needs to know about ONE kind of home appliance.

Ezra is built as a general base (prompts.py: the rules that hold for every appliance) plus
one profile per appliance. Today there is one profile, the TV (appliances/tv.py), and it is
the only one we validate and demonstrate. Adding an appliance later = adding a file here
with the same fields as tv.py and registering it below. Nothing else should need to change.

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
"""
from . import tv

APPLIANCES = {tv.PROFILE["id"]: tv.PROFILE}
DEFAULT = "tv"


def get(appliance_id: str = DEFAULT) -> dict:
    return APPLIANCES.get(appliance_id) or APPLIANCES[DEFAULT]
