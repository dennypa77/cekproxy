import type { WebshareAccount } from "./db";
import { proxyKind } from "./plan-type";
import type { ItemBeli } from "./pricing";

/*
 * Aturan pencocokan akun dengan paket.
 *
 * Sengaja murni dan tanpa "server-only": tidak menyentuh database maupun
 * jaringan, jadi aturannya bisa diuji langsung tanpa menyalakan apa pun.
 * Lapisan yang membacanya dari database ada di services/stok.ts.
 */
/** Kategori paket yang bisa dilayani akun ini, atau null kalau tidak jelas. */
export function kategoriAkun(account: WebshareAccount): string | null {
  switch (proxyKind(account.proxy_subtype)) {
    case "residential":
    case "isp":
      return "residential";
    case "datacenter":
    case "mixed":
      return "datacenter";
    default:
      return null;
  }
}

/**
 * Akun ini sanggup melayani paket tersebut, cukup pasti untuk diserahkan
 * tanpa diperiksa siapa pun?
 *
 * Satu-satunya pemakainya adalah pemenuhan otomatis, jadi aturannya ketat:
 * akun yang spesifikasinya belum diketahui — proxy_count / proxy_subtype
 * baru terisi setelah API key-nya divalidasi (plan_synced_at) — tidak
 * pernah lolos. Salah di sini berarti mengirim akun yang kurang IP atau
 * kurang kuota ke customer yang sudah membayar, tanpa ada manusia yang
 * sempat melihatnya.
 *
 * Kalau tidak ada yang lolos, yang terjadi bukan penjualan dibatalkan,
 * melainkan pesanannya diserahkan ke pemilik untuk disiapkan manual.
 *
 * bandwidth_limit_gb bernilai 0 berarti tanpa batas (lihat planDetail di
 * lib/plan-type.ts), jadi 0 selalu lolos — bukan gagal.
 */
export function akunCocok(account: WebshareAccount, item: ItemBeli): boolean {
  if (account.status !== "available") return false;
  if (item.produk !== "statis") return false;

  if (kategoriAkun(account) !== item.kategoriId) return false;
  if (account.proxy_count === null || account.proxy_count < item.ip) return false;

  const gb = account.bandwidth_limit_gb;
  if (gb === null) return false;
  if (gb > 0 && gb < item.bandwidthGb) return false;

  return true;
}

/**
 * Akun paling pas untuk paket ini, atau null kalau stok habis.
 *
 * Dipilih yang paling mepet — akun 100 IP tidak dipakai untuk pesanan 50 IP
 * selama masih ada akun 50 IP — supaya akun besar tetap tersedia untuk
 * pesanan besar yang hanya bisa dilayani olehnya.
 */
export function pilihAkun(accounts: WebshareAccount[], item: ItemBeli): WebshareAccount | null {
  const kandidat = accounts.filter((account) => akunCocok(account, item));
  if (kandidat.length === 0) return null;

  return kandidat.reduce((terbaik, account) => {
    const selisih = (a: WebshareAccount) =>
      (a.proxy_count ?? 0) - item.ip + ((a.bandwidth_limit_gb ?? 0) - item.bandwidthGb) / 100;
    return selisih(account) < selisih(terbaik) ? account : terbaik;
  });
}

/**
 * Pool rotating punya isi?
 *
 * Pesanan rotating tidak mengklaim akun mana pun (lihat approve_invoice di
 * migrasi 0008): semuanya berbagi pool yang sama. Jadi "stok" rotating
 * bukan soal jumlah, hanya soal apakah ada akun yang menyumbang ke pool.
 */
export function poolRotatingSiap(accounts: WebshareAccount[]): boolean {
  return accounts.some((account) => account.rotating_enabled && account.status !== "disabled");
}
