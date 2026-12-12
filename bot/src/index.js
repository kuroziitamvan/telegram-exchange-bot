import { Bot, InlineKeyboard, InputFile } from "grammy";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const token = process.env["TELEGRAM_BOT_TOKEN"];
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN belum diatur. Isi file .env terlebih dahulu.");
  process.exit(1);
}

const bot = new Bot(token);
const terminal = { reset: "\\x1b[0m", bold: "\\x1b[1m", dim: "\\x1b[2m", white: "\\x1b[97m", gray: "\\x1b[90m", green: "\\x1b[92m", yellow: "\\x1b[93m", cyan: "\\x1b[96m" };
const paint = (color, value) => `${terminal[color]}${value}${terminal.reset}`;
const divider = paint("gray", "  ─────────────────────────────────────────────────────────");

function cleanLog(value, max = 420) {
  return String(value ?? "").replace(/[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]/g, "").replace(/\\s+/g, " ").trim().slice(0, max);
}
function logIncoming(ctx) {
  const message = ctx.message;
  const callback = ctx.callbackQuery;
  const from = message?.from || callback?.from || ctx.from;
  if (!from) return;
  const name = cleanLog([from.first_name, from.last_name].filter(Boolean).join(" ")) || "Unknown";
  const username = from.username ? `@${cleanLog(from.username, 64)}` : "tanpa-username";
  const chat = message?.chat;
  const chatLabel = chat?.type === "private" ? "PRIVATE" : (chat?.title ? cleanLog(chat.title, 70) : (chat?.type || "CHAT").toUpperCase());
  const body = message?.text || message?.caption || (callback ? `TOMBOL: ${callback.data}` : message?.photo ? "[Foto]" : message?.document ? "[Dokumen]" : message?.sticker ? "[Stiker]" : message?.voice ? "[Pesan suara]" : message?.contact ? "[Kontak]" : message ? "[Pesan non-teks]" : "[Update]");
  const stamp = new Date().toLocaleTimeString("id-ID", { hour12: false, timeZone: "Asia/Jakarta" });
  console.log(`  ${paint("gray", stamp)}  ${paint("cyan", "IN")}  ${paint("white", name)} ${paint("gray", username)}`);
  console.log(`  ${paint("gray", chatLabel)}  ${paint("white", cleanLog(body))}`);
  console.log(`  ${paint("gray", `ID ${from.id}`)}`);
  console.log("");
}
bot.use(async (ctx, next) => {
  logIncoming(ctx);
  await next();
});
const API_URL = "https://open.er-api.com/v6/latest";
const CACHE_TTL = 30 * 60 * 1000;
const rateCache = new Map();
const pendingConversion = new Map();
const currencyNames = new Intl.DisplayNames(["id"], { type: "currency" });
const MENU_LOGO = new URL("../assets/kurozii-logo.svg", import.meta.url);

const FLAGS = {
  USD: "🇺🇸", IDR: "🇮🇩", EUR: "🇪🇺", GBP: "🇬🇧", JPY: "🇯🇵",
  SGD: "🇸🇬", MYR: "🇲🇾", AUD: "🇦🇺", CNY: "🇨🇳", CAD: "🇨🇦",
  CHF: "🇨🇭", KRW: "🇰🇷", INR: "🇮🇳", SAR: "🇸🇦", AED: "🇦🇪",
  THB: "🇹🇭", PHP: "🇵🇭", VND: "🇻🇳", NZD: "🇳🇿", HKD: "🇭🇰",
  TRY: "🇹🇷", RUB: "🇷🇺", BRL: "🇧🇷", MXN: "🇲🇽", ZAR: "🇿🇦",
  SEK: "🇸🇪", NOK: "🇳🇴", DKK: "🇩🇰", PLN: "🇵🇱", TWD: "🇹🇼",
};

const POPULAR = ["USD", "IDR", "EUR", "GBP", "JPY", "SGD", "MYR", "AUD", "CNY", "SAR", "KRW", "THB"];

