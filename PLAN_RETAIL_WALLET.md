# Plan: Retail Wallet CLI

**Sumber spec**: [`PROBLEM_RETAIL_WALLET.md`](PROBLEM_RETAIL_WALLET.md)
**Workflow**: mengikuti [`CLAUDE.md`](CLAUDE.md): `/ecc:plan` (dokumen ini) → skill `tdd-workflow` → `/code-review`
**Status**: selesai diimplementasikan dan dicommit di branch `feat/retail-wallet-cli` (17 tes lulus). Empat keputusan sudah dikonfirmasi (FIFO, transfer masuk melunasi hutang otomatis, login satu kata, tanpa desimal). Sisanya masih default, lihat bagian 3.
**Kompleksitas**: Low–Medium (sekitar 3–4 jam termasuk tes)

## 1. Ringkasan kebutuhan

CLI Node.js (JavaScript, ESM) yang mensimulasikan wallet retail.

- **Command**: `login`, `deposit`, `withdraw`, `transfer`, `logout`, ditambah `history` (fitur tambahan, lihat bagian 10).
- **Entry point**: `start.sh` executable di root. Script ini install dependency, build, lalu menjalankan CLI.
- **State**: hanya in-memory. Setiap `start.sh` mulai dari kosong, tanpa customer.
- **Hutang**: transfer yang melebihi balance menghasilkan hutang. Deposit dan transfer masuk melunasi hutang dulu. Transfer ke orang yang berhutang ke kita mengurangi hutangnya (netting) tanpa memindahkan uang.

### Tentang "fresh environment"

Aplikasi tidak boleh menyimpan data antar-run. Contoh: `login Emma` lalu `deposit 100`, proses dihentikan, `start.sh` dijalankan lagi, dan `login Emma` harus menampilkan balance `$0`. Karena itu semua data disimpan di memori proses (`Map`), tanpa file atau database. `node_modules` boleh dipakai ulang karena itu bukan data customer.

### Tentang user

Tidak ada register. `login [name]` membuat customer jika belum ada. Tidak ada password. Penerima `transfer` harus sudah pernah `login`.

## 2. Proses bisnis

| Proses | Langkah |
|---|---|
| **login N** | Buat customer jika belum ada, lalu cetak `Hello, N!`, balance, dan semua hutang (`Owed $X to …` dan `Owed $X from …`). |
| **deposit X** | Lunasi hutang secara FIFO, cetak `Transferred $a to Kreditor` per kreditor, sisa masuk balance, lalu cetak balance dan sisa hutang. |
| **withdraw X** | Jika `X ≤ balance`, kurangi balance. Jika tidak, tolak dan state tidak berubah. Tidak pernah membuat hutang. |
| **transfer T X** | (1) Jika T berhutang ke pengirim, kurangi hutang itu sebesar `min(hutang, X)` tanpa uang pindah. (2) Kirim `min(balance, sisa X)` ke T dan cetak `Transferred`. Jika T sendiri punya hutang, uang itu melunasinya dulu. (3) Sisa X menjadi hutang pengirim ke T. |
| **logout** | Cetak `Goodbye, N!` dan kosongkan sesi. |

### Invariant (harus ada tesnya)

- Balance tidak pernah negatif.
- Antara dua orang hanya ada hutang satu arah.
- Punya hutang berarti balance 0. Akibatnya orang yang berhutang tidak bisa withdraw sebelum deposit melunasi hutangnya.
- Total uang di sistem hanya berubah lewat deposit dan withdraw.

### Contoh: hutang ke dua kreditor

Kevin dengan balance $0 melakukan transfer yang melebihi balance:

```
$ transfer Emma 40
Your balance is $0
Owed $40 to Emma

$ transfer Carol 30
Your balance is $0
Owed $40 to Emma
Owed $30 to Carol

$ deposit 50
Transferred $40 to Emma
Transferred $10 to Carol
Your balance is $0
Owed $20 to Carol
```

Baris `Transferred` tidak dicetak saat tidak ada uang yang berpindah (balance $0 atau netting murni).

### withdraw vs transfer

