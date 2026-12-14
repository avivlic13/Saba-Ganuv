"""Languages Ezra talks to the user in. MVP: Hebrew (default) and English.

The model always reads its instructions in English (they were written and tested that
way); LANGS[lang]["instruction"] tells it which language to use with the user. Fixed
sentences that the app says itself are in LANGS[lang]["say"] and in the appliance profile.

To add a language later (Russian, Arabic): copy the "he" entry, translate, and add the
same language to the appliance profile's "phrases" and "press_words" and to
frontend/tv/app.js (UI and CUE_TEXT).
"""

DEFAULT = "he"

LANGS = {
    "en": {
        "name": "English",
        "bcp47": "en-US",
        "instruction": "",
        "say": {
            "hello": "Hello! Point your phone at the device or its remote, and tell me what you would like to do.",
            "again": "I didn't quite catch that. Could you say it again?",
            "point_remote": "Point the camera at your remote control, and I'll show you the button.",
            "no_remote": "I could not see the remote, but that's fine.",
            "back_to_tv": "Then point the camera back at the TV.",
            "see_remote": "I see your remote.",
            "press_n": "Press {press} {n} times.",
            "still": "The display still shows {value}. Press {label}.",
            "bye": "You're welcome! Goodbye.",
        },
    },
    "he": {
        "name": "עברית",
        "bcp47": "he-IL",
        "instruction": """\
LANGUAGE: HEBREW
The user speaks Hebrew. Everything you say to the user (spoken words, and the "say",
"goal" and "subtask" fields, which are shown on their screen) must be in simple, everyday
Hebrew, addressed in the plural form ("לחצו", "תגידו") so it fits everyone. Do this even when
the TV menus are in English or another language. When you mention an item on the screen,
say its name exactly as it is written on the screen (for example "Settings" or "הגדרות").
Write focus_label and target_label exactly as written on the screen. Keep JSON field names
and enum values (next_press, target_type, ...) in English. The "heard" field is what the
user said, in the language they said it. Never switch to another language unless the user
does. Remote buttons in Hebrew: למעלה, למטה, ימינה, שמאלה, OK, חזרה, בית.
""",
        "say": {
            "hello": "שלום! כוונו את הטלפון אל המכשיר או אל השלט שלו, וספרו לי מה תרצו לעשות.",
            "again": "לא שמעתי טוב. אפשר להגיד שוב?",
            "point_remote": "כוונו את המצלמה אל השלט, ואראה לכם את הכפתור.",
            "no_remote": "לא הצלחתי לראות את השלט, אבל זה בסדר.",
            "back_to_tv": "עכשיו כוונו את המצלמה בחזרה אל הטלוויזיה.",
            "see_remote": "אני רואה את השלט שלכם.",
            "press_n": "לחצו {n} פעמים {press}.",
            "still": "התצוגה עדיין מראה {value}. לחצו על {label}.",
            "bye": "בשמחה! להתראות.",
        },
    },
}


def get(lang: str) -> str:
    """Normalise a requested language to one we support."""
    lang = (lang or "").lower()[:2]
    return lang if lang in LANGS else DEFAULT
