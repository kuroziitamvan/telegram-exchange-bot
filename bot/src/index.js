import { Bot } from "grammy";

const token = process.env["TELEGRAM_BOT_TOKEN"];

if (!token) {
  console.error("TELEGRAM_BOT_TOKEN belum diatur. Salin .env.example menjadi .env lalu isi token bot.");
  process.exit(1);
}

const bot = new Bot(token);

bot.command("start", async (ctx) => {
  await ctx.reply(
    "Selamat datang di Kurozii Exchange 👋\n\n" +
      "Bot ini sedang disiapkan. Gunakan /help untuk melihat bantuan dasar.",
  );
});

bot.command("help", async (ctx) => {
  await ctx.reply("Perintah yang tersedia:\n/start — mulai\n/help — bantuan");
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