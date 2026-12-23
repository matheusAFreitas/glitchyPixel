"use strict";
/* glitchyPixel: os estilos prontos de texto. `text` tem só o que difere de Lettering.BASE, e
   mode é a mistura da camada, se não for a normal. `say` são frases que combinam com o
   estilo, e a primeira é a que aparece no texto novo. Com `date`, antes dela vem o dia da foto. */
const TEXT_STYLES = {
  "Dreamcore": {
    say: ["are you lost?", "you were here before", "it was all a dream", "do you remember?", "the door is open", "stay a little longer", "somewhere in a dream", "have you dreamed of this place?"],
    text: { font: "italic", caps: "low", size: 74, track: 3, ink: "#fff6fb", glow: 52, glowInk: "#ff9fdc", blur: 3, charm: "spark", charms: 7 }
  },
  "Weirdcore": {
    say: ["you've been\nhere before", "where did\neveryone go?", "this is not\nthe right door", "something\nis missing", "the exit is\nnot here", "do not\ntrust the sky", "there is\nno one here"],
    text: { font: "sans", caps: "low", size: 62, lead: 80, edge: 9, pixel: 5 }
  },
  "Breakcore": {
    say: ["BREAKCORE\nブレイクコア", "180 BPM\n全力", "NO SIGNAL\n信号なし", "TOO FAST\n速すぎる", "RESTART\nリスタート", "SYSTEM\nCRASH", "LOST TAPE\n記憶"],
    text: { font: "dela", caps: "up", size: 100, track: -4, lead: 84, edge: 5, slice: 46, split: 9, echo: 3, echoX: 16, echoY: 14, echoLook: "hollow" }
  },
  "Glitchcore": {
    say: ["glitched out", "signal lost", "brain error", "hyper pop", "too much\nscreen time", "r u real?", "404 feelings"],
    text: { font: "wide", caps: "mix", size: 80, fill: "two", ink: "#ff1fa8", ink2: "#25f4ff", edge: 6, slice: 34, split: 8, scan: 30, echo: 2, echoX: 10, echoY: 10, echoLook: "solid", echoInk: "#25f4ff" }
  },
  "Zalgo": {
    say: ["it knows you", "it is awake", "do not answer", "behind the static", "it found you", "who is there?"],
    text: { font: "serif", size: 84, lead: 150, ink: "#e8e8e8", marks: 78, loose: 12, split: 5, glow: 12, glowInk: "#c00000" }
  },
  "Erro": {
    say: ["Error\nThis place does not exist.", "Warning\nYou have been here before.", "sleep.exe\nUnable to wake up.", "reality.exe\nThis program is not responding.", "Memory full\nChoose what to forget.", "Error 404\nHome not found.", "dream.exe\nDo you want to stay?"],
    text: { font: "sans", size: 26, ink: "#000000", back: "window", title: "Error", echo: 5, echoX: 90, echoY: 90 }
  },
  "Old web": {
    say: ["welcome to\nmy page!!", "under\nconstruction", "sign my\nguestbook", "best viewed\nin 800x600", "you are visitor\n001337", "thanks for\nstopping by!!"],
    text: { font: "comic", size: 80, fill: "rainbow", deep: 9, pixel: 4 }
  },
  "Webcore": {
    say: ["you have\n1 new dream", "loading...", "press any key", "hello world", "connection lost", "user not found", "do you accept\ncookies?"],
    text: { font: "pixel", size: 78, ink: "#00ff66", back: "bar", scan: 25, pixel: 6 }
  },
  "Vaporwave": {
    say: ["DREAM\n東京 1984", "VIRTUAL\n楽園", "SUNSET\n海の夢", "HOLIDAY\n1986", "MIDNIGHT\n星空", "MEMORY\n記憶"],
    text: { font: "serif", caps: "up", size: 90, track: 34, echo: 6, echoX: 7, echoY: 7, echoLook: "fade", echoInk: "#ff4fc3", glow: 24, glowInk: "#25d8ff" }
  },
  "Y2K": {
    say: ["cyber angel", "digital love", "future is now", "web star", "millennium", "hot pixel", "data princess"],
    text: { font: "wide", size: 84, fill: "chrome", ink: "#b8d4ff", ink2: "#20306e", edge: 5, edgeInk: "#ffffff", edge2: 5, edge2Ink: "#2a55ff", glow: 30, glowInk: "#66b8ff", charm: "star", charms: 5 }
  },
  "Bubble": {
    say: ["cute & cursed", "hello dream", "sweet nightmare", "candy sky", "so dreamy", "bye bye", "soft & strange"],
    text: { font: "bubble", caps: "low", size: 96, fill: "fade", ink: "#ffffff", ink2: "#ff8ad4", edge: 10, edgeInk: "#ff2f9e", edge2: 7, charm: "heart", charms: 5, charmInk: "#ff2f9e", arch: 14 }
  },
  "Cybersigilism": {
    say: ["eternal", "sacred", "fallen angel", "divine error", "black halo", "immortal", "abyss"],
    text: { font: "metal", size: 120, lead: 84, fill: "chrome", ink: "#c0c0c0", ink2: "#1a1a1a", glow: 26, glowInk: "#bf00ff", charm: "cross", charms: 4, charmInk: "#c0c0c0" }
  },
  "Phonk": {
    say: ["Drift\nMode", "Midnight", "Night\nRide", "No Brakes", "Last Lap", "Memphis", "Full\nThrottle"],
    text: { font: "goth", size: 130, lead: 80, slant: 10, ink: "#ff1717", edge: 4, glow: 46, glowInk: "#ff0000", split: 4 }
  },
  "Scenecore": {
    say: ["rawr xD", "omg hiiii", "scene queen", "so random", "xoxo", "music is life", "sparkle!!"],
    text: { font: "comic", caps: "mix", size: 100, fill: "many", edge: 9, edge2: 5, loose: 34, charm: "star", charms: 7, charmInk: "#25e6ff" }
  },
  "VHS": {
    say: ["PLAY\nSP 0:00:13", "REC\n00:13:37", "PAUSE", "REW", "AM 3:33\nDEC.23 1999", "NO TAPE", "TRACKING"],
    text: { font: "term", caps: "up", size: 56, align: "left", place: [0.02, 0], ink: "#f4f4f4", deep: 8, split: 6, scan: 30, blur: 3, wave: 4 }
  },
  "Câmera": {
    say: ["98 12 25", "00 01 01", "03 07 19", "95 10 31"], date: true,
    text: { font: "digits", size: 34, place: [0.97, 1], ink: "#ff9a2e", glow: 30, glowInk: "#ff5a00", track: 6 }
  },
  "Cinema": {
    say: ["I think I've been here before.", "[silence]", "[wind in the distance]", "Did you hear that too?", "Don't look now.", "- Who's there?\n- No one.", "This isn't how I remember it.", "[distant static]"],
    text: { font: "sans", size: 36, place: [0.5, 0.96], ink: "#ffe93b", edge: 8, blur: 2 }
  },
  "Recortes": {
    say: ["meet me\nin the dream", "nothing is\nwhat it seems", "find the\nred door", "come back\ntomorrow", "keep this\nsecret", "don't tell\nanyone"],
    text: { font: "mix", caps: "mix", size: 84, back: "paper" }
  },
  "Grunge": {
    say: ["nothing\nis real", "static\nsummer", "out of\norder", "lost in\nthe noise", "off the air", "garage\ndays"],
    text: { font: "type", size: 96, lead: 84, ink: "#f4f1e8", holes: 46, loose: 8 }
  },
  "Frutiger Aero": {
    say: ["fresh air", "hello tomorrow", "blue sky", "clean energy", "sunny day", "welcome"],
    text: { font: "wide", caps: "low", size: 80, fill: "chrome", ink: "#8fe3ff", ink2: "#0a7fd6", edge: 5, edgeInk: "#ffffff", glow: 36, glowInk: "#9dff6b" }
  },
  "Negativo": {
    say: ["look closer", "inverted", "wrong world", "inside out", "nothing here", "opposite"], mode: "difference",
    text: { font: "tall", caps: "up", size: 190, lead: 80 }
  },
  "Acid": {
    say: ["ACID\nRAIN", "TOXIC", "MELT\nDOWN", "SLIME", "RADIO\nACTIVE", "CORRO\nSIVE"],
    text: { font: "reggae", caps: "up", size: 130, lead: 76, fill: "fade", ink: "#c6ff1a", ink2: "#00d26a", edge: 6, edgeInk: "#0b1a00", melt: 46, wave: 26 }
  }
};
// as que servem em qualquer estilo
const TEXT_PHRASES = [
  "wake up", "don't wake up", "find the exit", "stay here", "you are here", "nobody is home", "see you there", "not found", "the sky is broken", "dream again", "it's all static", "out of memory",
  "this is a memory", "same place,\nother year", "no signal", "almost real", "left or right?", "just a loop", "after hours", "last summer",
  "nowhere", "come back", "end of tape", "where is this?", "seen this before", "still loading", "half asleep", "wrong turn"
];
if (typeof module !== "undefined") module.exports = { TEXT_STYLES, TEXT_PHRASES };
