# Bot Telegram Kurozii Exchange

Bot Node.js terpisah dari aplikasi web, supaya proses Telegram bisa dijalankan terus-menerus di VPS.

## Menjalankan di VPS

1. Pasang Node.js 20.6 atau lebih baru.
2. Salin folder `bot` ke VPS.
3. Jalankan `npm ci` di folder `bot`.
4. Salin `.env.example` menjadi `.env`, lalu isi `TELEGRAM_BOT_TOKEN` dengan token dari BotFather. Jangan kirim atau commit token tersebut.
5. Jalankan `npm start` untuk memastikan bot tersambung.

Bot memakai long polling, jadi VPS tidak perlu membuka endpoint webhook. Untuk menjalankannya terus-menerus, gunakan contoh service systemd di `telegram-bot.service.example`; sesuaikan nama pengguna, lokasi folder, dan lokasi `npm` dengan VPS-mu.

Saat ini hanya perintah dasar `/start` dan `/help` yang aktif. Fitur kurs, permintaan tukar, dan pengelolaan admin menunggu detail jenis penukaran serta alur transaksi.