| | `withdraw` | `transfer` |
|---|---|---|
| Uang pergi ke | Keluar sistem | Customer lain |
| Jika melebihi balance | Ditolak, state tidak berubah | Terkirim sebagian, sisanya jadi hutang |
| Bisa membuat hutang | Tidak | Ya |

## 3. Keputusan

Spec diam soal hal-hal ini. **Dikonfirmasi** berarti sudah dijawab. **Default** berarti asumsi saya yang masih menunggu konfirmasi dan mudah diubah (tes dulu, lalu kode).

| # | Topik | Keputusan | Status |
|---|---|---|---|
| 1 | Transfer masuk ke penerima yang punya hutang | Melunasi hutang penerima dulu secara otomatis, seperti deposit | Dikonfirmasi |
| 2 | `login` saat sudah login | Ditolak, minta logout dulu | Default |
| 3 | Urutan pelunasan jika kreditor banyak | FIFO: hutang yang terbentuk paling awal dibayar paling dulu. Menambah hutang ke kreditor yang sama tidak mengubah urutannya | Dikonfirmasi |
| 4 | Angka | Hanya bilangan bulat positif. Desimal (`0.01`, `12.5`), nol, negatif, dan non-angka ditolak. Uang disimpan sebagai dolar utuh | Dikonfirmasi |
| 5 | Nama login | Satu kata saja. `login Johan Andreas` ditolak dengan `Usage: login [name]` dan tidak membuat customer. `transfer` juga persis dua argumen | Dikonfirmasi |
| 6 | Transfer ke nama yang belum ada | Ditolak, tidak auto-create | Default |
| 7 | Prompt `$ ` | Dicetak saat interaktif (stdin dan stdout adalah TTY), tidak dicetak saat input dipipe | Default |
| 8 | Transfer ke diri sendiri | Ditolak | Default |
| 9 | Nama dan command | Nama case-sensitive (`emma` ≠ `Emma`). Command case-insensitive (`LOGIN Emma` berfungsi) | Default |
| 10 | Wording pesan error | Dipilih sendiri karena spec tidak memberi contoh, lihat katalog di bawah | Default |
| 11 | Stack | JavaScript (ESM) dan test runner bawaan Node (`node:test`). Tanpa dependency dan tanpa langkah build | Dikonfirmasi (permintaan pengguna) |
| 12 | Batas amount | Maksimal $10.000.000.000 (10000000000) per operasi `deposit`, `withdraw`, atau `transfer`. Lebih dari itu ditolak sebagai `INVALID_AMOUNT`. Total saldo customer tidak dibatasi | Default |

### Katalog pesan error

Semua error dicetak di stdout sebagai satu baris, dan state tidak berubah. Input baris diparse lebih dulu (command, jumlah argumen, format amount) sebelum cek login.

| Kode | Pesan | Kapan |
|---|---|---|
| `NOT_LOGGED_IN` | `Please login first` | `deposit`, `withdraw`, `transfer`, `logout`, atau `history` tanpa sesi |
| `ALREADY_LOGGED_IN` | `Already logged in as X. Please logout first` | `login` saat sudah login |
| `INVALID_NAME` | `Invalid name. Use a single word without spaces` | Penjaga di domain (parser sudah menolak lebih dulu) |
| `INVALID_AMOUNT` | `Invalid amount. Use a positive whole number` | Desimal, nol, negatif, non-angka, atau lebih dari batas |
| `INSUFFICIENT_BALANCE` | `Insufficient balance. Your balance is $X` | `withdraw` melebihi balance |
| `CUSTOMER_NOT_FOUND` | `Customer X not found` | `transfer` ke nama yang belum pernah login |
| `SELF_TRANSFER` | `You cannot transfer to yourself` | `transfer` ke diri sendiri |
| (usage) | `Usage: login [name]`, `Usage: deposit [amount]`, `Usage: withdraw [amount]`, `Usage: transfer [target] [amount]`, `Usage: logout`, `Usage: history` | Jumlah argumen salah |
| (usage) | `Unknown command: X. Available commands: login, deposit, withdraw, transfer, logout, history` | Command tidak dikenal |

### Batas dan non-goal

