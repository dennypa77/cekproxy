"use client";

import Link from "next/link";
import { useState } from "react";
import { createRotatingOrderAction } from "@/app/admin/actions";
import { Button, inputClass, labelClass } from "@/components/ui";
import { jakartaDateInput } from "@/lib/format";
import { ResultDetails } from "@/components/ResultDetails";
import { useServerForm } from "@/components/useServerForm";

export function AddRotatingOrderForm({ defaultDate, gatewayConfigured }: { defaultDate: string; gatewayConfigured: boolean }) {
  const [date, setDate] = useState(defaultDate);
  const [metered, setMetered] = useState(gatewayConfigured);
  const [createdPath, setCreatedPath] = useState<string | null>(null);
  const { pending, state, onSubmit, formRef } = useServerForm(createRotatingOrderAction, {
    resetOnSuccess: true,
    onSuccess: (result) => {
      setDate(defaultDate);
      const prefix = "Customer page: ";
      const line = result.details?.find((detail) => detail.startsWith(prefix));
      setCreatedPath(line?.slice(prefix.length) ?? null);
    },
  });

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      <div>
        <label className={labelClass} htmlFor="rot_billing">Package type</label>
        <select
          id="rot_billing"
          name="billing"
          className={inputClass}
          value={metered ? "metered" : "legacy"}
          onChange={(event) => setMetered(event.target.value === "metered")}
        >
          <option value="metered">Bandwidth limit</option>
          <option value="legacy">Duration only</option>
        </select>
        {metered && !gatewayConfigured && (
          <p className="mt-1 text-xs text-warn">Configure the rotating gateway to create bandwidth-limited orders.</p>
        )}
      </div>

      {metered && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="rot_pool">Proxy pool</label>
            <select id="rot_pool" name="rotating_pool" className={inputClass}>
              <option value="datacenter">Datacenter</option>
              <option value="residential">Residential</option>
              <option value="mix">Mix (Datacenter + Residential)</option>
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="rot_bandwidth">Bandwidth limit (GB)</label>
            <input
              id="rot_bandwidth"
              name="rotating_bandwidth_gb"
              type="number"
              min={1}
              max={100000}
              defaultValue={100}
              required
              className={inputClass}
            />
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="rot_order_no">
            Order number
          </label>
          <input
            id="rot_order_no"
            name="shopee_order_no"
            required
            autoComplete="off"
            className={`${inputClass} font-mono uppercase`}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="rot_nama">
            Customer name (optional)
          </label>
          <input id="rot_nama" name="nama_customer" maxLength={100} className={inputClass} />
        </div>
      </div>
      <div>
        <label className={labelClass} htmlFor="rot_wa">
          Buyer's WhatsApp number (optional)
        </label>
        <input id="rot_wa" name="wa_number" type="tel" inputMode="numeric" placeholder="0812-3456-7890" className={inputClass} />
        <p className="mt-1 text-xs text-muted">Used to send the claim code and reminders before the order expires.</p>
      </div>


      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        {metered ? (
          <div>
            <label className={labelClass} htmlFor="rot_days">Duration from now (days)</label>
            <input
              id="rot_days"
              name="duration_days"
              type="number"
              min={1}
              max={3650}
              defaultValue={14}
              required
              className={inputClass}
            />
          </div>
        ) : (
          <div>
            <label className={labelClass} htmlFor="rot_expires_date">
              Expiry date (23:59 WIB)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="rot_expires_date"
                name="expires_date"
                type="date"
                required
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={`${inputClass} w-auto flex-1`}
              />
              {[7, 14, 30].map((days) => (
                <Button key={days} variant="secondary" onClick={() => setDate(jakartaDateInput(days))}>
                  +{days} days
                </Button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="rot_rate">
            Limit / min
          </label>
          <input
            id="rot_rate"
            name="rate_per_minute"
            type="number"
            min={1}
            max={100000}
            defaultValue={60}
            required
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="rot_catatan">
          Notes (optional)
        </label>
        <input id="rot_catatan" name="catatan" maxLength={2000} className={inputClass} />
      </div>

      <Button type="submit" loading={pending} disabled={metered && !gatewayConfigured}>
        Create rotating order
      </Button>
      <ResultDetails state={state} />
      {state?.ok && createdPath && (
        <Link href={createdPath} target="_blank" className="inline-block text-sm text-brand-deep hover:underline">
          Open customer page →
        </Link>
      )}
    </form>
  );
}
