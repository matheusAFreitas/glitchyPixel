// Testa o texto do post sem abrir o app: node --test scripts/caption.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const Caption = require(path.join(__dirname, "..", "frontend", "caption.js"));

test("o post sai no formato combinado", () => {
  const { aperture, focal, iso } = Caption.facts({ aperture: 13, focal: 50, shutter: 1 / 250, iso: 200 });
  assert.equal(Caption.build({ phrase: "testing a new photo editing app", style: "sup", lines: [aperture, focal, iso], hashtags: "#photography #glitchcore #glitch" }),
    "ᵗᵉˢᵗⁱⁿᵍ ᵃ ⁿᵉʷ ᵖʰᵒᵗᵒ ᵉᵈⁱᵗⁱⁿᵍ ᵃᵖᵖ\nf / 13\n50 mm\nISO 200\n-------------\n#photography #glitchcore #glitch");
});

test("o que falta some, sem linha vazia nem traços soltos", () => {
  assert.deepEqual(Caption.facts(), { aperture: "", focal: "", shutter: "", iso: "" });
  assert.equal(Caption.build({ phrase: "", lines: ["", "ISO 200"], hashtags: "" }), "ISO 200");
  assert.equal(Caption.build({ phrase: " ", lines: ["", ""], hashtags: "glitch" }), "#glitch");
  assert.equal(Caption.build({}), "");
});

test("dados da câmera", () => {
  assert.deepEqual(Caption.facts({ aperture: 1.7999999523, focal: 4.25, shutter: 2.5, iso: 100 }), { aperture: "f / 1.8", focal: "4.3 mm", shutter: "2.5 s", iso: "ISO 100" });
  assert.equal(Caption.facts({ shutter: 0.004 }).shutter, "1/250 s");
});

test("todo estilo escreve todas as letras", () => {
  const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const [key, name, f] of Caption.STYLES) {
    if (key === "plain") continue;
    for (const c of abc) {
      const got = f(c);
      assert.ok(got && !/undefined/.test(got) && /^\p{Assigned}+$/u.test(got), `${name}: ${c}`);
      // desfazendo o estilo, a letra é a mesma
      if (!/^(sup|caps|strike|under)$/.test(key)) assert.equal(got.normalize("NFKC"), c, name);
    }
  }
});

test("acentos, emoji e letras separadas", () => {
  assert.equal(Caption.write("São", "bold").normalize("NFKC"), "São");
  assert.equal(Caption.write("céu 🌆", "plain"), "céu 🌆");
  assert.equal(Caption.write("oi 🌆", "mono"), "𝚘𝚒 🌆");
  assert.equal(Caption.write("wake me", "plain", true), "w a k e \u2003 m e");
});

test("hashtags com e sem #, sem repetir, e o limite do Instagram", () => {
  assert.deepEqual(Caption.tags("photography, #glitch#Glitch\n  glitchcore"), ["#photography", "#glitch", "#glitchcore"]);
  assert.equal(Caption.trouble("oi", "a b c d e"), "");
  assert.match(Caption.trouble("oi", "a b c d e f"), /6 hashtags/);
  assert.match(Caption.trouble("x".repeat(2201), ""), /2201/);
});