- **Batas amount**: maksimal 10.000.000.000 per operasi. Lebih dari itu ditolak sebagai `INVALID_AMOUNT`.
- **Non-goal**: persistensi data, password atau autentikasi, banyak sesi login bersamaan, desimal dan mata uang lain.
- **Diketahui, sengaja tidak ditangani**: `EPIPE` jika stdout ditutup (misalnya `./start.sh | head`), dan total saldo yang secara teori bisa melewati `Number.MAX_SAFE_INTEGER` setelah sekitar 900.000 deposit di batas maksimum.

## 4. Pattern grounding

Repo hanya berisi spec, `README.md`, dan `CLAUDE.md`, jadi tidak ada konvensi kode yang bisa ditiru. Struktur di bawah adalah pilihan baru. Satu-satunya acuan perilaku adalah example session di spec.

## 5. Fase implementasi

Fase 2 dan 3 dikerjakan dengan `tdd-workflow`: tes ditulis lebih dulu (RED), lalu implementasi (GREEN), lalu rapikan.

### Fase 1: Scaffold dan `start.sh`
- `package.json` (`"type": "module"`, script `test`, tanpa dependency) dan `.gitignore` (`node_modules`).
- `start.sh`: `cd "$(dirname "$0")"`, `npm install --no-audit --no-fund` (praktis no-op karena tanpa dependency, tapi memenuhi syarat "install dependency"), lalu `exec node src/index.js`. Output npm diarahkan ke stderr agar stdout CLI tetap bersih.
- `chmod +x start.sh` dan commit dengan executable bit.
- **Validasi**: `./start.sh < /dev/null` keluar dengan kode 0.

### Fase 2: Domain (TDD)
- Tulis tes dulu per aturan di bagian 2 dan tiap invariant, termasuk edge case: overpay, netting sebagian, hutang ke banyak kreditor, cascade pelunasan (A→B→C), withdraw ditolak.
- Implementasi `domain/money.js` (parse dan format bilangan bulat), `domain/errors.js` (kelas error dengan kode), `domain/wallet.js` (`login`, `deposit`, `withdraw`, `transfer` yang mengembalikan hasil terstruktur tanpa I/O). Transfer menghitung semua perubahan dulu baru menerapkannya, supaya atomik.
- **Validasi**: `npm test` (menjalankan `node --test`).

### Fase 3: CLI (TDD)
- Rencana awal: golden test yang memutar ulang example session (kemudian dihapus, lihat bagian 9). Tes parser untuk nama satu kata (multi-kata ditolak), desimal, input invalid, dan command tanpa login.
- Implementasi `cli/parser.js` (tokenisasi dan validasi argumen), `cli/format.js` (teks output), `cli/repl.js` (loop `readline`, berhenti rapi saat EOF), `index.js` (entry point).
- **Validasi**: `printf 'login Emma\ndeposit 100\nlogout\n' | ./start.sh`.

### Fase 4: Verifikasi end-to-end
- **Fresh-state test**: `start.sh` dijalankan dua kali berturut-turut, run kedua harus melihat Emma sebagai customer baru.
- `/test-coverage` dengan target minimal 80% (`node --test --experimental-test-coverage`).
- `/code-review` (dan agent `typescript-reviewer`) sebelum dianggap selesai.

### Fase 5: README
- README wajib memuat lima hal: (1) versi runtime yang dibutuhkan, (2) instruksi setup dan menjalankan, (3) instruksi menjalankan tes, (4) keputusan dan asumsi utama beserta statusnya, (5) keterbatasan yang diketahui dan pekerjaan yang belum selesai. README hanya berisi kelima bagian itu, tanpa bagian lain (tanpa daftar command terpisah, contoh sesi, atau layout).
- Portabilitas: `start.sh` memakai `#!/bin/sh` (tanpa bashism), `.gitattributes` memaksa LF, `npm start` sebagai jalan tanpa shell. Terverifikasi lokal di macOS dan Linux (Alpine, Node 22). Windows lulus di CI `.github/workflows/test.yml` (Node 20, 22, 24, dengan suite lama 72 tes; run CI untuk suite 17 tes juga sukses; suite 21 tes dengan `history` belum dijalankan di CI), belum dicoba manual di mesin Windows.
- Versi Node minimum ditetapkan 20, karena tes dijalankan dan lulus di Node 20, 22, 24, dan 26. Node 18 tidak tersedia untuk diuji.

