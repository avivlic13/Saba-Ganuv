// Televisions, their remotes, and the set-top boxes used in Israel.
// Sources (read 24 Dec 2026): Samsung support (source, shortcuts, subtitles, Hebrew menu names), LG support (Magic Remote by year),
// Google TV help (captions), TCL support (inputs), yes accessibility page (subtitles). HOT, Partner and Cellcom publish no button guide we could find,
// so there are no facts for them beyond the general ones.
export default {
  name: "טלוויזיה", ready: true,
  expect: "In: the goal, a photo of the TV screen, and the earlier presses. Out: exactly one next press, chosen from what is highlighted on the screen now.",
  locate: `This is a television or set-top box remote. Read the printed label or symbol of each button before you answer. Give the box of the button that is pressed, not of a label next to it.
volume: + and - marked VOL, or a speaker, or a rocker. channel: marked CH, P, or arrows with P between them. A rocker is one button for two directions: "up" is its upper half, "down" its lower half. The + and - of the volume are never the channel.
mute = speaker crossed out, or MUTE. input = SOURCE, INPUT, TV/AV, or an arrow entering a rectangle. subtitles = SUBTITLE, SUBT, CC, or a rectangle with lines of text. home = a house. back = a curved arrow, BACK, RETURN, EXIT only if there is no other. settings = a gear. ok = the centre of the arrow ring. power = circle with a line.
Two remotes are common in Israeli homes, one for the TV and one for the box. Report only what is printed on this one.`,
  facts: [
    { text: "Many homes in Israel have a set-top box or streamer (yes, HOT, Partner, Cellcom, sting) connected to the TV. The box has its own menu and usually its own remote. The TV's own menu does not change what the box shows." },
    { topics: ["input", "picture"], text: "'No signal' usually means the TV is on the wrong source or the box is off. The box is one of the HDMI sources." },
    { topics: ["subtitles", "language"], text: "Subtitles belong to whatever is playing: in Netflix, YouTube and other apps open them from the player (press ok or down while the video plays, then the item with a speech bubble or 'כתוביות'), not from the TV settings. For live channels, open them on the box." },
    { topics: ["apps"], text: "Apps are in a row on the home screen. If the app is not visible, move along the row." },
    { brands: ["samsung"], topics: ["input", "picture"], text: "Samsung with the small smart remote has no source button: home, then left to the side menu (תפריט), then connected devices (מכשירים מחוברים), then the source. Older remotes have a SOURCE button at the top." },
    { brands: ["samsung"], topics: ["subtitles"], text: "Samsung subtitles for TV channels: home, menu (תפריט), settings (הגדרות), all settings (כל ההגדרות), general and privacy (כללי ופרטיות), accessibility (נגישות), subtitle settings (הגדרות כתוביות), subtitles (כתוביות)." },
    { brands: ["samsung"], topics: ["sound"], text: "On the small Samsung remote the volume button is a rocker. Pressing it straight in turns the sound off and on." },
    { brands: ["lg"], topics: ["input", "picture"], text: "LG 2020 and 2021 remotes have an input button. On the 2025 remote, hold the button of the Home Hub to choose a source." },
    { brands: ["lg"], text: "LG: the gear button opens quick settings at the side of the screen. Moving the LG remote shows a pointer, and the arrows bring the normal highlight back." },
    { brands: ["google", "android", "sony", "tcl", "hisense", "xiaomi", "philips"], topics: ["subtitles"], text: "Google TV and Android TV subtitles: settings (הגדרות), accessibility (נגישות), captions (כתוביות), then turn on the display." },
    { brands: ["google", "android", "tcl", "sony"], topics: ["input", "picture"], text: "Google TV without an input button: settings button, then inputs (כניסות), then the source." },
    { brands: ["yes"], topics: ["subtitles"], text: "yes box: the button with a question mark opens the programme information, and the subtitle language is changed there with the arrows. Confirm with the yes button in the centre." },
    { brands: ["yes"], text: "On yes remotes the button with the word yes in the centre is ok, and it also opens the main menu." },
  ],
  examples: [
    { in: "goal: open YouTube. Home screen, Netflix is highlighted, YouTube is two places to its right", out: { highlighted: "Netflix", target_text: "YouTube", press: "right" } },
    { in: "goal: open YouTube. YouTube is highlighted", out: { highlighted: "YouTube", target_text: "YouTube", press: "ok" } },
    { in: "goal: Hebrew subtitles. A film is playing, no menu on the screen", out: { highlighted: "", target_text: "", press: "ok" } },
  ],
  // Buttons that some remotes do not have, and what does the same thing there. Used by the app itself.
  instead: [
    { brands: ["samsung"], action: "mute", role: "volume_up", with: "volume_down", say: "לחצו פעם אחת פנימה, על אמצע הכפתור המסומן בתמונה. זה כפתור הקול, ולחיצה פנימה משתיקה או מחזירה את הקול." },
  ],
};
