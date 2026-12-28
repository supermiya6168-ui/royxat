"use strict";

// ---------------------------------------------------------------------------
// Takliflar ro'yxati: shu yerda tahrirlang. Bular faqat taklif, talaba
// ro'yxatda yo'q nomni ham yoza oladi.
// ---------------------------------------------------------------------------

const UNIVERSITIES = [
  "TIQXMMI Milliy tadqiqot universiteti",
  "O'zbekiston Milliy universiteti",
  "Toshkent davlat texnika universiteti",
  "Toshkent axborot texnologiyalari universiteti",
  "Toshkent davlat iqtisodiyot universiteti",
  "Toshkent davlat yuridik universiteti",
  "Samarqand davlat universiteti",
  "Buxoro davlat universiteti",
];

// Fakultet -> bakalavriat yo'nalishlari (TIQXMMI, 2026/2027-o'quv yili)
const FACULTIES = {
  "Gidromelioratsiya fakulteti": [
    "Suv xo'jaligi va melioratsiya",
    "Gidrologiya",
    "Suv ta'minoti muhandislik tizimlari",
    "Mexanika va matematik modellashtirish",
  ],
  "Gidrotexnika qurilishi fakulteti": [
    "Gidrotexnika va geotexnika muhandisligi",
    "Gidrotexnika inshootlari va nasos stansiyalaridan foydalanish",
    "Gidroenergetika",
    "Qurilish muhandisligi",
  ],
  "Qishloq xo'jaligini mexanizatsiyalash fakulteti": [
    "Qishloq xo'jaligini mexanizatsiyalashtirish",
    "Transport vositalari muhandisligi",
    "Mexatronika va robototexnika",
    "Materialshunoslik",
    "Metrologiya va standartlashtirish",
    "Qishloq xo'jaligi mahsulotlarini saqlash va qayta ishlash texnologiyasi",
  ],
  "Energetika fakulteti": [
    "Energetika muhandisligi",
    "Elektr muhandisligi",
    "Texnologik jarayonlar va ishlab chiqarishni avtomatlashtirish",
    "Axborot tizimlari va texnologiyalari",
    "Dasturiy injiniring",
    "Sun'iy intellekt",
  ],
  "Yer resurslari va kadastr fakulteti": [
    "Yer kadastri va yer tuzish",
    "Kadastr",
    "Geodeziya va geoinformatika",
    "Kartografiya va masofadan zondlash",
    "Aerokosmik texnologiyalar",
  ],
  "Ekologiya va huquq fakulteti": [
    "Ekologiya va atrof-muhit muhofazasi",
    "Yurisprudensiya",
    "Mehnat muhofazasi va texnika xavfsizligi",
    "Filologiya va tillarni o'qitish: ingliz tili",
  ],
  "Iqtisodiyot fakulteti": [
    "Iqtisodiyot",
    "Buxgalteriya hisobi",
    "Statistika",
    "Biznesni boshqarish",
    "Turizm va mehmondo'stlik",
  ],
};

// ---------------------------------------------------------------------------

const MAX_BYTES = 4096; // Telegram sendData chegarasi
const DRAFT_KEY = "dekan_registration_v1";
const SEND_TIMEOUT = 4000;

const TEXT_FIELDS = [
  "full_name", "telegram_link", "phone", "university", "faculty", "major",
  "group_name", "extra_info",
];
const REQUIRED = ["full_name", "phone", "university", "faculty", "major", "group_name"];
const LINK_RE = /^(?:@|(?:https?:\/\/)?(?:www\.)?t(?:elegram)?\.me\/)?([a-z][a-z0-9_]{3,31})\/?$/i;

const tg = window.Telegram && window.Telegram.WebApp;
const byId = (id) => document.getElementById(id);
const form = byId("form");
const saveButton = byId("save");
const consent = byId("allow_analytics");
let sending = false;

// --- Yordamchilar ----------------------------------------------------------

function phoneDigits(value) {
  // Faqat mahalliy 9 raqam (998 siz); boshqa davlat raqami bo'lsa null
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("+")) {
    if (digits.length < 3) return "998".startsWith(digits) ? "" : null;
    if (!digits.startsWith("998")) return null;
    digits = digits.slice(3);
  }
  while (digits.length > 9 && digits.startsWith("998")) digits = digits.slice(3);
  return digits;
}

function formatPhone(value) {
  const digits = phoneDigits(value);
  if (digits === null) return value;
  if (!digits) return "";
  const parts = [
    digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 7), digits.slice(7),
  ];
  return "+998 " + parts.filter(Boolean).join(" ");
}

function normalizeLink(value) {
  const match = LINK_RE.exec(value.trim());
  return match ? "@" + match[1] : null;
}

