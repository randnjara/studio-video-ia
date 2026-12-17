import assert from "node:assert/strict";
import { genreDecrit, langueParlee, voixAuto } from "../src/lib/voix-auto.ts";

assert.equal(langueParlee("Salama tompoko, misaotra anao tonga eto amin'ny fivarotanay"), "mg");
assert.equal(langueParlee("Bonjour à tous, je suis très content de vous voir"), "fr");
assert.equal(langueParlee("Hello everyone, thank you for watching my video"), "en");
assert.equal(langueParlee("Hola a todos, muchas gracias por estar aquí con nosotros"), "es");
assert.equal(langueParlee("Olá, muito obrigado por você estar aqui"), "pt");
assert.equal(langueParlee("Ciao a tutti, grazie mille, sono molto felice"), "it");
assert.equal(langueParlee("Hallo zusammen, ich bin sehr froh und danke euch"), "de");
assert.equal(langueParlee("Merhaba, çok teşekkür ederim, bu çok güzel"), "tr");
assert.equal(langueParlee("Habari yako, asante sana kwa kuja hapa"), "sw");
assert.equal(langueParlee("Selamat pagi, terima kasih kerana datang"), "ms");
assert.equal(langueParlee("こんにちは、ありがとう"), "ja");
assert.equal(langueParlee("안녕하세요 감사합니다"), "ko");
assert.equal(langueParlee("你好，谢谢大家"), "zh");
assert.equal(langueParlee("مرحبا بكم جميعا"), "ar");
assert.equal(langueParlee("Привет всем, спасибо"), "ru");
assert.equal(langueParlee("नमस्ते, धन्यवाद"), "hi");
assert.equal(langueParlee(""), "mg");

assert.equal(genreDecrit("Vehivavy mitsiky miteny amin'ny camera"), "femme");
assert.equal(genreDecrit("Un homme parle face caméra"), "homme");
assert.equal(genreDecrit("A young woman talks to the camera"), "femme");
assert.equal(genreDecrit("lehilahy antitra mihomehy"), "homme");
assert.equal(genreDecrit("Una mujer habla"), "femme");
assert.equal(genreDecrit("Ein Mann spricht"), "homme");
assert.equal(genreDecrit("gestes naturels"), null);

const voix = [
  { id: "mg-h", langue: "mg", genre: "homme", reglages: null },
  { id: "mg-h-nat", langue: "mg", genre: "homme", reglages: { naturelle: true } },
  { id: "mg-f-nat", langue: "mg", genre: "femme", reglages: { naturelle: true } },
  { id: "fr-f", langue: "fr", genre: "femme" },
  { id: "fr-multi", langue: "fr", genre: "autre" },
  { id: "en-h", langue: "en-US", genre: "homme" },
  { id: "sw-multi", langue: "sw", genre: "autre" },
];
assert.equal(voixAuto(voix, "mg", "homme")?.id, "mg-h-nat");
assert.equal(voixAuto(voix, "mg", "femme")?.id, "mg-f-nat");
assert.equal(voixAuto(voix, "fr", "homme")?.id, "fr-multi");
assert.equal(voixAuto(voix, "fr", "femme")?.id, "fr-f");
assert.equal(voixAuto(voix, "en", "homme")?.id, "en-h");
assert.equal(voixAuto(voix, "sw", null)?.id, "sw-multi");
assert.equal(voixAuto(voix, "xx", "femme")?.id, "mg-h");
console.log("voix automatique : langues, homme ou femme · OK");
