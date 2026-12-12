import { Bot } from "grammy";

const token = process.env["TELEGRAM_BOT_TOKEN"];

if (!token) {
  console.error("TELEGRAM_BOT_TOKEN belum diatur. Isi file .env terlebih dahulu.");
  process.exit(1);
}

const bot = new Bot(token);
const API_URL = "https://open.er-api.com/v6/latest";
const CACHE_TTL = 30 * 60 * 1000;
const rateCache = new Map();
const currencyNames = new Intl.DisplayNames(["id"], { type: "currency" });

function currencyName(code) {
  try {
    const name = currencyNames.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

function formatMoney(value, currency) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency,
    maximumFractionDigits: 4,
  }).format(value);
}

function parseAmount(input) {
  let value = String(input).trim().replace(/\s/g, "");
  if (!value) return NaN;

  const comma = value.lastIndexOf(",");
  const dot = value.lastIndexOf(".");
  if (comma !== -1 && dot !== -1) {
    const decimalSeparator = comma > dot ? "," : ".";
    const thousandsSeparator = decimalSeparator === "," ? /\./g : /,/g;
    value = value.replace(thousandsSeparator, "");
    value = decimalSeparator === "," ? value.replace(",", ".") : value;
  } else if (comma !== -1) {
    const decimals = value.length - comma - 1;
    value = decimals > 0 && decimals <= 2
      ? value.replace(",", ".")
      : value.replace(/,/g, "");
  } else if (dot !== -1) {
    const decimals = value.length - dot - 1;
    if (decimals === 3 && /^\d{1,3}(\.\d{3})+$/.test(value)) {
      value = value.replace(/\./g, "");
    }
  }

  return Number(value);
}

async function getRates(base) {
  const code = base.toUpperCase();
  const cached = rateCache.get(code);
  if (cached && Date.now() - cached.savedAt < CACHE_TTL) return cached.data;

  const response = await fetch(`${API_URL}/${encodeURIComponent(code)}`, {
    signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" },
  });

  if (!response.ok) throw new Error(`Layanan kurs merespons HTTP ${response.status}`);
  const data = await response.json();

  if (data.result !== "success" || !data.rates) {
    throw new Error("Kode mata uang tidak valid atau data kurs sedang tidak tersedia.");
  }

  rateCache.set(code, { data, savedAt: Date.now() });
  return data;
}

function listCurrencies(rates, query) {
  const needle = query.toLocaleLowerCase("id");
  return Object.keys(rates)
    .map((code) => ({ code, name: currencyName(code) }))
    .filter(({ code, name }) =>
      code.toLowerCase().includes(needle) ||
      name.toLocaleLowerCase("id").includes(needle)
    )
    .sort((a, b) => a.code.localeCompare(b.code));
}

bot.command("start", async (ctx) => {
  await ctx.reply(
    "Selamat datang di Kurozii Exchange 👋\n\n" +
    "Cek kurs dan hitung konversi berbagai mata uang dunia.\n\n" +
    "Gunakan /help untuk melihat cara pakai."
  );
});

bot.command("help", async (ctx) => {
  await ctx.reply(
    "💱 KUROZII EXCHANGE\n\n" +
    "/kurs [KODE] — lihat kurs, contoh: /kurs USD\n" +
    "/cari [nama/kode] — cari mata uang, contoh: /cari ringgit\n" +
    "/hitung [jumlah] [ASAL] [TUJUAN] — hitung konversi\n" +
    "Contoh: /hitung 100 USD IDR\n" +
    "Contoh: /hitung 1.500.000 IDR USD\n\n" +
    "Mendukung kode mata uang internasional yang tersedia di penyedia data kurs. " +
    "Kurs bersifat indikatif dan dapat berubah."
  );
});

