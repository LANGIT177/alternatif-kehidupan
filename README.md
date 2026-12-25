# Alternatif Kehidupan — Web Novel

Situs baca untuk novel *Alternatif Kehidupan*. Situs ini statis: tanpa server, tanpa database, tanpa akun pembaca. Naskah ditulis sebagai file Markdown sederhana, lalu dibangun menjadi halaman HTML oleh skrip kecil tanpa dependensi.

Setiap kali ada perubahan di branch `main`, GitHub Actions membangun ulang situs dan menerbitkannya ke GitHub Pages.

## Struktur

```
content/
  site.json              judul, tagline, deskripsi, sinopsis halaman utama
  chapters/
    00-prolog.md         satu file per bagian; urutan mengikuti nama file
    01-bab-1.md
    ...
    08-epilog-akhir.md
src/assets/
  css/                   base.css (warna, huruf, tema), home.css (sampul),
                         reader.css (pembaca, daftar bab), scenes.css (suasana per bab)
  js/                    site.js (pengaturan, suara hujan, animasi hujan),
                         reader.js (progres, penanda, pintasan), library.js (daftar bab)
  fonts/                 Cormorant Garamond & Lora + lisensi OFL
  img/                   favicon dan gambar pratinjau tautan
scripts/
  build.mjs              generator situs (juga berisi ilustrasi latar tiap bab)
  serve.mjs              server lokal untuk melihat hasil build
.github/workflows/
  deploy.yml             build + terbit otomatis ke GitHub Pages
```

## Mengubah naskah

Buka file bab di `content/chapters/`, ubah teksnya, lalu simpan/commit. Tampilan tidak perlu disentuh. Bisa langsung lewat tombol edit di GitHub.

Bagian atas setiap file berisi data bab:

```
---
slug: bab-3              alamat halaman: /bab/bab-3/ (jangan diubah setelah terbit, supaya tautan & penanda pembaca tidak putus)
label: Bab 3             label pendek di daftar bab
title: Dua Melia         judul bab
scene: bab-3             suasana latar (lihat daftar di bawah)
---
```

Aturan penulisan di badan teks:

| Tulis | Hasil |
|---|---|
| baris kosong | paragraf baru |
| `*miring*` | *miring* (pikiran, kutipan dalam kepala) |
| `**tebal**` | **tebal** |
| `***` (satu baris sendiri) | pemisah adegan (ornamen daun beringin) |
| `## Kuarter Pertama` | label adegan/waktu |
| tanda kutip `"..."` biasa | otomatis menjadi tanda kutip melengkung |

Blok khusus diawali `::: nama` dan ditutup `:::`:

```
::: pesan
# Nomor tidak dikenal · 02.51
< pesan masuk (gelembung kiri)
> pesan keluar (gelembung kanan)
:::

::: kliping
# Judul berita
Isi berita, boleh beberapa paragraf.
:::

::: kilasbalik
Tiga tahun lalu.

Paragraf kilas balik...
:::

::: epigraf      kutipan pembuka
::: puisi        baris-baris puisi (baris baru dipertahankan)
::: papan        papan nama
::: penutup      blok "Tamat"
```

Menambah bab baru: buat file baru dengan nomor urut di depan (misalnya `09-bab-tambahan.md`), isi bagian atasnya, selesai. Daftar bab, navigasi sebelumnya/berikutnya, dan perkiraan waktu baca ikut diperbarui.

Suasana latar yang tersedia: `prolog`, `bab-1`, `bab-2`, `bab-3`, `bab-4`, `bab-5`, `bab-6`, `epilog`, `epilog-akhir`. Ilustrasinya ada di `scripts/build.mjs` (objek `SCENES`), warna dasarnya di `src/assets/css/scenes.css`.

## Melihat di komputer sendiri

Butuh Node.js 18 atau lebih baru.

```
node scripts/build.mjs      # hasil di folder dist/
node scripts/serve.mjs      # buka http://localhost:4321
```

## Mengubah tampilan

- Warna dan tema (Malam, Sepia, Terang): variabel di awal `src/assets/css/base.css`.
- Sampul halaman utama: `src/assets/css/home.css` dan fungsi `coverScene` di `scripts/build.mjs`.
- Judul, tagline, sinopsis: `content/site.json`.

## Fitur pembaca

Daftar bab, navigasi bab, progres baca otomatis, tombol *Lanjutkan Membaca*, penanda (bookmark), perkiraan waktu baca dan sisa waktu, tiga tema, lima ukuran huruf, tiga jarak baris, pintasan keyboard (← → pindah bab, B menandai), mode kurangi animasi (mengikuti pengaturan perangkat), suara hujan opsional yang dibuat langsung oleh browser. Semua data pembaca disimpan di perangkat pembaca sendiri (localStorage); situs tetap bisa dibaca tanpa JavaScript dan tanpa localStorage.

## Penerbitan

Workflow `.github/workflows/deploy.yml` berjalan setiap ada push ke `main`: ia membangun situs dari naskah, lalu menaruh hasilnya di branch `gh-pages`. GitHub Pages menyajikan branch itu di `https://NAMA-AKUN.github.io/alternatif-kehidupan/`. Status setiap terbitan terlihat di tab **Actions**.

Jangan mengedit branch `gh-pages` secara langsung: isinya ditimpa setiap kali workflow berjalan. Ubah naskah atau tampilan di `main`.

Jika suatu saat situs tidak muncul, periksa Settings → Pages → Build and deployment: Source harus **Deploy from a branch**, branch **gh-pages**, folder **/ (root)**.

## Aset pihak ketiga

- Cormorant Garamond — The Cormorant Project Authors, SIL Open Font License 1.1 (`src/assets/fonts/OFL-Cormorant-Garamond.txt`).
- Lora — The Lora Project Authors, SIL Open Font License 1.1 (`src/assets/fonts/OFL-Lora.txt`).
- File huruf diambil dari paket npm `@fontsource/cormorant-garamond` dan `@fontsource/lora` (subset Latin), di-host sendiri.
- Semua ilustrasi dibuat dengan SVG/CSS dan suara hujan dibuat dengan Web Audio API, tanpa gambar atau rekaman dari luar.

## Hak cipta

Naskah novel adalah milik penulisnya. Kode tampilan boleh dipakai ulang untuk proyek penulis sendiri; teks cerita tidak boleh disalin atau diterbitkan ulang tanpa izin.
