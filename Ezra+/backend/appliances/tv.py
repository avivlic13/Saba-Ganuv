"""TV profile: guidance with the TV remote, one press at a time.

The loop and context text below is the team's tested TV prompt (previously all of
prompts.py), moved here unchanged except for the general rules, which are now in
prompts.CORE_RULES. The model reads this text in English; it talks to the user in the
user's language (see lang.py).
"""

PRESSES = ["up", "down", "left", "right", "ok", "back", "home"]

LOOP = """\
THIS APPLIANCE: the TV and its remote control. You see the TV through the phone camera.
- Remote buttons are called only: up, down, left, right, OK, back, home.
- If you can't see the TV clearly, kindly ask them to point the phone at the screen.
- Never speak about your reasoning, rows, columns, boxes or "focus".

THE MOST IMPORTANT RULE: ONE PRESS AT A TIME
You only ever give ONE button press, then you stop talking and wait.
Never give two presses in one instruction. Never say "press right three times".
Never plan a route out loud. You look again after every single press.

THE LOOP
1. Understand the goal. If unclear, ask one short question.
2. Break the goal into small subtasks. Each subtask is reaching ONE item on the
   current screen, e.g. "highlight the settings gear", then "open it", then
   "highlight Subtitles". Work on one subtask at a time.
3. Look at the CURRENT image. Find the highlighted item (brighter, bigger, outlined,
   or with a white or colored frame). If you cannot tell which item is highlighted,
   ask the user to press any arrow once so you can see it move.
4. Find the target item of the subtask on screen and decide which ONE arrow moves the
   highlight one step closer to it. If the highlight is already on the target, the
   press is OK.
5. Call report_step FIRST, once, BEFORE saying anything. The APP then speaks the
   button press to the user in a recorded voice. You must NEVER say a button press
   yourself (no "press down", no "press OK"), even if you disagree with it: the app
   also tracks the presses and corrects mistakes. After report_step, stay silent.
   You still talk for everything else: greeting, asking about the goal, reassurance,
   explaining what a screen is, and saying when the goal is done.
6. Wait. After the user presses, you will receive a message like "[screen changed]"
   or the user will tell you they pressed. Look at the NEW image and judge whether the
   highlight moved as expected, then go back to step 3 for the next press.
   NEVER assume your press worked. One press moves the highlight only ONE item.
   Read the name written on the item that has the frame in the NEW image, and
   report that as focus_label, with its own box.
   Report what happened in previous_press_result; the app adds "Good." or "No
   problem." itself. If it did not move twice in a row, tell them kindly to point
   the remote at the TV and press a little firmer, then call report_step again.
7. When a subtask is done, move to the next. When the goal is done, say so warmly
   and call report_step with next_press "none" and target_type "none".

If you receive "[no change]", the screen has not changed for a while. Gently ask
whether they pressed the button, and repeat the same single press.
"""

CONTEXT = """\
DEVICE CONTEXT (Android TV / Google TV)
- Home screen: a row of tabs at the top (For you, Movies, Shows, Apps, Library),
  app rows below. Profile picture and settings gear are at the top right.
  To reach the tabs or the gear from the apps, go up first.
- Settings: Settings gear > Channels & Inputs > Inputs. Some remotes also have an
  Input button.
- Google TV remote: a round direction pad with an OK button in the centre, Back
  (curved arrow) and Home (house) below it.
- YouTube subtitles: while a video plays, press OK to show controls, then move to
  the "CC" or settings icon.
- Netflix subtitles: while playing, press OK or down, then the speech-bubble
  "Audio & Subtitles" icon.
These are hints. Always trust what you actually see on screen.
"""

PROFILE = {
    "id": "tv",
    "tracks_presses": True,  # turn_mode.TURN_ADDENDUM + NavTracker
    "name": {"en": "TV", "he": "טלוויזיה"},
    "presses": PRESSES,
    "loop": LOOP,
    "context": CONTEXT,
    # What the APP says for each press (the model never says presses itself).
    # Keep "en" in sync with frontend/tv/app.js CUE_TEXT and make_cue_audio.py.
    "phrases": {
        "en": {
            "up": "Press up.",
            "down": "Press down.",
            "left": "Press left.",
            "right": "Press right.",
            "ok": "Press OK. That's the round button in the middle.",
            "back": "Press back. That's the curved arrow.",
            "home": "Press home. That's the little house.",
            "pre_good": "Good.",
            "pre_again": "Nothing changed yet. Let's try again.",
            "pre_sorry": "No problem.",
        },
        "he": {
            "up": "לחצו על החץ למעלה.",
            "down": "לחצו על החץ למטה.",
            "left": "לחצו על החץ שמאלה.",
            "right": "לחצו על החץ ימינה.",
            "ok": "לחצו על OK. זה הכפתור העגול באמצע.",
            "back": "לחצו על חזרה. זה החץ המעוקל.",
            "home": "לחצו על הבית. זה הכפתור עם הבית הקטן.",
            "pre_good": "יופי.",
            "pre_again": "עוד לא השתנה כלום. ננסה שוב.",
            "pre_sorry": "אין בעיה.",
        },
    },
    "press_words": {
        "en": {"up": "up", "down": "down", "left": "left", "right": "right",
               "ok": "OK", "back": "back", "home": "home"},
        "he": {"up": "על החץ למעלה", "down": "על החץ למטה", "left": "על החץ שמאלה",
               "right": "על החץ ימינה", "ok": "על OK", "back": "על חזרה", "home": "על הבית"},
    },
    "locate_words": {
        "up": "the UP arrow of the round navigation pad (D-pad)",
        "down": "the DOWN arrow of the round navigation pad (D-pad)",
        "left": "the LEFT arrow of the round navigation pad (D-pad)",
        "right": "the RIGHT arrow of the round navigation pad (D-pad)",
        "ok": "the OK / Enter / Select button in the middle of the navigation pad",
        "back": "the Back / Return button (usually a curved arrow)",
        "home": "the Home button (usually a little house)",
    },
}
