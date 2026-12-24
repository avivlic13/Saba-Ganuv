// Air conditioners: hand-held remotes and controllers on the wall.
// Sources: 12 product photos of remotes sold in Israel, 6 photos of a Samsung wall controller (24 Dec 2026), Samsung MWR-WE13N manual.
export default {
  name: "מזגן", ready: true,
  expect: "In: a photo of the controller. Out: the mode and the set temperature that the display shows now. Which button to press is decided by the app, not by you.",
  display: `LCD displays often show every symbol faintly all the time. Only symbols that are clearly DARK (as dark as the digits) are active. Compare the darkness of all the mode symbols with each other before you answer. If you cannot tell, answer "unclear".
There are two kinds of display. Look for both.
1. The mode is a SYMBOL: snowflake = cool, sun = heat, drop = dry, fan blades = fan, letter A or circle of arrows = auto.
2. The mode is a WORD, with no symbol at all: Cool, Cold, קירור, קור = cool. Heat, Hot, Heating, חימום, חום = heat. Dry, Dehumidify, ייבוש = dry. Fan, Fan only, Vent, אוורור, מאוורר = fan. Auto, אוטומטי = auto. The word stands alone on the display, usually in a row above or beside the temperature. It can be at the left, the middle or the right of that row. One such word IS the mode, and a missing sun or snowflake does not matter. Copy it to "mode_text" exactly as written. For a symbol, or for no mode, "mode_text" is "".
Words printed on the buttons or on the case (Mode, Fan Speed, Timer, Swing, Set) are never the mode.
If the digits are not dark either, or the display is blank, the unit is off. In fan mode the temperature is often not shown, and that is normal.
Do not be fooled: a light bulb (round top, narrow base) is the backlight, NOT a sun. The word AUTO next to a fan, fan-speed bars or air-flow arrows is the fan speed, NOT the mode. AUTO is the mode only when it stands where the mode word or mode symbol stands. A small fan with speed bars beside it is the fan speed, NOT fan mode. If neither a real mode symbol nor a mode word is on the display, answer "not_shown". If exactly one real mode symbol is darker than the others, that is the mode, even if the picture is blurry. If several mode symbols are equally dark, answer "unclear".`,
  locate: `This is the button area of an air conditioner controller. Read the printed label or symbol of each button before you answer. A label is often printed ABOVE or BELOW its button: look at the spacing of the whole column to see which label belongs to which button, and give the box of the button that is pressed, not of the label. The box must be centred on the printed symbol when the symbol is on the button itself, also for arrows on a round ring.
mode = printed MODE or מצב, never a button with only a fan on it (that is the fan speed). A finger may cover part of the button: the button still counts, and the box covers the whole button. temp_up and temp_down = + and -, or up and down arrows, for the temperature (not for swing, timer or fan). If one long button does both, temp_up is its upper half and temp_down its lower half.`,
  facts: [
    { text: "Each press on the mode button moves to the next mode. The order differs between brands, so press until the wanted mode is on the display." },
    { text: "The display of a hand-held remote shows what the remote believes, not what the unit does." },
    { brands: ["samsung"], text: "Samsung wall controllers show the mode as one word (Auto, Cool, Dry, Fan, Heat) above the temperature. There is no sun or snowflake." },
  ],
  examples: [
    { in: "dark digits 24, above them the word Heat, below a small fan with bars", out: { mode: "heat", mode_text: "Heat", temperature: 24 } },
    { in: "the word Auto above the digits 24, a small fan with bars at the bottom left", out: { mode: "auto", mode_text: "Auto", temperature: 24 } },
    { in: "the word Fan, no large digits", out: { mode: "fan", mode_text: "Fan", temperature: null } },
    { in: "dark snowflake, digits 22, the word AUTO beside a fan", out: { mode: "cool", mode_text: "", temperature: 22 } },
  ],
};