bot.command("kurs", async (ctx) => {
  const base = (ctx.match || "IDR").trim().toUpperCase();

  try {
    const data = await getRates(base);
    const popular = ["IDR", "USD", "EUR", "GBP", "JPY", "SGD", "MYR", "AUD", "CNY", "SAR"];
    const lines = popular
      .filter((code) => code !== base && data.rates[code] !== undefined)
      .map((code) => `1 ${base} = ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 6 }).format(data.rates[code])} ${code}`);

    await ctx.reply(
      `💱 KURS ${base} — ${currencyName(base)}\n\n` +
      (lines.length ? lines.join("\n") : "Data kurs mata uang populer tidak tersedia.") +
      `\n\nUpdate data: ${data.time_last_update_utc || "tidak diketahui"}\nSumber: open.er-api.com\n\nGunakan /cari untuk menemukan kode mata uang lain.`
    );
  } catch (error) {
    await ctx.reply(`Gagal mengambil kurs: ${error.message}\nPeriksa kode mata uang, misalnya /kurs USD.`);
  }
});

bot.command("cari", async (ctx) => {
  const query = (ctx.match || "").trim();
  if (!query) {
    await ctx.reply("Masukkan nama atau kode mata uang. Contoh: /cari ringgit atau /cari USD");
    return;
  }

  try {
    const data = await getRates("USD");
    const matches = listCurrencies(data.rates, query).slice(0, 20);
    if (!matches.length) {
      await ctx.reply("Mata uang tidak ditemukan. Coba nama lain atau kode 3 huruf, misalnya MYR, SGD, atau EUR.");
      return;
    }

    await ctx.reply(
      "🔎 HASIL PENCARIAN MATA UANG\n\n" +
      matches.map(({ code, name }) => `• ${code} — ${name}`).join("\n") +
      "\n\nPakai kodenya di /kurs atau /hitung."
    );
  } catch (error) {
    await ctx.reply(`Gagal mencari mata uang: ${error.message}`);
  }
});

bot.command("hitung", async (ctx) => {
  const parts = (ctx.match || "").trim().split(/\s+/);
  if (parts.length !== 3) {
    await ctx.reply(
      "Format: /hitung [jumlah] [mata uang asal] [mata uang tujuan]\n" +
      "Contoh: /hitung 100 USD IDR\n" +
      "Contoh: /hitung 1.500.000 IDR USD"
    );
    return;
  }

  const amount = parseAmount(parts[0]);
  const from = parts[1].toUpperCase();
  const to = parts[2].toUpperCase();

  if (!Number.isFinite(amount) || amount <= 0) {
    await ctx.reply("Jumlah harus berupa angka lebih dari 0.");
    return;
  }

  try {
    const data = await getRates(from);
    const rate = data.rates[to];
    if (rate === undefined) {
      await ctx.reply(`Kode tujuan ${to} tidak tersedia. Cari kode yang benar dengan /cari.`);
      return;
    }

    const result = amount * rate;
    await ctx.reply(
      "🧮 HASIL KONVERSI\n\n" +
      `${formatMoney(amount, from)}\n` +
      `1 ${from} = ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 8 }).format(rate)} ${to}\n\n` +
      `= ${formatMoney(result, to)}\n\n` +
      `Update data: ${data.time_last_update_utc || "tidak diketahui"}\n` +
      "Sumber: open.er-api.com\n" +
      "Catatan: hasil indikatif, belum termasuk biaya admin atau spread penukaran."
    );
  } catch (error) {
    await ctx.reply(`Gagal menghitung: ${error.message}\nPastikan kode mata uang benar. Gunakan /cari untuk mencari kode.`);
  }
});

bot.catch((error) => {
  console.error("Telegram bot gagal memproses update:", error.error);
});

let stopping = false;
const stop = (signal) => {
  if (stopping) return;
  stopping = true;
  console.info(`Menerima ${signal}; menghentikan bot...`);
  bot.stop();
};

process.once("SIGINT", () => stop("SIGINT"));
process.once("SIGTERM", () => stop("SIGTERM"));

await bot.start({
  onStart: (info) => console.info(`Bot @${info.username} berjalan dengan long polling.`),
});