## 6. File yang dibuat atau diubah

| File | Aksi |
|---|---|
| `start.sh`, `package.json`, `.gitignore` | CREATE |
| `src/domain/{money,errors,wallet}.js` | CREATE |
| `src/cli/{parser,format,execute,repl}.js`, `src/index.js` | CREATE |
| `tests/{wallet,parser}.test.js` | CREATE |
| `README.md` | UPDATE |

## 7. Risiko

| Risiko | Level | Mitigasi |
|---|---|---|
| Format output tidak persis seperti contoh | HIGH | Diverifikasi manual (golden test dihapus, lihat bagian 9) |
| Output npm bocor ke stdout dan merusak pencocokan | HIGH | Arahkan ke stderr; diverifikasi manual dengan pipe |
| Netting tidak mencetak `Transferred`, mudah terlewat | MEDIUM | Golden test sudah dihapus; kini hanya diverifikasi manual (lihat bagian 9) |
| `start.sh` gagal karena npm atau jaringan | LOW | Tanpa dependency, jadi tidak ada yang diunduh |
| Tanpa tipe statis, salah ketik nama field lolos sampai runtime | LOW | Tes menyeluruh, JSDoc pada fungsi domain, dan `/code-review` |
| Cascade pelunasan (A→B→C) | HIGH | Total hutang selalu berkurang, tetapi rekursinya bisa terlalu dalam untuk siklus hutang 3 orang bernominal besar. **Bug terbuka**, lihat bagian 10 |

## 8. Kriteria selesai