function flag(code) { return FLAGS[code] || "🌐"; }
function currencyName(code) {
  try {
    const name = currencyNames.of(code);
    return name && name !== code ? name : code;
  } catch { return code; }
}
function formatNumber(value, digits = 4) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits }).format(value);
}
function formatMoney(value, currency) {
  try {
    return new Intl.NumberFormat("id-ID", {
      style: "currency", currency, maximumFractionDigits: 4,
    }).format(value);
  } catch {
    return `${formatNumber(value)} ${currency}`;
  }
}
function parseAmount(input) {
  let value = String(input).trim().replace(/\s/g, "");
  if (!value) return NaN;
  const comma = value.lastIndexOf(",");
  const dot = value.lastIndexOf(".");
  if (comma !== -1 && dot !== -1) {
    const decimal = comma > dot ? "," : ".";
    value = value.replace(decimal === "," ? /\./g : /,/g, "");
    if (decimal === ",") value = value.replace(",", ".");
  } else if (comma !== -1) {
    const decimals = value.length - comma - 1;
    value = decimals > 0 && decimals <= 2 ? value.replace(",", ".") : value.replace(/,/g, "");
  } else if (dot !== -1) {
    const decimals = value.length - dot - 1;
    if (decimals === 3 && /^\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, "");
  }
  return Number(value);
}
async function getRates(base) {
  const code = base.toUpperCase();
  const cached = rateCache.get(code);
  if (cached && Date.now() - cached.savedAt < CACHE_TTL) return cached.data;
  const response = await fetch(`${API_URL}/${encodeURIComponent(code)}`, {
    signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Layanan kurs merespons HTTP ${response.status}`);
  const data = await response.json();
  if (data.result !== "success" || !data.rates) throw new Error("Kode mata uang tidak valid atau data kurs sedang tidak tersedia.");
  rateCache.set(code, { data, savedAt: Date.now() });
  return data;
}
function mainKeyboard() {
  return new InlineKeyboard()
    .text("📊 Lihat Kurs", "menu:rates").text("🧮 Hitung", "menu:convert").row()
    .text("🔎 Cari Mata Uang", "menu:search").text("⭐ Populer", "menu:popular").row()
    .text("📚 Panduan", "menu:help").text("ℹ️ Tentang", "menu:about");
}
function currencyKeyboard(prefix = "rate", codes = POPULAR) {
  const keyboard = new InlineKeyboard();
  for (let i = 0; i < codes.length; i += 2) {
    const a = codes[i];
    const b = codes[i + 1];
    keyboard.text(`${flag(a)} ${a}`, `${prefix}:${a}`);
    if (b) keyboard.text(`${flag(b)} ${b}`, `${prefix}:${b}`);
    keyboard.row();
  }
  keyboard.text("🔙 Menu Utama", "menu:home");
  return keyboard;
}
async function showMenu(ctx, edit = false) {
  const caption =
    "KUROZII EXCHANGE\\n" +
    "<i>World currencies. One simple place.</i>\\n\\n" +
    "Cek kurs, cari mata uang, dan hitung konversi dari berbagai negara.\\n\\n" +
    "Pilih fitur di bawah untuk mulai.";
  if (edit) {
    try {
      await ctx.editMessageCaption({ caption, parse_mode: "HTML", reply_markup: mainKeyboard() });
      return;
    } catch {}
    try {
      await ctx.editMessageText(caption, { parse_mode: "HTML", reply_markup: mainKeyboard() });
      return;
    } catch {}
  }
  try {
    const logo = await sharp(fileURLToPath(MENU_LOGO)).resize(900, 900, { fit: "contain" }).png().toBuffer();
    await ctx.replyWithPhoto(new InputFile(logo, "kurozii-logo.png"), {
      caption, parse_mode: "HTML", reply_markup: mainKeyboard(),
    });
  } catch (error) {
    console.error("Logo menu gagal dimuat:", error.message);
    await ctx.reply(caption, { parse_mode: "HTML", reply_markup: mainKeyboard() });
  }
}
async function showRates(ctx, base) {
  const data = await getRates(base);
  const lines = POPULAR.filter((code) => code !== base && data.rates[code] !== undefined)
    .map((code) => `${flag(code)} 1 ${base} = <b>${formatNumber(data.rates[code], 6)} ${code}</b>`);
  await ctx.reply(
    `💱 <b>KURS ${flag(base)} ${base} — ${currencyName(base)}</b>\n\n` +
    lines.join("\n") +
    `\n\n🕒 Update: ${data.time_last_update_utc || "tidak diketahui"}\n🌐 Sumber: open.er-api.com\n\n<i>Kurs indikatif, dapat berubah sewaktu-waktu.</i>`,
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("🔁 Pilih Mata Uang", "menu:rates").row().text("🔙 Menu Utama", "menu:home") },
  );
}

bot.command("start", (ctx) => showMenu(ctx));
bot.command("menu", (ctx) => showMenu(ctx));
bot.command("help", async (ctx) => {
  await ctx.reply(
    "📚 <b>PANDUAN KUROZII EXCHANGE</b>\n\n" +
    "📊 /kurs USD — lihat kurs dari USD\n" +
    "🔎 /cari ringgit — cari nama/kode mata uang\n" +
    "🧮 /hitung 100 USD IDR — hitung konversi\n" +
    "🏠 /menu — buka menu utama\n\n" +
    "Gunakan tombol menu agar lebih praktis. Mendukung mata uang yang tersedia pada sumber data kurs.",
    { parse_mode: "HTML", reply_markup: mainKeyboard() },
  );
});
bot.command("kurs", async (ctx) => {
  const base = (ctx.match || "IDR").trim().toUpperCase();
  try { await showRates(ctx, base); }
  catch (error) { await ctx.reply(`Gagal mengambil kurs: ${error.message}`); }
});
bot.command("cari", async (ctx) => {
  const query = (ctx.match || "").trim();
  if (!query) {
    await ctx.reply("Ketik nama atau kode mata uang. Contoh: /cari ringgit atau /cari USD");
    return;
  }
  try {
    const data = await getRates("USD");
    const matches = Object.keys(data.rates).map((code) => ({ code, name: currencyName(code) }))
      .filter(({ code, name }) => code.toLowerCase().includes(query.toLowerCase()) || name.toLocaleLowerCase("id").includes(query.toLocaleLowerCase("id")))
      .sort((a, b) => a.code.localeCompare(b.code)).slice(0, 20);
    if (!matches.length) return void await ctx.reply("Mata uang tidak ditemukan. Coba kata kunci lain.");
    const keyboard = new InlineKeyboard();
    for (let i = 0; i < matches.length; i += 2) {
      const a = matches[i], b = matches[i + 1];
      keyboard.text(`${flag(a.code)} ${a.code}`, `rate:${a.code}`);
      if (b) keyboard.text(`${flag(b.code)} ${b.code}`, `rate:${b.code}`);
      keyboard.row();
    }
    keyboard.text("🔙 Menu Utama", "menu:home");
    await ctx.reply("🔎 <b>HASIL PENCARIAN</b>\nPilih mata uang untuk melihat kurs:", { parse_mode: "HTML", reply_markup: keyboard });
  } catch (error) { await ctx.reply(`Gagal mencari mata uang: ${error.message}`); }
});
bot.command("hitung", async (ctx) => {
  const parts = (ctx.match || "").trim().split(/\s+/);
  if (parts.length !== 3) {
    await ctx.reply("Format: /hitung [jumlah] [ASAL] [TUJUAN]\nContoh: /hitung 100 USD IDR");
    return;
  }
  const amount = parseAmount(parts[0]);
  const from = parts[1].toUpperCase();
  const to = parts[2].toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) return void await ctx.reply("Jumlah harus berupa angka lebih dari 0.");
  try {
    const data = await getRates(from);
    const rate = data.rates[to];
    if (rate === undefined) return void await ctx.reply(`Kode tujuan ${to} tidak tersedia. Gunakan /cari.`);
    await ctx.reply(
      "🧮 <b>HASIL KONVERSI</b>\n\n" +
      `${flag(from)} ${formatMoney(amount, from)}\n1 ${from} = ${formatNumber(rate, 8)} ${to}\n\n` +
      `<b>➜ ${flag(to)} ${formatMoney(amount * rate, to)}</b>\n\n` +
      `🕒 ${data.time_last_update_utc || "Update tidak diketahui"}\n<i>Nilai indikatif, belum termasuk biaya admin/spread.</i>`,
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("🧮 Hitung Lagi", "menu:convert").text("🏠 Menu", "menu:home") },
    );
  } catch (error) { await ctx.reply(`Gagal menghitung: ${error.message}`); }
});

bot.callbackQuery(/^menu:/, async (ctx) => {
  const action = ctx.callbackQuery.data.split(":")[1];
  await ctx.answerCallbackQuery();
  if (action === "home") return showMenu(ctx, true);
  if (action === "rates") {
    return ctx.reply("🌍 <b>PILIH MATA UANG DASAR</b>\nKurs mata uang mana yang ingin kamu lihat?", {
      parse_mode: "HTML", reply_markup: currencyKeyboard(),
    });
  }
  if (action === "popular") {
    return ctx.reply("⭐ <b>MATA UANG POPULER</b>\nPilih salah satu untuk melihat nilai tukarnya.", {
      parse_mode: "HTML", reply_markup: currencyKeyboard(),
    });
  }
  if (action === "convert") {
    const keyboard = new InlineKeyboard()
      .text("🇺🇸 USD → 🇮🇩 IDR", "pair:USD:IDR").row()
      .text("🇮🇩 IDR → 🇺🇸 USD", "pair:IDR:USD").row()
      .text("🇸🇬 SGD → 🇮🇩 IDR", "pair:SGD:IDR").row()
      .text("🇲🇾 MYR → 🇮🇩 IDR", "pair:MYR:IDR").row()
      .text("🇪🇺 EUR → 🇮🇩 IDR", "pair:EUR:IDR").row()
      .text("🔙 Menu Utama", "menu:home");
    return ctx.reply("🧮 <b>KALKULATOR KONVERSI</b>\nPilih pasangan mata uang. Setelah itu kirim nominal yang ingin dihitung.", {
      parse_mode: "HTML", reply_markup: keyboard,
    });
  }
  if (action === "search") return ctx.reply("🔎 Ketik /cari diikuti nama atau kode mata uang.\nContoh: /cari yen, /cari USD, /cari ringgit");
  if (action === "help") return ctx.reply("📚 Gunakan tombol menu atau perintah:\n/kurs USD\n/cari ringgit\n/hitung 100 USD IDR\n/menu", { reply_markup: mainKeyboard() });
  if (action === "about") return ctx.reply("👑 <b>KUROZII EXCHANGE</b>\nBot informasi kurs dan kalkulator konversi mata uang dunia.\n\nData kurs: open.er-api.com\nKurs bersifat indikatif, bukan penawaran transaksi.", {
    parse_mode: "HTML", reply_markup: new InlineKeyboard().text("🔙 Menu Utama", "menu:home"),
  });
});
bot.callbackQuery(/^rate:[A-Z]{3}$/, async (ctx) => {
  const code = ctx.callbackQuery.data.split(":")[1];
  await ctx.answerCallbackQuery({ text: `Mengambil kurs ${code}...` });
  try { await showRates(ctx, code); }
  catch (error) { await ctx.reply(`Gagal mengambil kurs: ${error.message}`); }
});
bot.callbackQuery(/^pair:[A-Z]{3}:[A-Z]{3}$/, async (ctx) => {
  const [, from, to] = ctx.callbackQuery.data.split(":");
  pendingConversion.set(ctx.from.id, { from, to });
  await ctx.answerCallbackQuery();
  await ctx.reply(`✍️ Kirim nominal dalam ${from} yang ingin dikonversi ke ${to}.\nContoh: 150000 atau 1.500.000\n\nKetik /batal untuk membatalkan.`);
});
bot.command("batal", async (ctx) => {
  pendingConversion.delete(ctx.from.id);
  await ctx.reply("Oke, konversi dibatalkan.", { reply_markup: mainKeyboard() });
});
bot.on("message:text", async (ctx, next) => {
  const pending = pendingConversion.get(ctx.from.id);
  if (!pending || ctx.message.text.startsWith("/")) return next();
  const amount = parseAmount(ctx.message.text);
  if (!Number.isFinite(amount) || amount <= 0) {
    return void await ctx.reply("Nominal tidak valid. Kirim angka lebih dari 0, atau ketik /batal.");
  }
  pendingConversion.delete(ctx.from.id);
  try {
    const data = await getRates(pending.from);
    const rate = data.rates[pending.to];
    if (rate === undefined) throw new Error("Pasangan mata uang tidak tersedia.");
    await ctx.reply(
      "🧮 <b>HASIL KONVERSI</b>\n\n" +
      `${flag(pending.from)} ${formatMoney(amount, pending.from)}\n1 ${pending.from} = ${formatNumber(rate, 8)} ${pending.to}\n\n` +
      `<b>➜ ${flag(pending.to)} ${formatMoney(amount * rate, pending.to)}</b>\n\n` +
      `🕒 ${data.time_last_update_utc || "Update tidak diketahui"}\n<i>Kurs indikatif, belum termasuk biaya admin/spread.</i>`,
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("🔁 Hitung Lagi", `pair:${pending.from}:${pending.to}`).text("🏠 Menu", "menu:home") },
    );
  } catch (error) { await ctx.reply(`Gagal menghitung: ${error.message}`); }
});
bot.catch((error) => console.error("Telegram bot gagal memproses update:", error.error));


function showStartup() {
  console.log("");
  console.log(paint("white", "  ╔══════════════════════════════════════════════════╗"));
  console.log(paint("white", "  ║") + paint("bold", "             K U R O Z I I   E X C H A N G E       ") + paint("white", "║"));
  console.log(paint("white", "  ║") + paint("gray", "               WORLD CURRENCY SERVICE              ") + paint("white", "║"));
  console.log(paint("white", "  ╚══════════════════════════════════════════════════╝"));
  console.log("");
  console.log(`  ${paint("gray", "APP")}       ${paint("white", "KUROZII EXCHANGE")}`);
  console.log(`  ${paint("gray", "RUNTIME")}   ${paint("white", `Node.js ${process.version}`)}`);
  console.log(`  ${paint("gray", "MODE")}      ${paint("white", "Telegram Long Polling")}`);
  console.log(`  ${paint("gray", "PROCESS")}   ${paint("white", process.env.PM2_HOME ? "PM2 managed" : "Direct")}`);
  console.log(divider);
}

let stopping = false;
const stop = (signal) => {
  if (stopping) return;
  stopping = true;
  console.log("");
  console.log(`  ${paint("yellow", "●")} ${paint("white", `Menerima ${signal} — menghentikan bot dengan aman...`)}`);
  bot.stop();
};
process.once("SIGINT", () => stop("SIGINT"));
process.once("SIGTERM", () => stop("SIGTERM"));

if (process.stdout.isTTY && process.env.TERM !== "dumb") process.stdout.write("\\x1b[2J\\x1b[H");
showStartup();
console.log(`  ${paint("yellow", "◌")} ${paint("gray", "Menghubungkan ke Telegram...")}`);

await bot.start({
  onStart: (info) => {
    console.log(`  ${paint("green", "●")} ${paint("bold", "BOT ONLINE")} ${paint("white", `@${info.username}`)}`);
    console.log(`  ${paint("gray", "Started")}   ${paint("white", new Date().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Jakarta" }))}`);
    console.log(`  ${paint("gray", "Status")}    ${paint("green", "Operational")}`);
    console.log(divider);
    console.log(`  ${paint("gray", "INFO")}      ${paint("white", "Tekan Ctrl+C untuk menghentikan bot")}`);
    console.log("");
  },
});
