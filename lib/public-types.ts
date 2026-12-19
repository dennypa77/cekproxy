/** Tipe data yang aman dikirim ke browser (tanpa API key / data internal). */

export interface PublicProxy {
  ip: string;
  port: number;
  username: string;
  password: string;
  country: string | null;
  valid: boolean;
}

export interface ProxiesResponse {
  proxies: PublicProxy[];
  replaceUsed: number;
  replaceQuota: number;
  pendingReplace: boolean;
  masked: boolean;
}

export type BandwidthResponse =
  | {
      available: true;
      usedGb: number;
      limitGb: number;
      unlimited: boolean;
      percent: number | null;
      periodStart: string;
      periodEnd: string;
      updatedAt: string;
    }
  | { available: false; message: string };

export interface ProxyCredentials {
  username: string;
  password: string;
}

export interface CountryOption {
  code: string;
  count: number;
}

export interface WhitelistEntry {
  id: number;
  ip: string;
  createdAt: string | null;
  lastUsedAt: string | null;
}

export interface ReplaceResponse {
  status: "success" | "pending";
  message: string;
  replaceUsed: number;
  replaceQuota: number;
}

/** Ringkasan pool rotating untuk halaman customer. */
export interface RotatingInfo {
  poolSize: number;
  countries: { code: string; count: number }[];
  ratePerMinute: number;
  expiresAt: string;
  updatedAt: string;
  bandwidthLimitGb?: number;
  bandwidthUsedBytes?: number;
}

/** Status per akun di pool rotating untuk panel admin. */
export type AdminRotatingPoolAccount = {
  id: string;
  label: string;
  proxies: number;
  usedGb?: number;
  limitGb?: number;
  expiresAt?: number;
} & (
  | { included: true; reason: null; expiresAt: number }
  | { included: false; reason: string }
);

export interface AdminRotatingPoolResponse {
  totalProxies: number;
  builtAt: string;
  accounts: AdminRotatingPoolAccount[];
}

export interface MyIpResponse {
  ip: string | null;
  isIPv4: boolean;
  /**
   * Isi rantai proxy apa adanya. HANYA terisi saat diagnosa dinyalakan
   * (lihat IP_DEBUG di app/api/my-ip/route.ts) — dipakai menentukan
   * TRUSTED_PROXY_HOPS yang benar saat pindah hosting.
   */
  debug?: {
    xForwardedFor: string[];
    panjangRantai: number;
    saranHops: number | null;
    headerLain: Record<string, string>;
  };
}

export const PROXY_FORMATS = ["ip:port:user:pass", "user:pass@ip:port", "ip:port"] as const;
export type ProxyFormat = (typeof PROXY_FORMATS)[number];

export function formatProxy(p: Pick<PublicProxy, "ip" | "port" | "username" | "password">, format: ProxyFormat): string {
  switch (format) {
    case "user:pass@ip:port":
      return `${p.username}:${p.password}@${p.ip}:${p.port}`;
    case "ip:port":
      return `${p.ip}:${p.port}`;
    default:
      return `${p.ip}:${p.port}:${p.username}:${p.password}`;
  }
}

/** Nama ikon untuk pesan status (dipakai server & client). */
export type StatusIconName = "search" | "pause" | "clock" | "tool" | "alert" | "slow" | "offline" | "edit";

export type AdminActionState = {
  ok: boolean;
  message: string;
  details?: string[];
  clipboardText?: string;
};
