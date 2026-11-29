"use client";

import { useKamus } from "@/components/KamusProvider";

/**
 * Kolom tersembunyi yang memberitahu server action bahasa yang sedang dipakai.
 *
 * Server action tidak bisa memanggil kamus(): lang() hanya tersedia di
 * komponen server, dan action dijalankan di luar render halaman. Tanpa ini
 * pesan errornya terpaksa satu bahasa, dan customer Indonesia melihat
 * kalimat Inggris di tengah halaman berbahasa Indonesia.
 *
 * Dipasang di dalam setiap <form> yang memanggil aksi akun. Kalau terlupa,
 * yang terjadi hanya kembali ke bahasa bawaan — bukan error.
 */
export function InputBahasa() {
  const { bahasa } = useKamus();
  return <input type="hidden" name="bahasa" value={bahasa} />;
}