- [x] Semua fase selesai
- [x] `npm test` lulus (21 dari 21)
- [x] Coverage minimal 80% (sekitar 88% baris jika `repl.js` dan `index.js` dihitung tidak tercover; `npm run test:coverage` menampilkan 96,9% karena hanya menghitung file yang dimuat tes)
- [x] `./start.sh` dijalankan dua kali: run kedua mulai dari kosong (diverifikasi manual, tidak ada tes otomatis)
- [x] Output example session cocok dengan spec (diverifikasi manual, tidak ada tes otomatis)
- [x] `/code-review` tanpa temuan CRITICAL atau HIGH (satu MEDIUM sudah diperbaiki, lihat bagian 9)
- [x] README memuat lima hal wajib di atas, termasuk semua keputusan dan keterbatasan
- [ ] Keputusan berstatus Default (#2, #6, #7, #8, #9, #10, #12) dikonfirmasi

## 9. Hasil implementasi

- **Review**: `/code-review` mode lokal, dijalankan inline. Agent `typescript-reviewer` tidak dijalankan. Script lint dan typecheck tidak ada, jadi dilewati.
- **Temuan MEDIUM, sudah diperbaiki**: detail `{ name }` pada error menimpa `Error.name` sehingga nama error menjadi nama customer. Diperbaiki dengan TDD (tes gagal dulu), detail diganti `customer`.
- **Temuan LOW, sengaja tidak diperbaiki**: `EPIPE`, batas total saldo (lihat bagian 3), JSDoc belum lengkap di beberapa method publik, dan satu baris `default` di `execute.js` tidak tercover.
- **Skala tes**: suite diringkas dari 72 menjadi 17 tes yang hanya menjaga aturan bisnis (login, validasi amount, withdraw, transfer, hutang, FIFO, netting, invariant acak) dan parser command, supaya sesuai skala yang realistis dibuat manusia. Golden test (sesi contoh) dan e2e (`start.sh`) dari rencana awal dihapus atas permintaan, jadi format teks output dan "mulai dari kosong tiap run" kini hanya diverifikasi manual. Diuji dengan 6 mutasi sengaja pada kode inti: semuanya ketahuan (satu celah, `10.0` lolos sebagai angka bulat, ditutup dengan tes tambahan). Mutasi pada teks output dan pada state antar-run tidak ketahuan, sesuai konsekuensi penghapusan tadi.
- **Perubahan setelah konfirmasi**: nama login jadi satu kata, desimal ditolak, uang dari sen ke dolar utuh, dan aturan "kata berisi angka saja ditolak" dihapus karena sudah tidak diperlukan.
- **Penyimpangan dari `CLAUDE.md`**: tidak ada checkpoint commit RED dan GREEN terpisah (seluruh pekerjaan satu commit), dan laporan bukti TDD belum ditulis. Perubahan setelah konfirmasi tidak ditinjau ulang dengan `/code-review`.

## 10. Fitur tambahan: `history`

Tidak diminta spec. Mencatat semua transaksi sejak aplikasi dijalankan, dan menampilkan 10 transaksi terakhir customer yang sedang login, terbaru di atas. Di branch `feat/transaction-history`.

### Keputusan (disetujui pengguna saat menyetujui plan)

1. Hanya history customer yang login, baik sebagai pengirim maupun penerima.
2. Yang dicatat: deposit, withdraw, transfer (keluar dan masuk), hutang baru, pembayaran hutang (termasuk yang berantai), dan potong hutang tanpa uang pindah.
3. Command yang ditolak, `login`, dan `logout` tidak dicatat.
4. Baris bernomor, tanpa tanggal, jam, atau saldo per baris.
5. Diubah setelahnya atas permintaan: urut descending (terbaru di atas) dan hanya 10 terakhir. Nomor tetap posisi dari transaksi pertama customer, jadi nomor 1 selalu yang paling lama. Pembatasan hanya di `cli/format.js`; ledger tetap menyimpan semuanya. Dikerjakan dengan TDD, dicek sendiri, tidak lewat review agent lagi.

### Implementasi

- `domain/wallet.js`: satu ledger privat `#ledger` berisi `{ type, from, to, amount }` yang dibekukan (`Object.freeze`), dicatat tepat saat uang atau hutang berubah. `history()` mengembalikan salinan daftar yang disaring untuk customer yang login.
- `cli/parser.js`, `cli/execute.js`, `cli/format.js`: command `history` tanpa argumen. Kalimat menyesuaikan sisi pengirim atau penerima; daftar kosong menampilkan `No transactions yet`.

### Verifikasi

- TDD: 7 tes gagal sebelum implementasi (RED), lalu 21 dari 21 lulus (GREEN). 4 tes baru di `tests/history.test.js`; tes invariant acak diperluas supaya history yang diputar ulang harus sama dengan saldo dan hutang saat ini.
- 6 mutasi sengaja (pembayaran tidak dicatat, arah potong hutang terbalik, history menampilkan semua orang, withdraw ditolak ikut tercatat, urutan cascade salah, kalimat pembayaran terbalik): semuanya ketahuan.
- Output example session di spec tetap identik (diverifikasi manual), dan run kedua mulai dengan history kosong.
- Tidak ada checkpoint commit RED dan GREEN terpisah, karena commit hanya dibuat bila diminta.

### Review

`/code-review` dengan agent `code-reviewer` (konteks baru): tidak ada temuan CRITICAL atau HIGH pada perubahan ini. Temuan 2 MEDIUM dan 1 LOW semuanya celah tes (urutan netting lalu kirim, urutan cascade yang kembali ke pengirim, history tidak bisa diubah dari luar, kode error pada command yang ditolak). Sudah ditambahkan ke tes yang ada, jadi jumlahnya tetap 21.

### Bug terbuka (sudah ada sebelum fitur ini)

Siklus hutang tiga orang membuat aplikasi crash. Reproduksi: A, B, C terdaftar dengan balance $0; A `transfer B 2000`, B `transfer C 2000`, C `transfer A 2000`; lalu A `deposit 1`. Hasilnya `RangeError: Maximum call stack size exceeded`, karena $1 berputar dan menambah satu level rekursi di setiap lompatan (`#credit` di `wallet.js`). Terkonfirmasi di commit sebelum fitur ini. Hutang $1.000 masih lolos, $2.000 crash. Belum diperbaiki.
