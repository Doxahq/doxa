import { LUCIDE_NAMES } from "./lucide-names";

/** Font Awesome names, which GitBook and Mintlify use, that Lucide spells in another way. */
const FONT_AWESOME_TO_LUCIDE: Readonly<Record<string, string>> = {
  "address-book": "bookUser", "address-card": "idCard", "arrow-down-to-line": "arrowDownToLine",
  "arrow-pointer": "mousePointer", "arrow-right-arrow-left": "arrowLeftRight", "arrow-right-to-bracket": "logIn",
  "arrow-right-from-bracket": "logOut", "arrow-rotate-left": "rotateCcw", "arrow-rotate-right": "rotateCw",
  "arrow-trend-down": "trendingDown", "arrow-trend-up": "trendingUp", "arrow-up-right-dots": "trendingUp",
  "arrow-up-right-from-square": "externalLink", "arrows-left-right": "arrowLeftRight", "arrows-rotate": "refreshCw",
  "arrows-spin": "refreshCw", "arrows-up-down": "arrowUpDown", "arrows-up-down-left-right": "move",
  "audit": "clipboardCheck", "bars": "menu", "bars-progress": "listTodo", "barcode-read": "scanBarcode",
  "basket-shopping": "shoppingBasket", "bell-ring": "bellRing", "bolt": "zap", "book-atlas": "book",
  "book-bookmark": "book", "book-open-cover": "bookOpen", "book-open-reader": "bookOpen", "book-sparkles": "bookOpen",
  "box-archive": "archive", "box-open": "packageOpen", "boxes-stacked": "boxes", "brain-circuit": "brainCircuit",
  "bridge": "network", "browser": "appWindow", "browsers": "appWindow", "bullhorn": "megaphone", "bullseye": "target",
  "building-columns": "landmark", "burger": "hamburger", "calendar-days": "calendarDays", "camera-retro": "camera",
  "cart-shopping": "shoppingCart", "certificate": "badgeCheck", "chart-area": "chartArea", "chart-bar": "chartBar",
  "chart-mixed": "chartNoAxesCombined", "chart-simple": "chartNoAxesColumn", "chart-network": "chartNetwork",
  "circle-exclamation": "circleAlert", "circle-info": "info", "circle-nodes": "share2", "circle-question": "circleHelp",
  "circle-xmark": "circleX", "clock-rotate-left": "history", "cloud-arrow-down": "cloudDownload",
  "cloud-arrow-up": "cloudUpload", "code-branch": "gitBranch", "code-commit": "gitCommitHorizontal",
  "code-compare": "gitCompare", "code-merge": "gitMerge", "code-pull-request": "gitPullRequest", "comment": "messageCircle",
  "comments": "messagesSquare", "comment-dots": "messageCircleMore", "credit-card": "creditCard", "cubes": "boxes",
  "cube": "box", "desktop": "monitor", "diagram-project": "workflow", "discord": "messageCircle", "display": "monitor",
  "display-code": "monitor", "dollar": "dollarSign", "earth-americas": "earth", "earth-europe": "earth",
  "ellipsis-vertical": "ellipsisVertical", "envelope": "mail", "envelope-open": "mailOpen", "eye-slash": "eyeOff",
  "file-certificate": "fileBadge", "fire": "flame", "fire-flame-curved": "flame", "flask": "flaskConical", "flask-vial": "testTubes", "file-contract": "fileText", "file-export": "fileOutput", "file-import": "fileInput",
  "file-invoice": "receipt", "file-lines": "fileText", "file-pen": "filePen", "file-pdf": "fileText",
  "file-shield": "shieldCheck", "floppy-disk": "save", "gauge-high": "gauge", "gear": "cog", "gears": "cog",
  "golang": "code", "graduation-cap": "graduationCap", "grid": "layoutGrid", "grid-2": "layoutGrid", "group": "group",
  "hammer": "hammer", "hand-holding-dollar": "handCoins", "hand-point-up": "pointer", "hand-wave": "hand",
  "headset": "headset", "heart-pulse": "heartPulse", "home": "house", "house-chimney": "house", "hourglass-half": "hourglass",
  "id-badge": "idCard", "image-landscape": "image", "images": "images", "industry": "factory", "infinity": "infinity",
  "js": "code", "java": "coffee", "key-skeleton": "key", "language": "languages", "laptop-code": "laptop",
  "layer-group": "layers", "layer-plus": "layers", "life-ring": "lifeBuoy", "lightbulb-on": "lightbulb",
  "link-simple": "link", "linux": "terminal", "list-check": "listChecks", "list-ol": "listOrdered", "list-ul": "list",
  "location-dot": "mapPin", "location-pin": "mapPin", "lock-open": "lockOpen", "magnifying-glass": "search",
  "magnifying-glass-chart": "scanSearch", "magnifying-glass-plus": "zoomIn", "map-location": "mapPinned",
  "markdown": "fileText", "memory": "memoryStick", "message": "messageSquare", "message-bot": "botMessageSquare",
  "messages": "messagesSquare", "microchip": "cpu", "microphone": "mic", "microscope": "microscope", "mobile": "smartphone",
  "mobile-screen": "smartphone", "money-bill": "banknote", "money-bill-transfer": "banknote", "money-bill-trend-up": "trendingUp",
  "mug-hot": "coffee", "network-wired": "network", "node": "server", "node-js": "server", "paintbrush": "paintbrush",
  "palette": "palette", "paper-plane": "send", "paperclip": "paperclip", "parachute-box": "package", "pen-ruler": "pencilRuler",
  "pen-to-square": "squarePen", "pencil": "pencil", "people-group": "users", "percentage": "percent",
  "person-running": "footprints", "phone": "phone", "photo-film": "images", "plug-circle-bolt": "plugZap",
  "puzzle-piece": "puzzle", "python": "code", "question": "circleHelp", "question-circle": "circleHelp",
  "ranking-star": "trophy", "rectangle-list": "layoutList", "rectangle-terminal": "squareTerminal", "refresh": "refreshCw", "robot": "bot",
  "rocket-launch": "rocket", "rotate": "refreshCw", "rust": "cog", "scale-balanced": "scale", "screwdriver-wrench": "wrench",
  "seedling": "sprout", "shapes": "shapes", "share-nodes": "share2", "shield-check": "shieldCheck", "shield-halved": "shieldHalf",
  "shield-keyhole": "shield", "shop": "store", "sidebar": "panelLeft", "sitemap": "network", "sliders": "slidersHorizontal",
  "spider": "bug", "square-check": "squareCheck", "square-poll-vertical": "chartColumn", "stopwatch": "timer",
  "table-cells": "table", "table-columns": "columns2", "tag": "tag", "tags": "tags", "text-size": "aLargeSmall",
  "thumbs-up": "thumbsUp", "thumbtack": "pin", "ticket": "ticket", "toolbox": "toolCase", "tools": "wrench",
  "tower-broadcast": "radioTower", "triangle-exclamation": "triangleAlert", "trash": "trash2", "user-astronaut": "user",
  "user-gear": "userCog", "user-group": "users", "user-shield": "shieldUser", "user-tie": "user", "users-gear": "userCog",
  "vial": "testTube", "vials": "testTubes", "wand-magic": "wandSparkles", "wand-magic-sparkles": "wandSparkles",
  "warehouse": "warehouse", "wave-pulse": "activity", "window": "appWindow", "window-maximize": "appWindow",
  "windows": "appWindow", "wrench-simple": "wrench", "xmark": "x",
};

/** The Doxa icon for a GitBook or Mintlify icon name, or undefined when Doxa has none like it. */
export function doxaIconName(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 60) return undefined;
  const name = value.trim().replace(/^fa-(?:solid |regular |brands |light |duotone )?(?:fa-)?/, "").toLowerCase();
  const mapped = Object.hasOwn(FONT_AWESOME_TO_LUCIDE, name) ? FONT_AWESOME_TO_LUCIDE[name] : undefined;
  if (mapped) return mapped;
  const camel = name.replace(/[-_\s]+([a-z0-9])/g, (_match, character: string) => character.toUpperCase());
  if (LUCIDE_NAMES.has(camel)) return camel;
  // Lucide names given in camelCase already.
  return LUCIDE_NAMES.has(value.trim()) ? value.trim() : undefined;
}

/** An icon value that is the address of a picture, such as `/images/logo.svg`, and not the name of an icon. */
export function isIconAddress(value: string): boolean {
  return /\/|\.(?:svg|png|jpe?g|gif|webp)$/i.test(value.trim());
}
