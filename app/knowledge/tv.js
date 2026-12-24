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
  // Types of remote, from 13 product photos of remotes sold in Israel (24 Dec 2026). The first reading says which type it is,
  // and only the text of that type is given when the buttons are looked for. none = buttons that this type does not have.
  families: {
    samsung_slim: { brand: "samsung", none: ["input"], look: "slim, almost no buttons, no number keys, a large ring near the top, and two short horizontal bars side by side for volume and channel. Also copies with another name on them",
      buttons: "The left bar is the volume and the right bar is the channel. They are thin raised strips, on some remotes shiny, with + - or VOL CH printed near them. Give the box of the strip itself, never of the row of round buttons above it. up = the upper half of the strip, down = its lower half, each as wide as the whole strip. The button with 123 opens numbers on the screen. There is no mute button and no input button: leave them out." },
    samsung_classic: { brand: "samsung", look: "straight, number keys at the top, SOURCE at the top right, a VOL rocker on the left and a CH rocker on the right with MUTE between them",
      buttons: "The rockers have + and - at their ends. The symbol in the middle of the arrows is ok, NOT input: input is SOURCE at the top right." },
    lg_magic: { brand: "lg", look: "rounded and wide in the middle, a scroll wheel inside a ring, number keys above it",
      buttons: `There are two power buttons at the top. The one alone at the left turns on the TV: that is power. The one at the right (a power sign on a small box, or STB POWER) belongs to the set-top box: never return it, and it is NOT input.
Under the number keys there are three columns. Left column: + (volume_up), a speaker or VOL, - (volume_down). Middle: mute, and a microphone below it. Right column: an arrow up (channel_up), a small screen or CH, an arrow down (channel_down). These + - and arrows are dark on dark and hard to see, but they are there: the speaker and the small screen are only labels between them.
input = the cable plug, in the middle just below the ring, between two application buttons. Some models have no such button.` },
    yes_box: { brand: "yes", none: ["power", "input"], look: "the word yes in the centre of the arrow ring, and three small keys TV, yes, AMP at the very top",
      buttons: "Left pair, one above the other, under the number keys: the upper one has a rising wedge = volume_up, the lower one has - = volume_down. Right pair: + = channel_up, - = channel_down. Careful, the + here is the CHANNEL, not the volume. mute = the oval with a crossed sign between the two pairs. ok = the word yes in the ring. The keys TV, yes, AMP and AV at the top choose which device is controlled: they are not power and not input, so leave power and input out." },
    cellcom_box: { brand: "cellcom", look: "a star in a white circle below a large ring, number keys at the bottom, and a power sign with the letters TV in it at the top left",
      buttons: "power = the one with the letters TV, at the top left. The other power sign, at the top right, belongs to the box: never return it. input = the arrow into a rectangle, between them. VOL and CH are long rockers without + and -: up = upper half, down = lower half. mute = the crossed speaker at the bottom left, beside 0. home = the star." },
    google_tv: { brand: "google", look: "a large light ring with OK, a house in a white circle below it, a microphone above it, no number keys",
      buttons: "input = the arrow into a rectangle at the top right. settings = the gear below it. mute = the speaker between the VOL and CH rockers." },
    vidaa: { brand: "hisense", look: "rows of round white application buttons at the top, INPUT at the top right, number keys at the bottom, SUBTITLE near the middle",
      buttons: "mute = the crossed speaker below the house, between the VOL and CH rockers. subtitles = SUBTITLE below the VOL rocker." },
    universal: { brand: "", look: "many small keys with the name printed above each key",
      buttons: "Each name belongs to the key BELOW it. mute is often at the top right, input at the left above the arrows, subtitles = SUB-T or SUBTITLE near the bottom." },
  },
  facts: [
    { brands: ["cellcom"], text: "Cellcom TV: the star button is the home button of the box. LIVE goes to the live channels, VOD to the library." },
    { topics: ["subtitles"], text: "If the remote has a button marked SUBTITLE, SUB-T, CC or CAPTION, it is the short way to the subtitles." },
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
  // Where a type of remote works differently from "press the button". Used by the app itself. Both halves of the bar are marked.
  instead: {
    samsung_slim: {
      mute: { bar: "volume", say: "לחצו פעם אחת פנימה, על אמצע הכפתור המסומן בתמונה. זה כפתור הקול, ולחיצה פנימה משתיקה או מחזירה את הקול." },
      volume_up: { bar: "volume", say: "דחפו את הכפתור המסומן בתמונה כלפי מעלה, שוב ושוב, עד שהקול חזק מספיק." },
      volume_down: { bar: "volume", say: "דחפו את הכפתור המסומן בתמונה כלפי מטה, שוב ושוב, עד שהקול שקט מספיק." },
      channel_up: { bar: "channel", say: "דחפו את הכפתור המסומן בתמונה פעם אחת כלפי מעלה. זה כפתור הערוצים." },
      channel_down: { bar: "channel", say: "דחפו את הכפתור המסומן בתמונה פעם אחת כלפי מטה. זה כפתור הערוצים." },
    },
  },
};
