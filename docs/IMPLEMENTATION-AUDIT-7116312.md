# Audit implementasi Adventure Buddy 2.0

Basis audit adalah branch `child-experience-redesign`, commit `7116312`. Acuan utama adalah [spesifikasi produk](PRODUCT-SPECIFICATION.md), [arsitektur](ARCHITECTURE.md) dan [rencana penerimaan](ACCEPTANCE-TEST-PLAN.md). Prioritas di bawah merupakan rekomendasi, belum menjadi persetujuan milestone.

**Kesimpulan** — Alur demo anak sudah terhubung dari UI sampai penyimpanan sesi. Kesiapan produksi belum terbukti. Risiko utama ada pada kesesuaian aktivitas, pemulihan sesi, kontrol orang tua dan tata kelola data serta konten.

## Cakupan persyaratan

Status menunjukkan apa yang ditemukan dalam kode. “Tersedia” masih membutuhkan verifikasi pada perangkat dan lingkungan target.

| FR | Status | Implementasi dan selisih |
| --- | --- | --- |
| 01 Akun | Sebagian | [API](../apps/api/src/routes/auth.ts) mendukung daftar, masuk, keluar, ganti sandi dan hapus akun. UI belum menyediakan dua operasi terakhir. Pemulihan sandi menunggu penyedia email sesuai [ADR 0005](adr/0005-parent-authentication.md). |
| 02 Profil | Sebagian | [API profil](../apps/api/src/routes/children.ts) mendukung CRUD dan preferensi. [Dashboard](../apps/web/src/parent/Dashboard.tsx) belum menyediakan edit dan pembatasan petualangan per anak. |
| 03 Katalog | Sebagian | [Daftar dan detail](../apps/api/src/routes/adventures.ts) memberikan metadata publikasi, pratinjau dan bahan tanpa graf. Web memakai daftar untuk memilih acak. Orang tua belum bisa meninjau detail dan menentukan pilihan yang tersedia. |
| 04 Sesi | Sebagian | [Service](../apps/api/src/sessions/service.ts) dan [repository](../packages/database/src/repositories/sessions.ts) mendukung versi konten tetap, transaksi, perintah idempoten, kedaluwarsa dan penarikan. Kesesuaian usia dan konfirmasi melanjutkan sesi lama perlu diperbaiki. |
| 05 Renderer | Tersedia | [InteractionView](../apps/web/src/child/InteractionView.tsx) menangani tujuh tipe. Ringkasan awal hanya diteruskan ke StoryScreen. |
| 06 Suara | Sebagian | [Player](../apps/web/src/child/Player.tsx) dan [narator](../apps/web/src/child/narrator.ts) mendukung rekaman, suara lokal, putar ulang dan mute. Jeda sesi menghentikan audio. Belum ada jeda audio independen yang melanjutkan dari posisi terakhir. Perintah suara opsional. |
| 07 Progres | Sebagian | [Data penyelesaian](../packages/database/src/repositories/completions.ts) tersedia. Service menyimpan reward terakhir pada catatan penyelesaian. Perlu memastikan aturan untuk beberapa badge dalam satu sesi. |
| 08 Dashboard | Sebagian | Profil dasar dan masuk mode anak tersedia. Belum ada riwayat, ringkasan, pratinjau, pengaturan suara/gerakan, penjelasan privasi dan penghapusan akun dari UI. |
| 09 PWA | Tersedia dalam kode | [Service worker](../apps/web/src/sw/) dan [UI PWA](../apps/web/src/pwa/) tersedia. Instalasi, cache, kehilangan jaringan dan pemulihan perlu diverifikasi ulang pada perangkat target. |
| 10 Operasi konten | Sebagian | [Publikasi](../packages/database/src/repositories/publications.ts) memeriksa versi dan checksum serta mendukung penarikan. Belum terlihat bukti persetujuan editorial per versi atau riwayat lengkap perpindahan versi. |

## P0 — sebelum penggunaan produksi

### 1. Periksa kesesuaian usia di server dan saat validasi konten

