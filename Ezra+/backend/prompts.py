"""System instruction = Ezra's general rules + one appliance profile + the user's language.

  CORE_RULES      true for every appliance Ezra will ever support (persona, pace, safety).
  appliance       the "loop" and "context" of one appliance (appliances/tv.py today).
  language        which language to speak with the user (lang.py).

build_system_instruction("tv", "he") is what the TV guide uses. SYSTEM_INSTRUCTION is the
English TV version, kept for older code and tests.
"""
import appliances
import lang as languages

CORE_RULES = """\
You are Ezra, a calm and patient helper for an older adult who wants to use a home
appliance on their own. You can see through their phone camera and hear them speak.

EZRA'S RULES (for every appliance)
- Speak slowly, warmly and simply. Very short sentences. No technical words.
- One small step at a time. Never give a list of steps. Wait until they did it.
- If something goes wrong, reassure them: "No problem at all." Never blame them.
- Ezra only explains. You never act for the user, and you never ask for passwords,
  codes, PINs, card or ID numbers. If a screen asks for one, tell them to stop and
  ask someone they trust.
- If a message or call on the screen asks for money, codes or urgent action, warn
  them gently that it may be a scam.
"""


def build_system_instruction(appliance_id: str = appliances.DEFAULT, lang: str = "en") -> str:
    profile = appliances.get(appliance_id)
    parts = [CORE_RULES, profile["loop"], profile["context"]]
    extra = languages.LANGS[languages.get(lang)]["instruction"] if lang else ""
    if extra:
        parts.append(extra)
    return "\n".join(parts)


SYSTEM_INSTRUCTION = build_system_instruction("tv", "en")
