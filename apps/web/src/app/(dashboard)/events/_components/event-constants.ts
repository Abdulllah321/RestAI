export const EVENT_TYPES = [
  { value: "wedding", label: "Wedding / Shadi" },
  { value: "walima", label: "Walima Reception" },
  { value: "mehndi_sangeet", label: "Mehndi / Sangeet" },
  { value: "nikkah", label: "Nikkah / Engagement" },
  { value: "eid_gathering", label: "Eid / Daawat Gathering" },
  { value: "corporate", label: "Corporate Banquet" },
  { value: "birthday", label: "Birthday / Milestone" },
  { value: "catering_drop", label: "Bulk Tray Drop-off" },
  { value: "other", label: "Other Event" },
] as const;

export const SERVICE_STYLES = [
  { value: "full_theka", label: "Full-Service Catering (Staff + Live + Setup)" },
  { value: "live_bbq_tandoor", label: "Live Charcoal BBQ & Tandoor Station" },
  { value: "buffet_setup", label: "Full Buffet Setup & Chafers" },
  { value: "in_house_banquet", label: "In-House Private Dining / Banquet" },
  { value: "drop_off_trays", label: "Drop-off Trays / Catering Pans Only" },
] as const;

export const EVENT_STATUS_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  inquiry: {
    label: "Inquiry",
    badgeClass: "bg-muted text-muted-foreground",
  },
  quoted: {
    label: "Quoted",
    badgeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  },
  confirmed: {
    label: "Confirmed",
    badgeClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  },
  in_prep: {
    label: "In Kitchen Prep",
    badgeClass: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  },
  completed: {
    label: "Completed",
    badgeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "bg-destructive/15 text-destructive",
  },
};

export const EVENT_PRESETS = [
  {
    name: "Royal Mughlai Wedding Package",
    serviceStyle: "full_theka",
    pricePerGuestDollars: "42.00",
    setupFeeDollars: "500.00",
    serviceChargeDollars: "450.00",
    defaultItems: [
      { name: "Chicken Dum Biryani (Full Catering Pan)", categoryLabel: "Biryani & Rice", unitLabel: "pan", quantity: 3, unitPriceCents: 0 },
      { name: "Mutton Qorma & Haleem Station", categoryLabel: "Main Curries", unitLabel: "chafing tray", quantity: 6, unitPriceCents: 0 },
      { name: "Live Beef Seekh Kabab & Chicken Tikka Grill", categoryLabel: "BBQ & Tandoor", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
      { name: "Live Tandoori Garlic Naan & Roti", categoryLabel: "Breads", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
      { name: "Kashmiri Pink Chai & Gulab Jamun", categoryLabel: "Desserts & Chai", unitLabel: "service", quantity: 1, unitPriceCents: 0 },
    ],
  },
  {
    name: "Live Charcoal BBQ & Tandoor Package",
    serviceStyle: "live_bbq_tandoor",
    pricePerGuestDollars: "34.00",
    setupFeeDollars: "350.00",
    serviceChargeDollars: "250.00",
    defaultItems: [
      { name: "Live Charcoal Seekh Kabab & Malai Boti Grill", categoryLabel: "BBQ & Tandoor", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
      { name: "Chicken Tikka Boti Platter Trays", categoryLabel: "BBQ & Tandoor", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
      { name: "Live Fresh Tandoori Naan & Mint Raita", categoryLabel: "Breads", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
    ],
  },
  {
    name: "Executive Desi Buffet",
    serviceStyle: "buffet_setup",
    pricePerGuestDollars: "28.00",
    setupFeeDollars: "150.00",
    serviceChargeDollars: "120.00",
    defaultItems: [
      { name: "Chicken Dum Biryani (Full Tray)", categoryLabel: "Biryani & Rice", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
      { name: "Butter Chicken / Karahi Tray", categoryLabel: "Main Curries", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
      { name: "Assorted Garlic & Butter Naan", categoryLabel: "Breads", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
      { name: "Mango Lassi & Chai Dispenser", categoryLabel: "Desserts & Chai", unitLabel: "jug", quantity: 4, unitPriceCents: 0 },
    ],
  },
] as const;

export function labelForEventType(value: string): string {
  return EVENT_TYPES.find((t) => t.value === value)?.label ?? value;
}

export function labelForServiceStyle(value: string): string {
  return SERVICE_STYLES.find((s) => s.value === value)?.label ?? value;
}

export const VENDOR_SPECIALTIES = [
  { value: "full_catering", label: "Full-Service Caterer" },
  { value: "live_bbq", label: "Live Charcoal BBQ" },
  { value: "tandoor", label: "Tandoor Master" },
  { value: "biryani_deg", label: "Biryani Deg Specialist" },
  { value: "rentals_equipment", label: "Rentals & Chafing" },
  { value: "hall_partner", label: "Banquet Hall Partner" },
  { value: "waitstaff", label: "Waitstaff / Servers" },
  { value: "decor", label: "Decor & Stage" },
] as const;

export const RATE_TYPES = [
  { value: "per_event", label: "Per Event" },
  { value: "per_hour", label: "Per Hour" },
  { value: "per_guest", label: "Per Guest" },
] as const;

export function labelForVendorSpecialty(value: string): string {
  return VENDOR_SPECIALTIES.find((s) => s.value === value)?.label ?? value;
}

export function labelForRateType(value: string): string {
  return RATE_TYPES.find((r) => r.value === value)?.label ?? value;
}