[Selection](../apps/web/src/child/selection.ts) menyaring usia di browser. [Pembuatan sesi](../packages/database/src/repositories/sessions.ts#L78) memeriksa kepemilikan profil dan versi terbit tanpa membandingkan kelompok usia. [Validator](../packages/adventure-engine/src/validate.ts) memeriksa referensi keselamatan tanpa memastikan semua aktivitas cocok dengan usia yang ditawarkan manifest.

- Uji bahwa sesi baru ditolak jika usia tidak cocok, tanpa membuat sesi atau event.
- Periksa kembali kesesuaian saat melanjutkan sesi setelah profil berubah, menggunakan versi yang terikat pada sesi. Tetap izinkan berhenti.
- Tolak paket jika suatu cabang yang dapat dicapai menawarkan aktivitas di luar usia yang diizinkan. Pastikan pengawasan dan bahan dalam pratinjau mencakup kebutuhan cabang.

### 2. Pastikan sesi lama selalu memerlukan pilihan eksplisit

[ChildMode](../apps/web/src/child/ChildMode.tsx#L145) bergantung pada [memori perangkat](../apps/web/src/child/device.ts) untuk menemukan sesi. Jika memori hilang, profil berganti atau pencarian gagal sementara, [endpoint start](../apps/api/src/routes/sessions.ts#L39) dapat mengembalikan sesi lama dengan HTTP 200. UI langsung masuk ke pemutar. Ini risiko dari penelusuran kode, belum direproduksi di browser.

- Bedakan sesi baru (201) dan lama (200). Untuk sesi lama tawarkan lanjut atau keluar sebelum membuka instruksi atau memutar audio.
- Uji sesi aktif dan dijeda, penyimpanan lokal kosong, ganti profil, koneksi putus dan satu-satunya petualangan yang sama. Pastikan progres terakhir tetap utuh.

### 3. Lengkapi pratinjau dan kontrol orang tua

Pertahankan keputusan produk §5B tentang satu tombol dan pemilihan acak. Terapkan keputusan orang tua pada kumpulan petualangan yang boleh diacak. [StoryScreen](../apps/web/src/child/screens/StoryScreen.tsx) menerima metadata awal, tetapi tipe langkah pembuka lain tidak menerimanya. [Kontrak aktivitas](../packages/contracts/src/interactions.ts) memuat catatan orang tua tanpa daftar bahaya eksplisit.

- Tampilkan durasi, lokasi, pengawasan, bahan, risiko dan batasan yang relevan sebelum aktivitas. Gunakan ringkasan yang disetujui, tanpa mengirim graf. Uji juga pembukaan selain dialog.
- Sediakan pilihan per profil dan terapkan di server saat mulai dan lanjut. Tentukan kebijakan untuk konten baru dan saat tidak ada pilihan yang sesuai. Jangan memperluas rentang usia secara otomatis.

### 4. Selesaikan retensi dan penghapusan data

[ADR 0004](adr/0004-drizzle-and-migrations.md) menetapkan soft delete dan menunda pembersihan permanen. Penghapusan lewat API belum berarti data fisik sudah dihapus.

- Sepakati jangka retensi akun, profil, sesi, event, catatan penyelesaian dan cadangan. Jelaskan pada orang tua, termasuk dampak penghapusan.
- Sediakan hapus akun dari UI. Uji pencabutan akses, penghapusan sesuai jadwal di database uji dan pemulihan cadangan tanpa mengaktifkan kembali data yang sudah dihapus.

### 5. Buktikan persetujuan dan riwayat operasi konten

[ADR 0006 §5](adr/0006-content-pack-format.md) menyebut approved_by. [Skema](../packages/database/src/schema/content.ts) menyimpan createdBy. [CLI](../apps/api/src/content/publish-cli.ts) memvalidasi paket, tetapi bukti persetujuan editorial dan keselamatan belum terlihat di repo ini. Proses privat di luar repo belum dinilai.

- Pastikan versi produksi yang belum disetujui tidak dapat terbit. Kaitkan bukti review dengan versi dan checksum.
- Catat penerbitan, penarikan dan rollback dengan operator, waktu, alasan serta versi asal dan tujuan. Uji pengembalian ke versi yang masih disetujui dan perilaku sesi yang terikat ke versi lama.

## P1 — kelengkapan MVP

1. **Profil dan pengaturan** — hubungkan edit nama panggilan, usia, suara, reduced motion dan ganti sandi ke API yang tersedia. Uji perubahan tersimpan setelah muat ulang dan terpisah antarprofil.
2. **Riwayat dan badge** — gunakan repository penyelesaian untuk endpoint milik orang tua. Tampilkan judul, tanggal, ringkasan dan penghargaan per profil. Uji keadaan kosong, perintah berulang dan paket dengan beberapa reward.
3. **Pemulihan akun** — pilih penyedia email sesuai ADR 0005. Uji alur pemulihan sampai masuk kembali, termasuk permintaan berulang dan tautan kedaluwarsa. Verifikasi email saat pendaftaran adalah keputusan terpisah.
4. **Audio** — pastikan perilaku jeda dan lanjut sesuai FR-06 untuk rekaman dan suara perangkat. Verifikasi putar ulang saat autoplay diblokir serta penyelesaian tanpa suara.

## P2 — opsional setelah kebutuhan inti

Evaluasi perintah suara terbatas hanya bila uji penggunaan menunjukkan manfaat. Pertahankan alternatif sentuh dan tanpa mikrofon yang selalu aktif. Fitur di luar MVP pada §8 tidak masuk backlog ini.

## Bukti yang masih dibutuhkan sebelum rilis

- Jalankan tes integrasi dan Playwright di database uji terisolasi. [Setup E2E](../e2e/global-setup.ts) memublikasikan demo ke database yang dikonfigurasi.
- Uji instalasi, offline, reconnect, aksesibilitas, gerakan terbatas, audio dan kinerja pada ponsel kelas menengah serta tablet. Periksa build, ukuran awal dan isi bundle.
- Uji bersama orang tua dan anak dengan pendampingan. Amati apakah misi pertama dipahami tanpa membaca, orang tua memahami pengawasan dan sebagian besar waktu digunakan untuk aktivitas fisik.
- Konfirmasi hasil pemeriksaan dependensi, rahasia, lisensi, hak aset, persetujuan privasi, simulasi backup/restore dan smoke test staging sesuai rencana penerimaan. Keberadaan workflow CI atau skrip belum membuktikan keberhasilan di lingkungan target.

## Verifikasi lokal

- pnpm test pada commit yang sama dalam pemindaian sebelumnya lulus 237/237 tes dari 24 berkas setelah akses loopback diizinkan.
- pnpm typecheck dan pnpm lint selesai dengan exit code 0.
- pnpm content:validate lulus untuk colour-hunt@1.0.0, 9 node dan 16 jalur selesai.
- pnpm check:content lulus untuk 262 berkas dengan 0 pola privat tambahan. Cakupan ini tidak membuktikan seluruh riwayat Git atau artefak produksi bebas konten privat.
- Audit ini tidak menjalankan build, integration, E2E, deployment atau operasi database. Temuan alur merupakan hasil penelusuran kode.