function telegramUsername() {
  const user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (user && user.username) return user.username;
  // Klaviatura tugmasidan ochilganda bot username'ni manzilda beradi: #u=...
  const match = /[#?&]u=([A-Za-z0-9_]{4,32})(?=[?&#]|$)/.exec(window.location.hash);
  return match ? match[1] : "";
}

function draftOwner() {
  // Bitta telefondagi ikki akkaunt qoralamasi aralashmasin: #i=<telegram id>
  const user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (user && user.id) return String(user.id);
  const match = /[#?&]i=([0-9]{1,20})(?=[?&#]|$)/.exec(window.location.hash);
  return match ? match[1] : "";
}

function fillDatalist(id, names) {
  byId(id).replaceChildren();
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    byId(id).append(option);
  }
}

function updateMajors() {
  // Fakultet ro'yxatdan tanlangan bo'lsa faqat uning yo'nalishlari, aks holda hammasi
  const faculty = byId("faculty").value.trim();
  fillDatalist("major_list", Object.hasOwn(FACULTIES, faculty)
    ? FACULTIES[faculty] : Object.values(FACULTIES).flat());
}

// --- Qoralama (localStorage o'chiq bo'lishi mumkin) --------------------------

function saveDraft() {
  const owner = draftOwner();
  if (!owner) return;
  try {
    const draft = { owner, username: telegramUsername() };
    for (const name of TEXT_FIELDS) draft[name] = byId(name).value;
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (error) { /* qoralamasiz ham ishlaydi */ }
}

function loadDraft() {
  try {
    const draft = JSON.parse(window.localStorage.getItem(DRAFT_KEY));
    if (!draft || typeof draft !== "object") return;
    if (!draft.owner || draft.owner !== draftOwner()) return;
    for (const name of TEXT_FIELDS) {
      // Username o'zgargan bo'lsa eski manzil tiklanmaydi
      if (name === "telegram_link" && draft.username !== telegramUsername()) continue;
      const field = byId(name);
      if (typeof draft[name] === "string") field.value = draft[name].slice(0, field.maxLength);
    }
    // Rozilik tiklanmaydi: har safar talabaning o'zi belgilaydi
  } catch (error) { /* buzuq qoralama e'tiborga olinmaydi */ }
}

// --- Tekshirish --------------------------------------------------------------

function fieldError(name) {
  const value = byId(name).value.trim();
  if (!value) return REQUIRED.includes(name) ? "Bu maydonni to'ldiring" : "";
  if (name === "full_name" && (value.match(/\p{L}/gu) || []).length < 3) {
    return "Ism-familiyangizni harflar bilan yozing";
  }
  if (name === "telegram_link" && !normalizeLink(value)) {
    return "@username yoki t.me/username ko'rinishida yozing";
  }
  if (name === "phone") {
    const digits = phoneDigits(value);
    if (digits === null || digits.length !== 9) return "Raqamni +998 90 123 45 67 ko'rinishida yozing";
  }
  return "";
}

function showFieldError(name, text) {
  const field = byId(name);
  const error = byId(name + "_error");
  error.textContent = text;
  error.hidden = !text;
  if (text) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
}

function showFormError(text) {
  const error = byId("form_error");
  error.textContent = text;
  error.hidden = !text;
}

function updateConsentText() {
  byId("allow_analytics_state").textContent = consent.checked
    ? "Tahlil qilinishi mumkin"
    : "Tahlil qilinmasin";
}

// --- Yuborish ----------------------------------------------------------------

function setSending(value) {
  sending = value;
  saveButton.disabled = value;
}

function submit(event) {
  event.preventDefault();
  if (sending) return;
  showFormError("");

  let firstInvalid = null;
  for (const name of TEXT_FIELDS) {
    const text = fieldError(name);
    showFieldError(name, text);
    if (text && !firstInvalid) firstInvalid = byId(name);
  }
  if (firstInvalid) {
    showFormError("Belgilangan maydonlarni tekshiring.");
    firstInvalid.focus();
    return;
  }

  const data = { allow_analytics: consent.checked };
  for (const name of TEXT_FIELDS) data[name] = byId(name).value.trim();
  data.phone = "+998" + phoneDigits(data.phone);
  data.telegram_link = data.telegram_link ? normalizeLink(data.telegram_link) : "";

  const payload = JSON.stringify(data);
  if (new TextEncoder().encode(payload).length > MAX_BYTES) {
    showFormError("Ma'lumot juda uzun. «Qo'shimcha ma'lumotlar»ni qisqartiring.");
    byId("extra_info").focus();
    return;
  }

  saveDraft();
  setSending(true);
  const failed = "Yuborilmadi. Oynani yoping va botdagi «📝 Ro'yxatdan o'tish» "
    + "tugmasi orqali qayta oching. Yozganlaringiz saqlanib qoladi.";
  try {
    // Muvaffaqiyatda Telegram oynani o'zi yopadi, javobni bot chatda yozadi
    tg.sendData(payload);
      window.localStorage.removeItem(DRAFT_KEY);
  } catch (error) {
    setSending(false);
    showFormError(failed);
    return;
  }
  window.setTimeout(() => {
    setSending(false);
    showFormError(failed);
  }, SEND_TIMEOUT);
}

// --- Ishga tushirish -----------------------------------------------------------

function start() {
  if (!tg || !tg.platform || tg.platform === "unknown") {
    byId("outside").hidden = false;
    return;
  }
  tg.ready();
  tg.expand();

  fillDatalist("university_list", UNIVERSITIES);
  fillDatalist("faculty_list", Object.keys(FACULTIES));
  loadDraft();
  updateMajors();
  byId("faculty").addEventListener("input", updateMajors);
  const link = byId("telegram_link");
  const username = telegramUsername();
  if (!link.value && username) link.value = "@" + username;
  updateConsentText();

  const phone = byId("phone");
  phone.addEventListener("input", () => {
    // O'rtasini tahrirlayotganda kursor sakramasin: faqat oxirida formatlaymiz
    if (phone.selectionStart === phone.value.length) phone.value = formatPhone(phone.value);
  });
  phone.addEventListener("blur", () => {
    phone.value = formatPhone(phone.value);
  });
  for (const name of TEXT_FIELDS) {
    byId(name).addEventListener("blur", () => {
      if (byId(name).value.trim()) showFieldError(name, fieldError(name));
    });
    byId(name).addEventListener("input", () => showFieldError(name, ""));
  }
  form.addEventListener("input", saveDraft);
  consent.addEventListener("change", () => {
    updateConsentText();
    saveDraft();
  });
  form.addEventListener("submit", submit);
  form.hidden = false;
}

start();
