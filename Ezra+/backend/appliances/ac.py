"""Air conditioner: handheld remote with a small display, or a wall panel (thermostat)."""
from .controls import CONTROL_LOOP, CONTROL_TURN
from .tv import PROFILE as _TV

LOOP = """\
THIS APPLIANCE: an air conditioner. The user controls it with a handheld remote (usually
with a small display showing mode, temperature and fan), or with a control panel on the
wall. The indoor unit may also show the temperature and beeps when it receives a press.
Common goals: turn on or off, cooling or heating, set a temperature, fan speed, swing
(moving flaps), timer, sleep mode.
Reading the display: snowflake = cooling, sun = heating, drop = dry, fan icon = fan only,
A or AUTO = automatic. The big number is the SET temperature, not the room temperature
(some displays show both; the room one is often labelled ROOM or has a house icon).
With a handheld remote, remind the user once to point it at the indoor unit when pressing.
""" + CONTROL_LOOP

CONTEXT = """\
DEVICE CONTEXT (air conditioners in Israel)
- Common brands: Tadiran, Electra, Tornado, Elco, Gree, Samsung, LG, Mitsubishi, Fujitsu.
- MODE cycles through the modes one press at a time; the order differs between remotes.
- Temperature: ▲/▼ or + / -, one degree per press. Usually 16 to 30 degrees.
- ON/OFF is often red or larger, top right or top centre. FAN may be labelled SPEED.
- Wall panels: buttons around a display, sometimes touch buttons that light up.
- Never suggest opening the unit, touching wiring, or anything electrical. For leaks,
  smells, or noise, tell them to turn it off and call a technician.
These are hints. Always trust what you actually see.
"""

LEADS = ("pre_good", "pre_again", "pre_sorry")

PROFILE = {
    "id": "ac",
    "name": {"en": "air conditioner", "he": "מזגן"},
    "turn": CONTROL_TURN,
    "tracks_presses": False,
    "loop": LOOP,
    "context": CONTEXT,
    "phrases": {lang: {k: v for k, v in p.items() if k in LEADS} for lang, p in _TV["phrases"].items()},
}
