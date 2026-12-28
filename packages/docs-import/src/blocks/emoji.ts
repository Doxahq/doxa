/** The shortcodes that documentation uses most. Any other one stays as text. */
const EMOJI: Readonly<Record<string, string>> = {
  "+1": "👍", "-1": "👎", "100": "💯", alarm_clock: "⏰", arrow_down: "⬇️", arrow_left: "⬅️", arrow_right: "➡️",
  arrow_up: "⬆️", art: "🎨", beers: "🍻", bell: "🔔", blue_book: "📘", blue_heart: "💙", book: "📖", bookmark: "🔖",
  books: "📚", boom: "💥", brain: "🧠", bug: "🐛", building_construction: "🏗️", bulb: "💡", calendar: "📅", camera: "📷",
  chart_with_upwards_trend: "📈", checkered_flag: "🏁", clap: "👏", clipboard: "📋", closed_lock_with_key: "🔐", cloud: "☁️",
  computer: "💻", confetti_ball: "🎊", construction: "🚧", cookie: "🍪", credit_card: "💳", dart: "🎯", desktop: "🖥️",
  dizzy: "💫", earth_americas: "🌎", electric_plug: "🔌", envelope: "✉️", exclamation: "❗", eyes: "👀", file_folder: "📁",
  fire: "🔥", floppy_disk: "💾", gear: "⚙️", gem: "💎", gift: "🎁", globe_with_meridians: "🌐", green_heart: "💚",
  hammer: "🔨", hammer_and_wrench: "🛠️", handshake: "🤝", heart: "❤️", heavy_check_mark: "✔️", heavy_plus_sign: "➕",
  hourglass: "⌛", house: "🏠", hugging: "🤗", inbox_tray: "📥", information_source: "ℹ️", key: "🔑", label: "🏷️",
  link: "🔗", lock: "🔒", loudspeaker: "📢", mag: "🔍", mailbox: "📫", mega: "📣", memo: "📝", money_with_wings: "💸",
  mortar_board: "🎓", muscle: "💪", no_entry: "⛔", no_entry_sign: "🚫", notebook: "📓", ok_hand: "👌",
  open_file_folder: "📂", orange_book: "📙", package: "📦", paperclip: "📎", partying_face: "🥳", pencil: "📝",
  pencil2: "✏️", phone: "☎️", pray: "🙏", purple_heart: "💜", pushpin: "📌", question: "❓", rainbow: "🌈",
  raised_hands: "🙌", recycle: "♻️", red_circle: "🔴", robot: "🤖", robot_face: "🤖", rocket: "🚀", rotating_light: "🚨",
  satellite: "📡", scroll: "📜", seedling: "🌱", shield: "🛡️", ship: "🚢", smile: "😄", smiley: "😃", snake: "🐍",
  sparkles: "✨", speech_balloon: "💬", star: "⭐", star2: "🌟", stopwatch: "⏱️", sunglasses: "😎", sunny: "☀️", tada: "🎉",
  test_tube: "🧪", thinking: "🤔", thumbsdown: "👎", thumbsup: "👍", toolbox: "🧰", tools: "🛠️", triangular_flag_on_post: "🚩",
  trophy: "🏆", truck: "🚚", unlock: "🔓", video_camera: "📹", warning: "⚠️", wave: "👋", white_check_mark: "✅",
  wink: "😉", wrench: "🔧", x: "❌", yellow_heart: "💛", zap: "⚡",
};

export function replaceEmojiShortcodes(value: string): string {
  if (!value.includes(":")) return value;
  return value.replace(/:([a-z0-9_+-]{1,40}):/g, (match, name: string) => (Object.hasOwn(EMOJI, name) ? EMOJI[name]! : match));
}
