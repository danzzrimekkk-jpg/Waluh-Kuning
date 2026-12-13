# Waluh Kuning — DAW (Cloud Build GitHub Actions)

Paket ini sudah dikonfigurasi menggunakan **Capacitor 6** dan **GitHub Actions** untuk mem-build aplikasi web (`www/`) menjadi **Android APK** secara otomatis di cloud.

## Cara Menggunakan

1. Buat repository baru di GitHub.
2. Ekstrak seluruh isi file ZIP ini dan upload ke repository tersebut (pastikan folder `.github/workflows/` ikut ter-upload) pada branch `main` atau `master`.
3. Buka tab **Actions** di repository GitHub Anda. Workflow **Build Android APK** akan berjalan otomatis (atau bisa dijalankan manual lewat tombol **Run workflow**).
4. Setelah selesai (centang hijau), buka hasil workflow run tersebut dan unduh APK pada bagian **Artifacts** (`waluh-kuning-1.0.0-debug-apk`).
