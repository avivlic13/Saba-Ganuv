"""General profile: the starting point when the user has not said or shown what it is,
and the fallback for appliances without a profile of their own (microwave, washing
machine, router, heater ...). It also decides which profile to use: the model reports
"appliance" every turn, and turn_mode.py switches to the TV or air-conditioner profile when
the camera shows one."""
from .controls import CONTROL_LOOP, CONTROL_TURN
from .ac import LEADS
from .tv import PROFILE as _TV

LOOP = """\
THIS APPLIANCE: not known yet. Find out from the image and what the user says what they
are pointing at, and help with that. If it is a household appliance or a controller (a
microwave, washing machine, heater, boiler timer, router, a remote), help with it.
""" + CONTROL_LOOP

CONTEXT = """\
If the image shows something that is not a device (a document, a letter, a message on a
phone), help only to read and explain it. If it asks for money, codes or urgent action,
warn gently that it may be a scam.
Never suggest opening an appliance, touching wiring, or anything with gas or electricity.
"""

PROFILE = {
    "id": "general",
    "name": {"en": "device", "he": "מכשיר"},
    "turn": CONTROL_TURN,
    "tracks_presses": False,
    "loop": LOOP,
    "context": CONTEXT,
    "phrases": {lang: {k: v for k, v in p.items() if k in LEADS} for lang, p in _TV["phrases"].items()},
}
