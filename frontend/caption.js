"use strict";
/* glitchyPixel: o texto do post. Escreve a frase com letras Unicode, que o Instagram
   aceita como texto comum, e junta os dados da foto e as hashtags. Só funções puras;
   a janela fica em post.js. */
const Caption = (() => {
  const P = String.fromCodePoint;
  // letras matemáticas: onde começam as maiúsculas, as minúsculas e os números, e as que o Unicode pôs em outro lugar
  const math = (U, L, D, ex = {}) => c => {
    if (ex[c]) return ex[c];
    const k = c.codePointAt(0);
    if (k >= 65 && k <= 90) return P(U + k - 65);
    if (k >= 97 && k <= 122) return P(L + k - 97);
    return D && k >= 48 && k <= 57 ? P(D + k - 48) : null;
  };
  const table = (from, to) => { const t = [...to], m = new Map([...from].map((c, i) => [c, t[i]])); return c => m.get(c) || m.get(c.toLowerCase()) || null; };
  const over = mark => c => (/\S/.test(c) ? c + mark : null);
  const wide = c => { const k = c.codePointAt(0); return k >= 33 && k <= 126 ? P(0xFF01 + k - 33) : null; };
  const circle = c => (c === "0" ? "⓪" : /[1-9]/.test(c) ? P(0x2460 + +c - 1) : math(0x24B6, 0x24D0)(c));

  // [chave guardada, nome, letra -> letra]
  const STYLES = [
    ["sup", "Sobrescrito", table("abcdefghijklmnopqrstuvwxyz0123456789+-=()", "ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖᑫʳˢᵗᵘᵛʷˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾")],
    ["plain", "Normal", () => null],
    ["mono", "Monoespaçada", math(0x1D670, 0x1D68A, 0x1D7F6)],
    ["caps", "Versalete", table("abcdefghijklmnopqrstuvwxyz", "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ")],
    ["sans", "Sem serifa", math(0x1D5A0, 0x1D5BA, 0x1D7E2)],
    ["sansBold", "Sem serifa negrito", math(0x1D5D4, 0x1D5EE, 0x1D7EC)],
    ["sansItalic", "Sem serifa itálico", math(0x1D608, 0x1D622)],
    ["bold", "Negrito", math(0x1D400, 0x1D41A, 0x1D7CE)],
    ["italic", "Itálico", math(0x1D434, 0x1D44E, 0, { h: "ℎ" })],
    ["boldItalic", "Negrito itálico", math(0x1D468, 0x1D482)],
    ["script", "Cursiva", math(0x1D49C, 0x1D4B6, 0, { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ", e: "ℯ", g: "ℊ", o: "ℴ" })],
    ["scriptBold", "Cursiva negrito", math(0x1D4D0, 0x1D4EA)],
    ["gothic", "Gótica", math(0x1D504, 0x1D51E, 0, { C: "ℭ", H: "ℌ", I: "ℑ", R: "ℜ", Z: "ℨ" })],
    ["gothicBold", "Gótica negrito", math(0x1D56C, 0x1D586)],
    ["outline", "Contorno", math(0x1D538, 0x1D552, 0x1D7D8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" })],
    ["wide", "Largura total", wide],
    ["circle", "Círculos", circle],
    ["strike", "Riscado", over("\u0336")],
    ["under", "Sublinhado", over("\u0332")]
  ];
  const styleOf = key => (STYLES.find(s => s[0] === key) || STYLES[0])[2];

  // uma letra com acento troca a base e mantém o acento por cima
  function letter(c, f) {
    const whole = f(c);
    if (whole) return whole;
    const d = c.normalize("NFD"), base = d.length > 1 && f(d[0]);
    return base ? base + d.slice(1) : c;
  }
  // spaced: um espaço entre as letras e um largo entre as palavras
  function write(text, style, spaced) {
    const f = styleOf(style);
    return text.normalize("NFC").split("\n").map(line => (spaced
      ? line.trim().split(/\s+/).filter(Boolean).map(w => [...w].map(c => letter(c, f)).join(" ")).join(" \u2003 ")
      : [...line.trimEnd()].map(c => letter(c, f)).join(""))).join("\n").trim();
  }

  // o que a câmera anotou (ver info.go), como vai no post. O que falta fica vazio
  const FACTS = [["aperture", "Abertura"], ["focal", "Distância focal"], ["shutter", "Velocidade"], ["iso", "ISO"]];
  function facts({ aperture, focal, shutter, iso } = {}) {
    return {
      aperture: aperture ? "f / " + +aperture.toFixed(1) : "",
      focal: focal ? +focal.toFixed(1) + " mm" : "",
      shutter: shutter ? (shutter < 0.3 ? "1/" + Math.round(1 / shutter) : +shutter.toFixed(1)) + " s" : "",
      iso: iso ? "ISO " + iso : ""
    };
  }

  // aceita as hashtags com ou sem #, separadas por espaço, vírgula ou linha, e tira as repetidas
  function tags(text) {
    const seen = new Set();
    return text.split(/[\s,;#]+/).filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).map(t => "#" + t);
  }

  const RULE = "-------------";
  // lines: os dados da foto já escolhidos, na ordem
  function build({ phrase = "", style, spaced, lines = [], hashtags = "" }) {
    const top = [write(phrase, style, spaced), ...lines.map(l => l.trim())].filter(Boolean), end = tags(hashtags).join(" ");
    return [...top, ...(top.length && end ? [RULE] : []), ...(end ? [end] : [])].join("\n");
  }

  // o que o Instagram não aceita num post
  const MAX_TAGS = 5, MAX_CHARS = 2200;
  function trouble(text, hashtags) {
    const n = tags(hashtags).length;
    if (n > MAX_TAGS) return `São ${n} hashtags, e o Instagram aceita até ${MAX_TAGS} por post.`;
    return text.length > MAX_CHARS ? `O texto tem ${text.length} caracteres, e o Instagram aceita até ${MAX_CHARS}.` : "";
  }

  return { STYLES, FACTS, write, facts, tags, build, trouble };
})();

if (typeof module !== "undefined") module.exports = Caption;
