"""A small written catalog of common TV remotes (Israel, 2026).

Used in turn mode when the app asks the user to point the camera at the remote:
  1. The first time, the model names which remote it sees (REMOTES[...]["id"]), using the
     "looks" text. The session remembers it.
  2. When looking for a button, the model gets that remote's "buttons" text, so it knows
     where Home, Back and OK usually sit on it.

This is text, not photos: the model recognises remotes from the camera on its own, and a
text layout is enough for it to find the right button. Layouts differ between years and
models, so everything here is phrased as "usually" and the photo always wins.

To add a remote: copy an entry, give it a new id, and describe how it looks and where the
buttons are. Team members can add photos of their own remotes later (see README).
"""

REMOTES = [
    {
        "id": "samsung",
        "name": "Samsung Smart Remote / SolarCell remote",
        "looks": "Slim black or white remote, few buttons, a round navigation ring with a "
                 "button in the middle; recent ones have a solar panel on the back; "
                 "'SAMSUNG' written on it.",
        "buttons": "OK is the button in the middle of the round ring. Under the ring there is "
                   "usually a row of three buttons: Back (curved arrow) on the left, Home "
                   "(little house) in the middle, Play/Pause on the right. Volume and channel "
                   "are rocker keys lower down.",
    },
    {
        "id": "lg_magic",
        "name": "LG Magic Remote",
        "looks": "Curved remote shaped like a wand, a scroll wheel in the middle of the "
                 "arrow ring, often brand logos (Netflix, Disney+) as buttons; 'LG' on it.",
        "buttons": "OK is pressing the scroll wheel in the middle of the arrow ring. Back "
                   "(curved arrow) and Home (little house) are usually small buttons right "
                   "under or beside the wheel. Arrows are the four edges of the ring.",
    },
    {
        "id": "google_tv",
        "name": "Google TV / Android TV remote (Chromecast, Sony, TCL, Xiaomi, Hisense, "
                "Israeli Android boxes)",
        "looks": "Small pill-shaped remote, round ring of arrows with a center button, a "
                 "Google Assistant / microphone button, often a YouTube and Netflix button.",
        "buttons": "OK is the center of the ring. Under the ring: Back (left arrow or curved "
                   "arrow) on the left and Home (house or circle) next to it; the Assistant "
                   "(microphone) button is near them.",
    },
    {
        "id": "apple_tv",
        "name": "Apple TV Siri Remote",
        "looks": "Silver or black aluminium remote with a round clickpad at the top, very few "
                 "buttons.",
        "buttons": "Arrows are pressing the edges of the round clickpad (up, down, left, "
                   "right); OK is pressing its center. Under the clickpad: Back ('<' arrow) "
                   "on the left and the TV / Home button (TV screen icon) on the right.",
    },
    {
        "id": "fire_tv",
        "name": "Amazon Fire TV remote",
        "looks": "Small black remote with a round ring and an Alexa (microphone) button at the "
                 "top.",
        "buttons": "OK is the center of the ring. Under the ring: Back (curved arrow) on the "
                   "left, Home (house) in the middle, Menu (three lines) on the right.",
    },
    {
        "id": "il_cable",
        "name": "Israeli cable / satellite box remote (yes, HOT, Cellcom TV, Partner TV)",
        "looks": "Long remote with a number pad, four colored buttons (red, green, yellow, "
                 "blue), a round ring of arrows with OK in the middle, often the provider's "
                 "logo (yes, HOT, Cellcom, Partner) and Hebrew labels.",
        "buttons": "OK is in the middle of the arrow ring. Home or the main menu may be "
                   "labeled with a house, 'בית', 'תפריט' or 'Menu', usually near the ring. Back "
                   "may be labeled 'חזרה', 'Back' or a curved arrow, usually beside the ring.",
    },
    {
        "id": "generic_tv",
        "name": "Basic TV remote (any brand)",
        "looks": "Any other remote: number pad, volume and channel keys, arrows with OK.",
        "buttons": "OK is in the middle of the arrows. Home may be a house or 'Home'; Back "
                   "may be 'Back', 'Return' or a curved arrow; usually near the arrows.",
    },
]

BY_ID = {r["id"]: r for r in REMOTES}


def catalog_text() -> str:
    """Short text listing every remote: id, name and how to recognise it."""
    return "\n".join(f'- "{r["id"]}": {r["name"]}. Looks: {r["looks"]}' for r in REMOTES)


def layout_text(remote_id: str) -> str:
    r = BY_ID.get(remote_id)
    return f'{r["name"]}: {r["buttons"]}' if r else ""
