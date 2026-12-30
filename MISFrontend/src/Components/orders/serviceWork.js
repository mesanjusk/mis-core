// Which vendors to offer for a service on an order. Pure, unit-tested.
const key = (v) => String(v ?? '').trim().toLowerCase();

/** Vendors of the service's group first, then the rest with in-house on top. */
export function vendorChoices(row, vendors) {
  // Customers marked as vendors have no vendor record to give work to.
  const usable = (vendors || []).filter((v) => v.Vendor_uuid && v.Active !== false && v.source !== 'customer');
  const inGroup = (v) => Boolean(row.vendorGroup) && (v.Vendor_groups || []).some((g) => key(g) === key(row.vendorGroup));
  return {
    group: usable.filter(inGroup),
    others: usable.filter((v) => !inGroup(v)).sort((a, b) => Number(Boolean(b.In_house)) - Number(Boolean(a.In_house))),
  };
}
